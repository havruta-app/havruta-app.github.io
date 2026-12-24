/**
 * The live room's shared notes and chat, kept for the group the way the board is: on the devices of those who were there,
 * and as an encrypted copy on the relays for whoever comes later. Copies merge in any order: notes line by line
 * (blockdoc.ts), chat lines by their id.
 */
import { finalizeEvent, verifyEvent, type Event } from "nostr-tools";
import { db, getKV, setKV, type Group } from "../db/db";
import { isDemo } from "../demo/mode";
import { checkClock, realSec } from "../lib/clock";
import { deflate, inflate } from "../share/codec";
import { sanitizeDoc, type Block, type BlockDoc } from "./blockdoc";
import { talkKey } from "./boardKey";
import { encryptForGroup, getPool, identity, openFrom, relays } from "./nostr";
import type { ChatLine, StudyRoom } from "./rtc";

export const KEEP_LINES = 200, KEEP_DAYS = 90;
const KIND = 30078, MAX_PARTS = 12, PART_CHARS = 24_000, MAX_EVENT = 120_000, MAX_CHAT_CHARS = 120_000, MAX_DEAD = 500;

export type Line = Pick<ChatLine, "id" | "name" | "text" | "ts">;
/** Part of a room's notes and chat. Any number of parts, in any order, add up to the same thing. */
export interface Talk { doc?: BlockDoc; by?: string; ts?: number; chat?: Line[] }

export function cleanLines(x: unknown, now = Date.now()): Line[] {
  return (Array.isArray(x) ? x : []).slice(-300).flatMap((l: Partial<Line> | null) => (l && typeof l.id === "string" && l.id && typeof l.text === "string" && l.text && Number.isFinite(l.ts)
    ? [{ id: l.id.slice(0, 64), name: typeof l.name === "string" ? l.name.slice(0, 40) : "", text: l.text.slice(0, 2000), ts: Math.min(l.ts!, now + 600_000) }] : []));
}
/** Older lines join the ones here, in order of time. A line that is already here stays as it is (mine stays mine). */
export function mergeChat(here: ChatLine[], lines: Line[]): ChatLine[] {
  const known = new Set(here.map((c) => c.id)), add = lines.filter((l) => !known.has(l.id) && !!known.add(l.id));
  return add.length ? [...here, ...add.map((l) => ({ ...l, from: "", mine: false }))].sort((a, b) => a.ts - b.ts).slice(-300) : here;
}
/** Without the text of deleted lines, and with only the latest of their marks. */
export function tidyDoc(doc: BlockDoc): BlockDoc {
  const all = Object.values(doc.blocks), dead = all.filter((b) => b.deleted).sort((a, b) => b.clock - a.clock).slice(0, MAX_DEAD).map((b) => ({ ...b, text: "" }));
  return { clock: doc.clock, blocks: Object.fromEntries([...all.filter((b) => !b.deleted), ...dead].map((b) => [b.id, b])) };
}
type Kept = Pick<StudyRoom, "doc" | "notes" | "chat">;
export function keptLines(chat: ChatLine[], now = Date.now()): Line[] {
  const out: Line[] = [];
  let size = 0;
  for (const c of chat.slice(-KEEP_LINES).reverse()) {
    if ((size += c.text.length) > MAX_CHAT_CHARS) break;
    if (now - c.ts < KEEP_DAYS * 86400_000) out.unshift({ id: c.id, name: c.name, text: c.text, ts: c.ts });
  }
  return out;
}
/** Chat lines in groups small enough for one message. */
export function chunks<T>(list: T[], max = PART_CHARS): T[][] {
  const out: T[][] = [];
  let size = Infinity;
  for (const x of list) {
    const n = JSON.stringify(x).length;
    if (size + n > max) { out.push([]); size = 0; }
    out.at(-1)!.push(x); size += n;
  }
  return out;
}
export function talkParts(r: Kept): Talk[] {
  const doc = tidyDoc(r.doc), meta = { by: r.notes.by, ts: r.notes.ts };
  const blocks: Talk[] = chunks<Block>(Object.values(doc.blocks)).map((bs) => ({ ...meta, doc: { clock: doc.clock, blocks: Object.fromEntries(bs.map((b) => [b.id, b])) } }));
  return [...blocks, ...chunks(keptLines(r.chat)).map((chat) => ({ chat }))].slice(0, MAX_PARTS);
}

