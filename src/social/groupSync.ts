/**
 * What keeps a study group whole without a server:
 * - history: the first visit of the day reads everything the relays still hold for the group, page by page, however old;
 * - copies: each member keeps the signed messages. What the relays have lost, any member's device sends again
 *   (the author's signature stays, so nobody can change a message on the way);
 * - members: each member says once, encrypted, that they are in, so the owner can see who is there;
 * - a new key: the owner moves the group to a new key and seals it for each member who stays. Whoever is left out
 *   keeps what they already have, and cannot read anything written after that.
 */
import { finalizeEvent, nip44, type Event } from "nostr-tools";
import { db, getKV, setKV, type Group } from "../db/db";
import { b64 } from "../crypto/vault";
import { isDemo } from "../demo/mode";
import { enqueue } from "../sync/outbox";
import { encryptForGroup, getPool, identity, ingest, keepEvent, openWith, relays, type GroupEvents } from "./nostr";
import { deviceTag } from "./roomTalk";

export const PAGE = 500, MAX_PAGES = 20, RESEND = 100;
const DAY = 24 * 3600_000;
export const MEMBER = "member", REKEY = "rekey";
/** `devs`: the devices that said so; two of mine that share one Havruta identity are one member. */
export interface Member { pk: string; name: string; at: number; devs?: string[] }
export const membersKey = (gid: string) => `group.members.${gid}`;

type Query = (relay: string, filter: { kinds: number[]; "#g": string[]; limit: number; until?: number }) => Promise<Event[]>;
/** One relay, newest to oldest, until a page brings nothing new. */
export async function readAll(query: Query, relay: string, gid: string): Promise<Event[]> {
  const all = new Map<string, Event>();
  let until: number | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await query(relay, { kinds: [1], "#g": [gid], limit: PAGE, ...(until ? { until } : {}) });
    const fresh = page.filter((e) => !all.has(e.id));
    if (!fresh.length) break;
    for (const e of fresh) all.set(e.id, e);
    until = Math.min(...page.map((e) => e.created_at)); // the same second again: several messages can share it
  }
  return [...all.values()];
}

