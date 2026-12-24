/**
 * The group's whiteboard for those who were not in the room: whoever was in it leaves an encrypted copy on the relays,
 * and the next one to open the board gets it. Copies from several people merge in any order (canvas.ts). Pictures on
 * the board are too big for the relays and stay on the devices that were there.
 */
import { finalizeEvent, verifyEvent, type Event } from "nostr-tools";
import { db, type Group } from "../db/db";
import { isDemo } from "../demo/mode";
import { checkClock, realSec } from "../lib/clock";
import { inflate, deflate } from "../share/codec";
import { deviceTag } from "./roomTalk";
import { snapshotParts, type Canvas, type Snapshot } from "./canvas";
import { encryptForGroup, getPool, identity, openFrom, relays } from "./nostr";

const KIND = 30078; // addressable: my next copy replaces this one
const MAX_PARTS = 12, PART_CHARS = 60_000, MAX_EVENT = 120_000;
const dTag = (gid: string, dev: string, i: number) => `havruta-board|${gid}|${dev}|${i}`;

export function boardParts(cv: Canvas): Snapshot[] {
  const els = Object.fromEntries(Object.entries(cv.els).filter(([, e]) => e.kind !== "image"));
  const dead = Object.fromEntries(Object.entries(cv.dead).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 500));
  return snapshotParts({ ...cv, els, dead }, PART_CHARS).slice(0, MAX_PARTS);
}

/** `sent` remembers what already went out, so only the parts that changed are sent again. */
export async function shareBoard(g: Group, cv: Canvas, sent = new Map<number, string>()) {
  if (isDemo() || g.lost) return;
  await checkClock();
  const { sk } = await identity(), urls = await relays(), dev = await deviceTag();
  for (const [i, part] of boardParts(cv).entries()) {
    const json = JSON.stringify(part);
    if (sent.get(i) === g.key + json) continue;
    const ev = finalizeEvent({ kind: KIND, created_at: realSec(), tags: [["d", dTag(g.id, dev, i)], ["g", g.id], ["k", "board"]], content: await encryptForGroup(g.key, await deflate(json)) }, sk);
    const done = await Promise.allSettled(getPool().publish(urls, ev));
    if (done.some((x) => x.status === "fulfilled")) sent.set(i, g.key + json);
  }
}

export async function readBoardEvent(ev: Event, g: Group): Promise<Snapshot | null> {
  if (ev.kind !== KIND || ev.content.length > MAX_EVENT || !verifyEvent(ev)) return null;
  try {
    const s = JSON.parse(await inflate(await openFrom(g, ev), 1_000_000)) as Snapshot;
    return s && typeof s === "object" ? { els: Array.isArray(s.els) ? s.els : [], clearedAt: s.clearedAt, dead: Array.isArray(s.dead) ? s.dead : [] } : null;
  } catch { return null; }
}

/** The copies on the relays, those there now and those still to come. `onReady` once everything stored has arrived. */
export async function watchBoard(g: Group, onCopy: (s: Snapshot) => void, onReady: () => void): Promise<() => void> {
  if (isDemo()) return () => {};
  const waiting: Promise<void>[] = [];
  const sub = getPool().subscribeMany(await relays(), { kinds: [KIND], "#g": [g.id], "#k": ["board"], limit: 120 }, {
    onevent: (ev: Event) => { waiting.push(db.groups.get(g.id).then((now) => readBoardEvent(ev, now ?? g)).then((s) => { if (s) onCopy(s); }).catch(() => {})); },
    oneose: () => { void Promise.all(waiting.splice(0)).then(onReady); },
  });
  return () => sub.close();
}
