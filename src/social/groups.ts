import { addTombstone, db, type Group } from "../db/db";
import { b64 } from "../crypto/vault";
import { track } from "../usageLazy";
import { boardKey } from "./boardKey";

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
  await db.kv.delete(boardKey(id));
  await addTombstone("groups", id);
}

/** The key travels in the URL fragment (#...), which browsers never send to any server. */
export function inviteLink(g: Group, origin = `${location.origin}${location.pathname}`): string {
  const payload = b64.encode(new TextEncoder().encode(JSON.stringify({ i: g.id, n: g.name, c: g.courseHash, k: g.key, ...(g.pair ? { p: g.pair.a } : {}) })));
  return `${origin}#join=${encodeURIComponent(payload)}`;
}

export function parseInvite(hash: string): Group | null {
  const m = hash.match(/join=([^&]+)/);
  if (!m) return null;
  try {
    const j = JSON.parse(new TextDecoder().decode(b64.decode(decodeURIComponent(m[1]))));
    if (!j.i || !j.k || !j.c) return null;
    return { id: j.i, name: j.n ?? "Group", courseHash: j.c, key: j.k, createdAt: Date.now(), ...(Number.isInteger(j.p) && j.p > 0 ? { pair: { a: j.p } } : {}) };
  } catch {
    return null;
  }
}

export async function joinGroup(g: Group) { track("group-join"); await db.groups.put({ ...g, joinedAt: Date.now() }); }
