/**
 * The notebooks in the student's own cloud, as real folders and files: Havruta/Notebooks/<notebook>/<folders>/<file>. Off
 * until they turn it on. The rules are those of the folder on the computer (mirror.ts), so a phone, which has no folder,
 * and a computer, which may have one, meet here. A small list next to it says which file is which note.
 */
import { CloudConflict, type CloudPlace, type CloudProvider, type PlaceNode } from "../cloud/types";
import { db, getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";
import { bury } from "../sync/blobs";
import { getMeta, mayWrite } from "../sync/device";
import { unpackHlc } from "../sync/hlc";
import { FILES, NOTES } from "../sync/tables";
import { alone, namedCourses, runDisk } from "./disk";
import { hash, LATE, low, readMap, settleMirror, syncMirror, type DiskMap, type DiskState, type Entry, type Side, type Store } from "./mirror";
import { joinPath, lastOf, parentOf } from "./tree";
import { numberedFile } from "../util/numbered";

export const BOOKS_ON = "settings.syncBooks", BOOKS_INDEX = "havruta-books.json", BOOKS_STATE = "cloud.books.state", BOOKS_KEYS = "cloud.books.keys";
const LOCK = "havruta-notes-cloud", MAX = 40 * 1024 * 1024;

/** A cloud as a place for the notebooks. What is there is read once, and kept up with what is done here. */
export function cloudStore(p: CloudPlace): Store {
  const all = new Map<string, PlaceNode>(), read = new Map<string, Promise<Blob>>();
  const entry = (n: PlaceNode): Entry => ({ path: n.path, size: n.size, mod: n.mod, ver: n.ver, ref: n.id, tag: n.tag, read: () => { const k = `${n.id} ${n.ver}`; let b = read.get(k); if (!b) read.set(k, (b = p.blob(n))); return b; } });
  const under = (dir: string) => [...all.values()].filter((n) => !dir || low(n.path).startsWith(`${low(dir)}/`)), kids = (dir: string) => [...all.values()].filter((n) => low(parentOf(n.path)) === low(dir));
  const folder = async (path: string): Promise<PlaceNode | null> => { if (!path) return null; const hit = all.get(low(path)); if (hit?.dir) return hit; const n = await p.folder(await folder(parentOf(path)), lastOf(path)); all.set(low(path), { ...n, dir: true }); return all.get(low(path))!; };
  const put = (n: PlaceNode, was: string) => { all.delete(low(was)); all.set(low(n.path), n); return entry(n); };
  const store: Store = {
    async list() { all.clear(); for (const n of await p.tree()) all.set(low(n.path), n); return { files: [...all.values()].filter((n) => !n.dir).map(entry), dirs: [...all.values()].filter((n) => n.dir).map((n) => n.path) }; },
    async stat(path, ref) { const n = all.get(low(path)) ?? (ref ? { path, id: ref, size: 0, mod: 0 } : null), x = n && !n.dir ? await p.look(n) : null; if (x) all.set(low(path), x); return x && entry(x); },
    names: async (dir) => new Set(kids(dir).map((n) => low(lastOf(n.path)))),
    async put(path, data, old, id) { const n = await p.upload(await folder(parentOf(path)), lastOf(path), data, old && all.get(low(old.path)), id); return n && put(n, path); },
    async move(e, to) { const n = all.get(low(e.path)); if (!n) throw new Error("MOVE"); return put(await p.move(n, await folder(parentOf(to)), lastOf(to)), e.path); },
    async mkdir(path) { await folder(path); },
    async moveDir(from, to) {
      const n = all.get(low(from)), there = all.get(low(to)), out: [string, Entry][] = []; if (!n?.dir) return out;
      if (!there) { // one step: all that is in it comes along, also what Havruta does not see
        const inside = under(from); const x = await p.move(n, await folder(parentOf(to)), lastOf(to)); put({ ...x, dir: true }, from);
        for (const k of inside) { const e = put({ ...k, path: joinPath(to, k.path.slice(from.length + 1)) }, k.path); if (!k.dir) out.push([k.path, e]); }
        return out;
      }
      for (const k of kids(from)) {
        if (k.dir) { out.push(...(await store.moveDir(k.path, joinPath(to, lastOf(k.path))))); continue; }
        const has = await store.names(to), free = numberedFile(lastOf(k.path), (x) => has.has(low(x)));
        out.push([k.path, await store.move(entry(k), joinPath(to, free))]);
      }
      await store.rmdir(from); return out;
    },
    async rmdir(path) { const n = all.get(low(path)); if (!n?.dir || kids(path).length || !(await p.drop(n))) return false; all.delete(low(path)); return true; },
    ...(p.own ? { own: true } : {}), ...(p.mark ? { async mark(e: Entry, id: string) { const n = all.get(low(e.path)); if (n) { await p.mark!(n, id); n.tag = id; } } } : {}),
    async trash(e) { const n = all.get(low(e.path)); if (n) { await p.trash(n); all.delete(low(e.path)); } },
  };
  return store;
}

interface Index { v: 1; files: Record<string, { path: string; at: number; /** The cloud's own id of the file. */ ref?: string; /** Deleted in Havruta: a file of this one never comes back in. */ dead?: true }>; books: Record<string, { path: string; title: string; at: number }> }
const okPath = (x: unknown): x is string => typeof x === "string" && x.length < 2000 && !x.split("/").some((y) => !y || y === "." || y === "..");
const clean = (x: Partial<Index> | undefined): Index => ({ v: 1, files: Object.fromEntries(Object.entries(x?.files ?? {}).filter(([, e]) => okPath(e?.path) && typeof e.at === "number")), books: Object.fromEntries(Object.entries(x?.books ?? {}).filter(([, e]) => okPath(e?.path) && typeof e.title === "string" && typeof e.at === "number")) });
/** Later entry wins, for each file and each notebook. */
const join = (a: Index, b: Index): Index => { const one = <T extends { at: number }>(x: Record<string, T>, y: Record<string, T>) => { const out = { ...x }; for (const [k, e] of Object.entries(y)) if (e.at >= (out[k]?.at ?? 0)) out[k] = e; return out; }; return { v: 1, files: one(a.files, b.files), books: one(a.books, b.books) }; };

async function sideOf(p: CloudProvider, ids?: Side["ids"], now?: number): Promise<Side> {
  const who = `cloud.books.${p.id}.${hash((await p.connected()) ?? "")}`; // another account is another place
  await setKV(BOOKS_KEYS, `${who}.map`); return { store: cloudStore(await p.books!()), keys: { map: `${who}.map`, dirs: `${who}.dirs` }, courses: await namedCourses(), since: 0, ids, now, max: MAX };
}

/** Runs inside the cloud sync, after the backup: a note and its notebook are known by then, and only their files are new. One at a time from the list read to the list written, so what one round put there always has its name before the next one looks. */
export const syncBooks = async (p: CloudProvider, o: { all?: boolean; now?: number } = {}): Promise<DiskState | null> => (isDemo() || !p.books || !(await getKV<boolean>(BOOKS_ON, false)) ? null : alone(() => round(p, o), LOCK));
async function round(p: CloudProvider, o: { all?: boolean; now?: number }): Promise<DiskState> {
  await mayWrite();
  const now = o.now ?? Date.now(), file = await p.read<Index>(BOOKS_INDEX), index = clean(file?.data), mine: Index = { v: 1, files: {}, books: {} };
  const byPath = <T extends { path: string; at: number }>(x: Record<string, T>) => { const m = new Map<string, T & { id: string }>(); for (const [id, e] of Object.entries(x)) if (e.at >= (m.get(low(e.path))?.at ?? 0)) m.set(low(e.path), { ...e, id }); return m; }, files = byPath(index.files), books = byPath(index.books), byRef = new Map(Object.entries(index.files).filter(([, e]) => e.ref).map(([id, e]) => [e.ref!, { ...e, id }]));
  const ids: Side["ids"] = {
    // What is written on the file itself comes first, then the cloud's own id of it, and its name last.
    get: (e) => { if (e.tag) { const x = index.files[e.tag]; return { id: e.tag, at: x?.at ?? 0, ...(x?.dead ? { dead: true as const } : {}) }; } const x = (e.ref && byRef.get(e.ref)) || files.get(low(e.path)); return x && x.ref && x.ref !== e.ref && c.store.own ? undefined : x; },
    tomb: async (id) => (await db.syncRows.get([FILES, `file:${id}`]))?.deletedAt ?? 0, bury: async (f) => { if (p.store) await bury(db, f, now); },
    mine: async (id) => { const row = p.store ? await db.syncRows.get([`${NOTES}${id}`, `notes:${id}`]) : undefined; if (!row) return true; const { ts, dev } = unpackHlc(row.hlc); return dev === (await getMeta("deviceId", "")) || now - ts > LATE; },
    of: (id) => mine.files[id] ?? index.files[id], book: (path) => books.get(low(path)),
    put: (id, path, ref) => { const was = index.files[id]; if (was?.path !== path || was.dead || was.ref !== ref) mine.files[id] = { path, ...(ref ? { ref } : {}), at: Math.max(now, (was?.at ?? 0) + 1) }; else delete mine.files[id]; },
    drop: (id, path, ref) => { if (!index.files[id]?.dead) mine.files[id] = { path, ...(ref ? { ref } : {}), at: Math.max(now, (index.files[id]?.at ?? 0) + 1), dead: true }; },
    putBook: (id, path, title) => { if (index.books[id]?.path !== path || index.books[id].title !== title) mine.books[id] = { path, title, at: now }; },
  };
  const c = await sideOf(p, ids, now), said = () => Object.keys(mine.files).length + Object.keys(mine.books).length > 0;
  try {
    const r = await syncMirror(c, { all: o.all }); await setKV(BOOKS_STATE, r); if (r.written || r.binned || said()) r.news = true;
    if (r.added || r.updated) void runDisk().catch(() => {});
    return r;
  } catch (e) { await setKV(BOOKS_STATE, { ...((await getKV<DiskState | null>(BOOKS_STATE, null)) ?? { at: 0, added: 0, updated: 0, written: 0, clashes: 0 }), failed: true }); throw e; }
  finally { if (said()) await writeIndex(p, index, mine, file?.etag); }
}
async function writeIndex(p: CloudProvider, index: Index, mine: Index, etag?: string) {
  for (let i = 0; ; i++) {
    try { await p.write(BOOKS_INDEX, join(index, mine), etag); } catch (e) { if (!(e instanceof CloudConflict) || i >= 4) throw e; }
    // Google Drive can't refuse a write that covers another device's, so what is there is read again: whatever is missing of either is put back.
    const again = await p.read<Index>(BOOKS_INDEX), now = clean(again?.data), all = join(index, mine), lost = <T extends { at: number }>(a: Record<string, T>, b: Record<string, T>) => Object.entries(a).some(([k, e]) => (b[k]?.at ?? 0) < e.at);
    if (!lost(all.files, now.files) && !lost(all.books, now.books)) return; if (i >= 4) throw new CloudConflict();
    index = join(index, now); etag = again?.etag;
  }
}
/** The list of what both sides have, for this cloud. */
export const cloudMap = async (): Promise<DiskMap> => { const k = await getKV<string | null>(BOOKS_KEYS, null); return k ? readMap(k) : {}; };
/** Both sides changed a note, and the student chose. */
export async function settleCloud(id: string, keep: "disk" | "mine") {
  const { activeProvider, syncNow } = await import("../cloud"), p = await activeProvider(); if (!p?.books) return; await p.renew?.();
  const c = await sideOf(p); await c.store.list(); await alone(() => settleMirror(c, id, keep), LOCK); await syncNow(p);
}
/** Turned on or off, or everything asked for again. */
export async function turnBooks(on: boolean, all = false) {
  await setKV(BOOKS_ON, on); if (!on) return;
  const { activeProvider, syncNow } = await import("../cloud"), p = await activeProvider(); if (!p) return; await p.renew?.();
  if (all && p.books) await syncBooks(p, { all: true }); const r = await syncNow(p); if (r.booksError) throw r.booksError;
}
