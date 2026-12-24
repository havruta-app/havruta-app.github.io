/**
 * The group's whiteboard for those who were not in the room: whoever was in it leaves an encrypted copy on the relays,
 * and the next one to open the board gets it. Copies from several people merge in any order (canvas.ts). Pictures on
 * the board are too big for the relays and stay on the devices that were there.
 */
import { finalizeEvent, verifyEvent, type Event } from "nostr-tools";
import type { Group } from "../db/db";
import { isDemo } from "../demo/mode";
import { inflate, deflate } from "../share/codec";
import { deviceTag } from "./roomTalk";
import { snapshotParts, type Canvas, type Snapshot } from "./canvas";
import { encryptForGroup, getPool, identity, openWith, relays } from "./nostr";

const KIND = 30078; // addressable: my next copy replaces this one
const MAX_PARTS = 12, PART_CHARS = 60_000, MAX_EVENT = 120_000;
const dTag = (gid: string, dev: string, i: number) => `havruta-board|${gid}|${dev}|${i}`;

export function boardParts(cv: Canvas): Snapshot[] {
  const els = Object.fromEntries(Object.entries(cv.els).filter(([, e]) => e.kind !== "image"));
  const dead = Object.fromEntries(Object.entries(cv.dead).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 500));
  return snapshotParts({ ...cv, els, dead }, PART_CHARS).slice(0, MAX_PARTS);
}

export async function shareBoard(g: Group, cv: Canvas) {
  if (isDemo() || g.lost) return;
  const { sk } = await identity(), urls = await relays(), now = Math.floor(Date.now() / 1000), dev = await deviceTag();
  for (const [i, part] of boardParts(cv).entries()) {
    const ev = finalizeEvent({ kind: KIND, created_at: now, tags: [["d", dTag(g.id, dev, i)], ["g", g.id], ["k", "board"]], content: await encryptForGroup(g.key, await deflate(JSON.stringify(part))) }, sk);
    await Promise.allSettled(getPool().publish(urls, ev));
  }
}

export async function readBoardEvent(ev: Event, g: Group): Promise<Snapshot | null> {
  if (ev.kind !== KIND || ev.content.length > MAX_EVENT || !verifyEvent(ev) || (g.removed?.includes(ev.pubkey) && ev.created_at > (g.keyAt ?? 0))) return null;
  try {
    const s = JSON.parse(await inflate(await openWith(g, ev.content), 1_000_000)) as Snapshot;
    return s && typeof s === "object" ? { els: Array.isArray(s.els) ? s.els : [], clearedAt: s.clearedAt, dead: Array.isArray(s.dead) ? s.dead : [] } : null;
  } catch { return null; }
}

export async function fetchBoard(g: Group): Promise<Snapshot[]> {
  if (isDemo()) return [];
  const got = await getPool().querySync(await relays(), { kinds: [KIND], "#g": [g.id], "#k": ["board"], limit: 120 }, { maxWait: 5000 });
  return (await Promise.all(got.map((e) => readBoardEvent(e, g)))).filter((x): x is Snapshot => !!x);
}
