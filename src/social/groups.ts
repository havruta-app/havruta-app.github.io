import { addTombstone, db, type Group } from "../db/db";
import { b64 } from "../crypto/vault";
import { track } from "../usageLazy";
import { boardKey, talkKey } from "./boardKey";

/** Create a study group with a fresh 256-bit shared key. */
export async function createGroup(name: string, courseHash: string, open = false, pair?: Group["pair"]): Promise<Group> {
  track("group-create");
  const key = b64.encode(crypto.getRandomValues(new Uint8Array(32)));
  const pk = await import("./nostr").then((n) => n.identity()).then((i) => i.pk, () => undefined);
  const g: Group = { id: crypto.randomUUID(), name, courseHash, key, createdAt: Date.now(), owner: pk, ...(pair ? { pair } : {}) };
  await db.groups.put(g);
  if (open) { const { setGroupOpen } = await import("./openGroups"); await setGroupOpen(g, true); }
  return { ...g, open };
}

/** Leave: delete locally and record a tombstone so cloud backups from other devices do not bring it back. */
export async function leaveGroup(id: string) {
  await db.groups.delete(id);
  await db.kv.bulkDelete([boardKey(id), talkKey(id), `gsync.${id}`, `gsync.in.${id}`, `group.members.${id}`]);
  await db.events.where("groupId").equals(id).delete();
  await addTombstone("groups", id);
}

/** The key travels in the URL fragment (#...), which browsers never send to any server. */
export function inviteLink(g: Group, origin = `${location.origin}${location.pathname}`): string {
  const payload = b64.encode(new TextEncoder().encode(JSON.stringify({ i: g.id, n: g.name, c: g.courseHash, k: g.key, ...(g.owner ? { o: g.owner } : {}), ...(g.keyAt ? { t: g.keyAt } : {}), ...(g.pair ? { p: g.pair.a } : {}) })));
  return `${origin}#join=${encodeURIComponent(payload)}`;
}

export function parseInvite(hash: string): Group | null {
  const m = hash.match(/join=([^&]+)/);
  if (!m) return null;
  try {
    const j = JSON.parse(new TextDecoder().decode(b64.decode(decodeURIComponent(m[1]))));
    if (!j.i || !j.k || !j.c) return null;
    return { id: j.i, name: j.n ?? "Group", courseHash: j.c, key: j.k, createdAt: Date.now(), ...(/^[0-9a-f]{64}$/.test(j.o) ? { owner: j.o } : {}), ...(Number.isInteger(j.t) && j.t > 0 ? { keyAt: j.t } : {}), ...(Number.isInteger(j.p) && j.p > 0 ? { pair: { a: j.p } } : {}) };
  } catch {
    return null;
  }
}

/** Joining, or opening a new link of a group I am already in: its earlier keys stay, so old messages still open. */
export async function joinGroup(g: Group) {
  track("group-join");
  const mine = await db.groups.get(g.id), older = mine && (mine.keyAt ?? 0) > (g.keyAt ?? 0);
  if (mine) await db.groups.put({ ...mine, ...(older ? {} : { key: g.key, keyAt: g.keyAt, lost: undefined, oldKeys: otherKeys(g.key, mine) }), owner: mine.owner ?? g.owner, open: g.open ?? mine.open, joinedAt: Date.now() });
  else await db.groups.put({ ...g, joinedAt: Date.now() });
  await db.kv.delete(`gsync.${g.id}`); // read the history now
}
const otherKeys = (key: string, ...from: (Group | undefined)[]) => [...new Set(from.flatMap((x) => (x ? [x.key, ...(x.oldKeys ?? [])] : [])))].filter((k) => k !== key).slice(0, 20);

/** The same group on two of my devices: the later key wins, and every key either had is kept. */
export function mergeGroup(mine: Group | undefined, theirs: Group): Group {
  if (!mine) return theirs;
  const [older, newer] = (mine.keyAt ?? 0) > (theirs.keyAt ?? 0) ? [theirs, mine] : [mine, theirs];
  const oldKeys = otherKeys(newer.key, newer, older), removed = [...new Set([...(older.removed ?? []), ...(newer.removed ?? [])])];
  return { ...older, ...newer, owner: newer.owner ?? older.owner, lost: older.key === newer.key ? mine.lost && theirs.lost : newer.lost, oldKeys: oldKeys.length ? oldKeys : undefined, removed: removed.length ? removed : undefined };
}