/** One copy per device: the same person on two devices must not overwrite their own words. */
export async function deviceTag(): Promise<string> {
  const key = "gtalk.device", have = await getKV<string>(key, "");
  if (have) return have;
  const id = crypto.randomUUID().slice(0, 8);
  await setKV(key, id);
  return id;
}
/** `sent` remembers what already went out, so only what changed is sent again. */
export async function shareTalk(g: Group, r: Kept, sent: Map<number, string>) {
  if (isDemo() || g.lost) return;
  await checkClock();
  const { sk } = await identity(), urls = await relays(), dev = await deviceTag();
  for (const [i, part] of talkParts(r).entries()) {
    const json = JSON.stringify(part), now = realSec();
    if (sent.get(i) === g.key + json) continue;
    const ev = finalizeEvent({
      kind: KIND, created_at: now, tags: [["d", `havruta-talk|${g.id}|${dev}|${i}`], ["g", g.id], ["k", "talk"], ["expiration", String(now + KEEP_DAYS * 86400)]],
      content: await encryptForGroup(g.key, await deflate(json)),
    }, sk);
    const done = await Promise.allSettled(getPool().publish(urls, ev));
    if (done.some((x) => x.status === "fulfilled")) sent.set(i, g.key + json);
    else throw new Error("NOT_SENT");
  }
}
export async function readTalkEvent(ev: Event, g: Group): Promise<Talk | null> {
  if (ev.kind !== KIND || ev.content.length > MAX_EVENT || !verifyEvent(ev)) return null;
  try {
    const x = JSON.parse(await inflate(await openFrom(g, ev), 1_000_000)) as Talk;
    return x && typeof x === "object" ? x : null;
  } catch { return null; }
}
/** The copies on the relays, those there now and those still to come. `onReady` once everything stored has arrived. */
export async function watchTalk(g: Group, onTalk: (t: Talk) => void, onReady: () => void): Promise<() => void> {
  if (isDemo()) return () => {};
  const waiting: Promise<void>[] = [];
  const sub = getPool().subscribeMany(await relays(), { kinds: [KIND], "#g": [g.id], "#k": ["talk"], limit: 120 }, {
    onevent: (ev: Event) => { waiting.push(db.groups.get(g.id).then((now) => readTalkEvent(ev, now ?? g)).then((t) => { if (t) onTalk(t); }).catch(() => {})); },
    oneose: () => { void Promise.all(waiting.splice(0)).then(onReady); },
  });
  return () => sub.close();
}

const SAVE_MS = 1000, QUICK_MS = 2500, SHARE_MS = 45_000;
interface Saved { doc: BlockDoc; by: string; ts: number; chat: ChatLine[] }
/** Brings back what the group wrote before, and keeps what is written from now on. Returns a function that saves once more and stops. */
export async function keepTalk(room: StudyRoom, group: Group, deps = { watchTalk, shareTalk }): Promise<() => void> {
  const saved = await getKV<Saved | null>(talkKey(group.id), null), doc = saved && sanitizeDoc(saved.doc);
  if (saved && doc) {
    const mine = new Set((saved.chat ?? []).filter((c) => c.mine).map((c) => c.id));
    room.addTalk({ doc, by: saved.by, ts: saved.ts, chat: saved.chat });
    room.chat = room.chat.map((c) => (mine.has(c.id) ? { ...c, mine: true } : c));
  }
  const sign = () => `${room.notes.text}|${room.chat.length}|${room.chat.at(-1)?.id}`;
  const sent = new Map<number, string>();
  let last = sign(), own = room.wrote, unsaved = false, unshared = false;
  let timer: ReturnType<typeof setTimeout> | undefined, quick: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer); timer = undefined;
    if (!unsaved) return;
    unsaved = false;
    const keep = new Set(keptLines(room.chat).map((l) => l.id));
    void setKV(talkKey(group.id), { doc: tidyDoc(room.doc), by: room.notes.by, ts: room.notes.ts, chat: room.chat.filter((c) => keep.has(c.id)) } satisfies Saved);
  };
  const share = () => {
    clearTimeout(quick); quick = undefined;
    if (!unshared) return;
    unshared = false;
    // The group as it is now: its key may have changed while the room was open.
    void db.groups.get(group.id).then((g) => g && deps.shareTalk(g, room, sent)).catch(() => { unshared = true; }); // the next round tries again
  };
  const off = room.subscribe(() => {
    if (room.wrote !== own) { own = room.wrote; quick ??= setTimeout(share, QUICK_MS); } // what I wrote goes out soon; others send their own
    const now = sign();
    if (now === last) return;
    last = now; unsaved = unshared = true;
    timer ??= setTimeout(save, SAVE_MS);
  });
  // Not only on the way in: a line that got lost between two devices in the room arrives this way too.
  const there = new Set<string>();
  let stopWatch: (() => void) | undefined, stopped = false;
  void deps.watchTalk(group, (p) => {
    if (stopped) return;
    for (const id of Object.keys(p.doc?.blocks ?? {})) there.add(id);
    for (const c of cleanLines(p.chat)) there.add(c.id);
    room.addTalk(p);
  }, () => { // written here while the relays were out of reach
    if (Object.keys(room.doc.blocks).some((id) => !there.has(id)) || room.chat.some((c) => !there.has(c.id))) unshared = true;
  }).then((f) => { if (stopped) f(); else stopWatch = f; }).catch(() => {});
  const every = setInterval(share, SHARE_MS), onHide = () => { if (document.hidden) { save(); share(); } };
  document.addEventListener("visibilitychange", onHide);
  return () => { stopped = true; stopWatch?.(); clearInterval(every); document.removeEventListener("visibilitychange", onHide); off(); save(); share(); };
}
