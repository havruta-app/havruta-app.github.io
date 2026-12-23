/**
 * Large shared items: too big to fit in a link, so the encoded item is encrypted with a fresh random key and
 * posted to the public Nostr relays. The link carries the event id and the key: `#/s/n/<id>~<key>`.
 * Relays only ever see ciphertext, the event is signed by a throwaway key (not the student's identity), and
 * nothing in it names the course. Relays may drop old events, so such a link can stop working; the reader
 * then gets an honest "no longer available" message and the .havruta.json file stays the lasting option.
 */
import { finalizeEvent, generateSecretKey, verifyEvent, type Event } from "nostr-tools";
import { b64url } from "./codec";

export const SHARE_KIND = 30078;
export const SHARE_TAG = "havruta-share-v1";
/** Most public relays accept events of a few tens of KB; stay well under. */
export const MAX_RELAY_CHARS = 48_000;

const enc = new TextEncoder(), dec = new TextDecoder();
const importKey = (raw: Uint8Array) => crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);

/** Build the signed event for an encoded payload; returns it with the link part. */
export async function shareEvent(payload: string, now = Math.floor(Date.now() / 1000)): Promise<{ event: Event; ref: string }> {
  if (payload.length > MAX_RELAY_CHARS) throw new Error("TOO_LARGE");
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await importKey(raw), enc.encode(payload)));
  const body = new Uint8Array(iv.length + ct.length); body.set(iv); body.set(ct, iv.length);
  const d = b64url.encode(crypto.getRandomValues(new Uint8Array(12)));
  const event = finalizeEvent({ kind: SHARE_KIND, created_at: now, tags: [["d", d], ["t", SHARE_TAG]], content: b64url.encode(body) }, generateSecretKey());
  return { event, ref: `${event.id}~${b64url.encode(raw)}` };
}

export function parseRef(ref: string): { id: string; key: Uint8Array } | null {
  const m = /^([0-9a-f]{64})~([A-Za-z0-9_-]{43})$/.exec(ref.trim());
  if (!m) return null;
  try { const key = b64url.decode(m[2]); return key.length === 32 ? { id: m[1], key } : null; } catch { return null; }
}

/** Check and decrypt an event fetched for a ref. Throws GONE for anything that is not exactly it. */
export async function openShareEvent(ev: Event | null | undefined, ref: string): Promise<string> {
  const r = parseRef(ref);
  if (!r) throw new Error("BAD_FORMAT");
  if (!ev || ev.id !== r.id || ev.kind !== SHARE_KIND || !verifyEvent(ev)) throw new Error("GONE");
  if (ev.content.length > MAX_RELAY_CHARS * 2) throw new Error("TOO_LARGE");
  try {
    const body = b64url.decode(ev.content);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: body.slice(0, 12) }, await importKey(r.key), body.slice(12));
    return dec.decode(pt);
  } catch { throw new Error("BAD_KEY"); }
}

async function relayList(): Promise<string[]> {
  const { relays, DEFAULT_RELAYS } = await import("../social/nostr");
  const list = await relays();
  return list.length ? list : DEFAULT_RELAYS; // demo mode has no relays of its own; a link must still open
}

/** Publish; resolves with the ref once at least one relay stored it. */
export async function publishShare(payload: string): Promise<string> {
  const { event, ref } = await shareEvent(payload);
  const { getPool, relays } = await import("../social/nostr");
  const urls = await relays();
  if (!urls.length) throw new Error("NO_RELAYS");
  const timeout = <T,>(p: Promise<T>) => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error("timeout")), 8000))]);
  const results = await Promise.allSettled(getPool().publish(urls, event).map(timeout));
  if (!results.some((r) => r.status === "fulfilled")) throw new Error("PUBLISH_FAILED");
  return ref;
}

/**
 * Relays drop old events. Whoever opens a link puts the same signed, encrypted event back on the relays that lost it,
 * so links in use stay alive. Nothing about the reader is added. Returns the relays that took it.
 */
export async function heal(ev: Event, urls: string[]): Promise<string[]> {
  const { isDemo } = await import("../demo/mode");
  if (isDemo()) return [];
  const { getPool } = await import("../social/nostr"), pool = getPool();
  const back = await Promise.all(urls.map(async (u) => {
    // Only a relay that answers "I don't have it" gets it; one that is down is left alone.
    let ended = false;
    const has = await new Promise<boolean>((yes) => {
      const end = (v: boolean) => { clearTimeout(timer); sub.close(); yes(v); };
      const timer = setTimeout(() => end(true), 6000);
      const sub = pool.subscribeMany([u], { ids: [ev.id] }, { onevent: () => end(true), oneose: () => { ended = true; setTimeout(() => end(false), 0); }, onclose: () => { if (!ended) { clearTimeout(timer); yes(true); } } });
    });
    if (has) return null;
    return Promise.race([pool.publish([u], ev)[0].then(() => u), new Promise<null>((n) => setTimeout(() => n(null), 8000))]).catch(() => null);
  }));
  return back.filter((u): u is string => !!u);
}

/** Fetch and open a shared item's payload from the relays. */
export async function fetchShare(ref: string): Promise<string> {
  const r = parseRef(ref);
  if (!r) throw new Error("BAD_FORMAT");
  const { getPool } = await import("../social/nostr");
  const urls = await relayList(), ev = await getPool().get(urls, { ids: [r.id] }, { maxWait: 8000 });
  const payload = await openShareEvent(ev, ref);
  void heal(ev!, urls).catch(() => {});
  return payload;
}
