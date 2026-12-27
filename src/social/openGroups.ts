/**
 * Course groups that are open to the whole course.
 *
 * A private group is joined only through its invite link. An open group is also announced in the course:
 * a small replaceable Nostr event (kind 30078, one per group and owner) that carries the group's name and key.
 * - The room tag is not the course id itself but SHA-256(course id + "|groups"), and the content is AES-GCM
 *   encrypted with the course's key (courseSeal.ts). Someone reading the relays sees neither the course nor
 *   the group unless they work that key out from the institution and the course code. Earlier versions used a key made
 *   from the course id, which public posts carry in the open; those announcements are still read, and new ones don't.
 * - So "open" means open to anyone who has the course in Havruta, not checked against Moodle's enrolment.
 *   Sensitive material belongs in a private group.
 * - Closing republishes the announcement without the key; the group then leaves the list. People who
 *   already joined keep the key: with no server, nothing can take it back.
 */
import { finalizeEvent, verifyEvent, type Event } from "nostr-tools";
import { db, getKV, setKV, type Group } from "../db/db";
import { b64 } from "../crypto/vault";
import { enqueue } from "../sync/outbox";
import { isDemo } from "../demo/mode";
import { openForCourse, sealForCourse } from "./courseSeal";
import { decryptForGroup, encryptForGroup, getPool, identity, relays } from "./nostr";

export const OPEN_GROUP_KIND = 30078;
const TAG = "open-group";

export interface OpenGroup { id: string; name: string; key: string; owner: string; at: number }

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}
const hex = (u: Uint8Array) => [...u].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The relay room for a course's open groups, and the key their announcements are sealed with. */
export async function openRoom(courseHash: string): Promise<string> { return hex(await sha256(`${courseHash}|groups`)); }
export async function announceKey(courseHash: string): Promise<string> { return b64.encode(await sha256(`havruta-open-groups-v1|${courseHash}`)); }

/** The signed announcement (or, with open=false, the closing notice) for a group. */
export async function announcementEvent(g: Group, open: boolean, sk: Uint8Array, at = Math.floor(Date.now() / 1000)): Promise<Event> {
  const body = open ? { v: 1, i: g.id, n: g.name.slice(0, 80), k: g.key } : { v: 1, i: g.id, closed: true };
  const content = (await sealForCourse(g, JSON.stringify(body))) ?? (await encryptForGroup(await announceKey(g.courseHash), JSON.stringify(body)));
  return finalizeEvent({ kind: OPEN_GROUP_KIND, created_at: at, content,
    tags: [["d", `havruta-group:${g.id}`], ["t", "havruta-v1"], ["r", await openRoom(g.courseHash)], ["k", TAG]] }, sk);
}

/** Read one announcement. null for anything that is not a valid announcement for this course. */
export async function readAnnouncement(ev: Event, courseHash: string): Promise<(OpenGroup & { closed: boolean }) | null> {
  if (ev.kind !== OPEN_GROUP_KIND || !verifyEvent(ev)) return null;
  const room = await openRoom(courseHash);
  if (!ev.tags.some((t) => t[0] === "r" && t[1] === room)) return null;
  const d = ev.tags.find((t) => t[0] === "d")?.[1] ?? "";
  try {
    const raw = ev.content.startsWith("{") ? (await openForCourse({ courseHash }, ev.content)) ?? "" : await decryptForGroup(await announceKey(courseHash), ev.content);
    const j = JSON.parse(raw) as { i?: unknown; n?: unknown; k?: unknown; closed?: unknown };
    if (typeof j.i !== "string" || d !== `havruta-group:${j.i}`) return null;
    if (j.closed === true) return { id: j.i, name: "", key: "", owner: ev.pubkey, at: ev.created_at, closed: true };
    if (typeof j.k !== "string" || b64.decode(j.k).length !== 32) return null;
    const name = typeof j.n === "string" && j.n.trim() ? j.n.trim().slice(0, 80) : "Group";
    return { id: j.i, name, key: j.k, owner: ev.pubkey, at: ev.created_at, closed: false };
  } catch {
    return null;
  }
}

/** Merge a new announcement into the list: newest per owner and group wins; a closing notice removes it. */
export function mergeOpen(list: (OpenGroup & { closed?: boolean })[], a: OpenGroup & { closed: boolean }): OpenGroup[] {
  const same = (x: OpenGroup) => x.id === a.id && x.owner === a.owner;
  const prev = list.find(same);
  if (prev && prev.at > a.at) return list.filter((x) => !x.closed);
  const rest = list.filter((x) => !same(x) && !x.closed);
  return a.closed ? rest : [...rest, { id: a.id, name: a.name, key: a.key, owner: a.owner, at: a.at }].sort((x, y) => y.at - x.at);
}

const kvKey = (courseHash: string) => `openGroups.${courseHash}`;
/** Closing notices seen, so an older announcement arriving later does not bring a closed group back. */
const closedKey = (courseHash: string) => `openGroups.closed.${courseHash}`;

/** Listen for the course's open groups; the list lives in KV `openGroups.<courseHash>`. */
export async function subscribeOpenGroups(courseHash: string): Promise<() => void> {
  const urls = await relays();
  if (!urls.length) return () => {};
  const room = await openRoom(courseHash);
  const sub = getPool().subscribeMany(urls, { kinds: [OPEN_GROUP_KIND], "#r": [room], "#k": [TAG], limit: 200 }, {
    onevent: (ev) => { void (async () => {
      const a = await readAnnouncement(ev, courseHash);
      if (!a) return;
      const closed = await getKV<Record<string, number>>(closedKey(courseHash), {});
      const ck = `${a.owner}:${a.id}`;
      if (a.closed) await setKV(closedKey(courseHash), { ...closed, [ck]: Math.max(closed[ck] ?? 0, a.at) });
      else if ((closed[ck] ?? 0) >= a.at) return;
      await setKV(kvKey(courseHash), mergeOpen(await getKV<OpenGroup[]>(kvKey(courseHash), []), a));
    })(); },
  });
  return () => sub.close();
}

/** Open a group of mine to its course, or close it. Queued in the outbox, so it also works offline. */
export async function setGroupOpen(g: Group, open: boolean) {
  const { sk, pk } = await identity();
  if (g.owner && g.owner !== pk) throw new Error("NOT_OWNER");
  await db.groups.update(g.id, { open, owner: pk });
  const ev = await announcementEvent(g, open, sk);
  if (!isDemo()) await enqueue("nostr-publish", ev); // demo mode talks to no relay
  // Show the change here at once, without waiting for the relays.
  const a = { id: g.id, name: g.name, key: open ? g.key : "", owner: pk, at: ev.created_at, closed: !open };
  if (!open) {
    const closed = await getKV<Record<string, number>>(closedKey(g.courseHash), {});
    await setKV(closedKey(g.courseHash), { ...closed, [`${pk}:${g.id}`]: ev.created_at });
  }
  await setKV(kvKey(g.courseHash), mergeOpen(await getKV<OpenGroup[]>(kvKey(g.courseHash), []), a));
}

export const openGroupsKV = kvKey;