/** Messages I hold that fewer than two of the answering relays have: newest first, a bounded number each time. */
export function toResend(mine: Event[], counts: Map<string, number>, answered: number): Event[] {
  const want = Math.min(2, answered);
  return mine.filter((e) => (counts.get(e.id) ?? 0) < want).sort((a, b) => b.created_at - a.created_at).slice(0, RESEND);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const running = new Set<string>();
/** Read the group's whole history and give back what the relays lost. At most once a day per group. */
export async function syncGroup(gid: string, on: GroupEvents, force = false): Promise<{ read: number; sent: number } | null> {
  if (isDemo() || running.has(gid) || (!force && Date.now() - (await getKV<number>(`gsync.${gid}`, 0)) < DAY)) return null;
  running.add(gid);
  try {
    const urls = await relays(), pool = getPool();
    const query: Query = async (relay, filter) => pool.querySync([relay], filter, { maxWait: 6000 });
    const got = await Promise.all(urls.map((u) => readAll(query, u, gid).catch(() => null)));
    const answered = got.filter((x): x is Event[] => !!x?.length), counts = new Map<string, number>(), events = new Map<string, Event>();
    for (const list of answered) for (const e of list) { counts.set(e.id, (counts.get(e.id) ?? 0) + 1); events.set(e.id, e); }
    // Oldest first: a new key must be known before the messages written with it.
    for (const e of [...events.values()].sort((a, b) => a.created_at - b.created_at)) await on(e);
    let sent = 0;
    // No relay answered: that says nothing about what they hold.
    if (answered.length) {
      const mine = ((await db.events.where("groupId").equals(gid).toArray()).map((x) => x.event));
      for (const e of toResend(mine, counts, answered.length)) {
        const r = await Promise.allSettled(pool.publish(urls, e));
        if (r.some((x) => x.status === "fulfilled")) sent++;
        await pause(150);
      }
    }
    if (answered.length) await setKV(`gsync.${gid}`, Date.now());
    return { read: events.size, sent };
  } finally { running.delete(gid); }
}

/* ---------- members ---------- */

const tags = (g: Group, k: string) => [["t", "havruta-v1"], ["r", g.courseHash], ["g", g.id], ["k", k]];
const nowSec = () => Math.floor(Date.now() / 1000);

/** Say once per key that I am in this group, with the name I use in posts. */
export async function sayImIn(g: Group) {
  if (isDemo() || g.lost) return;
  const mark = `gsync.in.${g.id}`, name = (await getKV<string>("settings.displayName", "")).slice(0, 60), dev = await deviceTag(), stamp = `${g.keyAt ?? 0}|${name}|${dev}`;
  if ((await getKV<string>(mark, "")) === stamp) return;
  const { sk, pk } = await identity();
  const ev = finalizeEvent({ kind: 1, created_at: nowSec(), tags: tags(g, MEMBER), content: await encryptForGroup(g.key, JSON.stringify({ name, dev })) }, sk);
  await addMember(g.id, { pk, name, at: ev.created_at, devs: [dev] });
  await keepEvent(ev, g.id);
  await enqueue("nostr-publish", ev);
  await setKV(mark, stamp);
}

export async function addMember(gid: string, m: Member) {
  await db.transaction("rw", db.kv, async () => {
    const all = await getKV<Record<string, Member>>(membersKey(gid), {});
    const cur = all[m.pk], devs = [...new Set([...(cur?.devs ?? []), ...(m.devs ?? [])])].slice(-10);
    if ((cur?.at ?? 0) < m.at || devs.length !== (cur?.devs?.length ?? 0)) await setKV(membersKey(gid), { ...all, [m.pk]: { ...(cur && cur.at >= m.at ? cur : m), ...(devs.length ? { devs } : {}) } });
  });
}

/**
 * While a group or its room is open, on any tab: say I am in, hear who else is, and take a new key when one is made.
 * Returns a function that stops.
 */
export function watchMembers(gid: string): () => void {
  if (isDemo()) return () => {};
  let stopped = false, close: (() => void) | undefined;
  void (async () => {
    const g = await db.groups.get(gid), { pk } = await identity();
    if (!g || stopped) return;
    const sub = getPool().subscribeMany(await relays(), { kinds: [1], "#g": [gid], "#k": [MEMBER, REKEY], limit: 300 }, {
      onevent: (ev: Event) => { void ingest(ev, pk).catch(() => {}); },
      // After the stored ones, so that a new key is known by then.
      oneose: () => { setTimeout(() => { void db.groups.get(gid).then((now) => now && sayImIn(now)).catch(() => {}); }, 500); },
    });
    if (stopped) sub.close(); else close = () => sub.close();
  })().catch(() => {});
  return () => { stopped = true; close?.(); };
}

/** Everyone known to be in the group: those who said so, and whoever wrote in it. */
export async function groupMembers(g: Group): Promise<Member[]> {
  const out = new Map(Object.entries(await getKV<Record<string, Member>>(membersKey(g.id), {})));
  for (const p of await db.posts.where("groupId").equals(g.id).toArray()) {
    const cur = out.get(p.author);
    if (!cur || (!cur.name && p.authorName)) out.set(p.author, { pk: p.author, name: p.authorName ?? "", at: p.createdAt });
  }
  for (const pk of g.removed ?? []) out.delete(pk);
  return [...out.values()].sort((a, b) => (a.name || "\uffff").localeCompare(b.name || "\uffff"));
}

/* ---------- a new key ---------- */

/** The announcement: written with the old key (so it says nothing to outsiders), the new key sealed for each one who stays. */
export function rekeyContent(newKey: string, stay: string[], out: string[], sk: Uint8Array) {
  return JSON.stringify({ to: Object.fromEntries(stay.map((pk) => [pk, nip44.encrypt(newKey, nip44.getConversationKey(sk, pk))])), out });
}

/** Take people out: the group gets a new key, which they do not. Only the member who created the group can. */
export async function removeMembers(g: Group, out: string[]) {
  const { sk, pk } = await identity();
  if (g.owner !== pk) throw new Error("NOT_OWNER");
  if (g.open) throw new Error("OPEN_GROUP"); // its key is announced to the whole course
  const removed = [...new Set([...(g.removed ?? []), ...out.filter((x) => x !== pk)])];
  const stay = [...new Set([pk, ...(await groupMembers(g)).map((m) => m.pk)])].filter((x) => !removed.includes(x));
  const key = b64.encode(crypto.getRandomValues(new Uint8Array(32))), at = Math.max(nowSec(), (g.keyAt ?? 0) + 1);
  const ev = finalizeEvent({ kind: 1, created_at: at, tags: tags(g, REKEY), content: await encryptForGroup(g.key, rekeyContent(key, stay, removed, sk)) }, sk);
  await keepEvent(ev, g.id);
  await db.groups.update(g.id, { key, keyAt: at, oldKeys: [g.key, ...(g.oldKeys ?? [])].slice(0, 20), removed });
  if (!isDemo()) await enqueue("nostr-publish", ev);
}

/** A new-key announcement arrived. Followed only when the group's creator signed it. */
/** True when this device now has the new key: messages that came before it should be read again. */
export async function takeRekey(ev: Event, g: Group): Promise<boolean> {
  if (ev.created_at <= (g.keyAt ?? 0)) return false;
  let p: { to?: Record<string, unknown>; out?: unknown };
  try { p = JSON.parse(await openWith(g, ev.content)); } catch { return false; }
  if (!g.owner) { await db.groups.update(g.id, { lost: true }); return false; } // joined before links carried the creator: ask for a new link
  if (ev.pubkey !== g.owner) return false;
  const { sk, pk } = await identity(), mine = p.to?.[pk];
  if (typeof mine !== "string") { await db.groups.update(g.id, { lost: true }); return false; }
  try {
    const key = nip44.decrypt(mine, nip44.getConversationKey(sk, ev.pubkey));
    if (b64.decode(key).length !== 32) return false;
    const removed = Array.isArray(p.out) ? p.out.filter((x): x is string => typeof x === "string" && /^[0-9a-f]{64}$/.test(x)).slice(0, 500) : [];
    await db.groups.update(g.id, { key, keyAt: ev.created_at, oldKeys: [g.key, ...(g.oldKeys ?? [])].slice(0, 20), removed, lost: undefined });
    return true;
  } catch { return false; }
}
