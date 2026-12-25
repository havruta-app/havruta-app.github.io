/** Finding each other: signals between the members of a group, as short-lived Nostr events encrypted with the group key. */
import { byPerson, Sessions } from "./presence";
import { SimplePool, finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type Event } from "nostr-tools";
import { liveQuery } from "dexie";
import { db, type Group } from "../db/db";
import { checkClock, realNow, realSec } from "../lib/clock";
import { sha256Hex } from "../crypto/hash";
import { decryptForGroup, encryptForGroup, relays } from "./nostr";

const SIGNAL_KIND = 25050; // ephemeral range: relays forward it but do not store it
export const HELLO_EVERY = 8_000;
export const PEER_TIMEOUT = 25_000;
const MAX_AGE = 60_000;
const ECHO_TIMEOUT = 20_000;

// ---------- signaling ----------

export type SignalMsg =
  | { type: "hello"; from: string; name: string; ts: number; /** see presence.ts */ dev?: string; who?: string; since?: number }
  | { type: "bye"; from: string; ts: number }
  | { type: "signal"; from: string; name: string; to: string; ts: number; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null }
  /** Room messages for people without a direct connection to me: deflated JSON of DataMsg[]. */
  | { type: "data"; from: string; name: string; to: string[]; ts: number; z: string };

export interface SignalTransport {
  send(msg: SignalMsg): Promise<void>;
  /** Gets a message ready so that it can go out at once, while the page is closing. */
  ready?(msg: SignalMsg): Promise<() => void>;
  /** Returns an unsubscribe function. */
  listen(onMsg: (m: SignalMsg) => void, /** the connections were replaced: something may have been missed */ onRenew?: (/** the group has a new key: everyone in the room meets again with it */ newKey?: boolean) => void): () => void;
}

export async function roomTag(groupId: string) { return (await sha256Hex(`havruta-rtc:${groupId}`)).slice(0, 32); }

/**
 * Signaling over public Nostr relays. A throwaway key signs the events, so presence is not tied to the user's feed identity.
 * It has its own connections: a phone that went to another app comes back with dead ones that still look open, and then
 * hears nobody. So they are replaced on return, when the network changes, and when my own messages stop coming back.
 */
export async function nostrTransport(group: Group): Promise<SignalTransport> {
  const tag = await roomTag(group.id);
  const sk = generateSecretKey(), mine = getPublicKey(sk);
  const urls = await relays();
  let pool = new SimplePool(), sentAt = 0, echoAt = 0, openedAt = 0;
  // The key as it is now: it changes when someone is taken out, also while the room is open.
  let key = (await db.groups.get(group.id).catch(() => undefined))?.key ?? group.key;
  /** Relays that asked me to slow down, and until when I leave them alone. */
  const resting = new Map<string, number>();
  return {
    async send(msg) {
      await checkClock();
      const content = await encryptForGroup(key, JSON.stringify(msg));
      const ev = finalizeEvent({ kind: SIGNAL_KIND, created_at: realSec(), tags: [["t", "havruta-rtc"], ["g", tag]], content }, sk);
      sentAt = Date.now();
      const now = Date.now(), free = urls.filter((u) => (resting.get(u) ?? 0) < now), to = free.length ? free : urls;
      await Promise.allSettled(pool.publish(to, ev).map((p, i) => p.catch((e) => { if (/rate-limit|banned/.test(String((e as Error)?.message ?? e))) resting.set(to[i], Date.now() + 120_000); })));
    },
    async ready(msg) {
      const content = await encryptForGroup(key, JSON.stringify(msg));
      return () => {
        const ev = finalizeEvent({ kind: SIGNAL_KIND, created_at: realSec(), tags: [["t", "havruta-rtc"], ["g", tag]], content }, sk);
        for (const p of pool.publish(urls, ev)) p.catch(() => {});
      };
    },
    listen(onMsg, onRenew) {
      const seen = new Set<string>();
      let sub: { close(): void } | undefined, hiddenAt = 0;
      const open = () => {
        let live = false; // events after the stored ones are happening now, whatever the sender's clock says
        openedAt = Date.now();
        sub = pool.subscribeMany(urls, { kinds: [SIGNAL_KIND], "#g": [tag], limit: 20 }, {
          onevent: async (ev: Event) => {
            if (seen.has(ev.id) || !verifyEvent(ev)) return;
            seen.add(ev.id);
            if (ev.pubkey === mine) { echoAt = Date.now(); return; }
            if (!live && realNow() / 1000 - ev.created_at > MAX_AGE / 1000) return;
            try { onMsg(JSON.parse(await decryptForGroup(key, ev.content))); } catch { /* not for this group */ }
          },
          oneose: () => { live = true; },
        });
      };
      const renew = () => { sub?.close(); pool.destroy(); pool = new SimplePool(); open(); onRenew?.(); };
      const onVisible = () => { if (document.hidden) hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > 3000) { hiddenAt = 0; renew(); } };
      const dog = setInterval(() => { if (sentAt > echoAt && Date.now() - Math.max(echoAt, openedAt) > ECHO_TIMEOUT) renew(); }, 5000);
      open();
      const keyWatch = liveQuery(() => db.groups.get(group.id)).subscribe({ next: (g) => { if (g?.key && g.key !== key) { key = g.key; onRenew?.(true); } }, error: () => {} });
      if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
      globalThis.addEventListener?.("online", renew);
      return () => {
        clearInterval(dog); keyWatch.unsubscribe(); sub?.close();
        if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
        globalThis.removeEventListener?.("online", renew);
        const old = pool; setTimeout(() => old.destroy(), 3000); // let a last "bye" out
      };
    },
  };
}

/** Who is in the room right now, without joining it. */
export async function watchPresence(group: Group, onCount: (names: string[]) => void): Promise<() => void> {
  const t = await nostrTransport(group);
  const seen = new Map<string, { id: string; name: string; at: number; who?: string }>(), sessions = new Sessions();
  const report = () => {
    const now = Date.now();
    for (const [id, p] of seen) if (now - p.at > PEER_TIMEOUT) seen.delete(id);
    onCount(byPerson([...seen.values()]).others.map((p) => p.sessions[0].name));
  };
  const stop = t.listen((m) => {
    if (sessions.late(m)) return;
    if (m.type === "hello") {
      const { ok, replaced } = sessions.hello(m);
      for (const id of replaced) seen.delete(id);
      if (ok) seen.set(m.from, { id: m.from, name: m.name, at: Date.now(), who: sessions.who(m.from) });
    }
    if (m.type === "bye") { sessions.end(m.from, m.ts); seen.delete(m.from); }
    report();
  });
  const timer = setInterval(report, 5_000);
  return () => { stop(); clearInterval(timer); };
}
