/**
 * The notebooks in a real folder on the computer (File System Access: Chrome and Edge on a computer). A note is an ordinary
 * .md file, a PDF is a PDF and a folder is a folder, so Obsidian or any editor can open the same place. What goes where, and
 * what happens when both sides changed, is in mirror.ts. The handle and the lists stay on this device (kv "cloud.*").
 */
import { db, getKV, setKV } from "../db/db";
import { folderLinkSupported, type CourseLike } from "./folderLink";
import { folderKey, low, pathThere, settleMirror, syncMirror, writeAgain, type DiskState, type Entry, type Listing, type Side, type Store } from "./mirror";
import { supported } from "./myFiles";
import { cleanFolder, foldersKv, joinPath, lastOf, parentOf } from "./tree";
export { hash, readMap, type DiskMap, type DiskState, type Rec } from "./mirror";

export const DISK_KEY = "cloud.notesdisk", MAP = "cloud.notesdisk.map", STATE = "cloud.notesdisk.state", DIRS = "cloud.notesdisk.dirs";
type Perm = "granted" | "denied" | "prompt";
interface Writable { write(s: string | Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }
export interface DiskFile { kind: "file"; name: string; getFile(): Promise<File>; createWritable(): Promise<Writable>; move?(to: DiskDir, name: string): Promise<void> }
export interface DiskDir {
  kind: "directory"; name: string; values(): AsyncIterable<DiskDir | DiskFile>;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DiskDir>; getFileHandle(name: string, o?: { create?: boolean }): Promise<DiskFile>; removeEntry(name: string): Promise<void>;
  queryPermission?(o: { mode: "readwrite" }): Promise<Perm>; requestPermission?(o: { mode: "readwrite" }): Promise<Perm>;
}
export interface Disk { name: string; handle: DiskDir; since: number; /** Folders that were here before it was connected. */ old?: string[] }

export const diskSupported = folderLinkSupported;

/* ---------- a folder of the computer, as a place for the notebooks ---------- */
const MAX_LIST = 6000, JUNK = /^(\.ds_store|thumbs\.db|desktop\.ini)$/i;
const missing = (e: unknown) => (e as DOMException)?.name === "NotFoundError";
async function dirAt(root: DiskDir, path: string, create = false) { let d = root; for (const x of path ? path.split("/") : []) d = await d.getDirectoryHandle(x, { create }); return d; }
export async function write(h: DiskFile, data: string | Blob): Promise<File> { const w = await h.createWritable(); try { await w.write(data); await w.close(); } catch (e) { await w.abort?.().catch(() => {}); throw e; } return h.getFile(); }
const entry = (path: string, f: File): Entry => ({ path, size: f.size, mod: f.lastModified, read: async () => f });
const equal = async (a: Blob, b: Blob) => { if (a.size !== b.size) return false; const p = new Uint8Array(await a.arrayBuffer()), q = new Uint8Array(await b.arrayBuffer()); return p.every((v, i) => v === q[i]); };

export function diskStore(root: DiskDir): Store {
  const names = async (d: DiskDir) => { const has = new Set<string>(); for await (const e of d.values()) has.add(low(e.name)); return has; };
  /** One file to another place. The browser moves it when it can; else the new one is written and compared, and only then the old one goes. */
  const moveFile = async (from: DiskDir, h: DiskFile, to: DiskDir, name: string): Promise<File> => {
    if (h.move) try { await h.move(to, name); return await (await to.getFileHandle(name)).getFile(); } catch { const f = await to.getFileHandle(name).then((x) => x.getFile()).catch(() => null); if (f && !(await from.getFileHandle(h.name).catch(() => null))) return f; }
    const was = await h.getFile(), at = await to.getFileHandle(name, { create: true }), f = await write(at, was);
    const now = await h.getFile();
    if (now.lastModified !== was.lastModified || now.size !== was.size || !(await equal(was, f))) { await to.removeEntry(name).catch(() => {}); throw new Error("MOVE"); }
    await from.removeEntry(h.name); return f;
  };
  const bare = async (d: DiskDir) => { for await (const e of d.values()) if (!JUNK.test(e.name)) return false; return true; };
  const rmdir = async (path: string) => {
    if (!path) return false; const up = await dirAt(root, parentOf(path)), d = await up.getDirectoryHandle(lastOf(path)); if (!(await bare(d))) return false;
    for (const x of await names(d)) for await (const e of d.values()) if (low(e.name) === x) { await d.removeEntry(e.name); break; }
    await up.removeEntry(lastOf(path)); return true;
  };
  return {
    async list() {
      const out: Listing = { files: [], dirs: [] };
      const walk = async (dir: DiskDir, at: string, depth: number) => {
        for await (const e of dir.values()) {
          if (e.name.startsWith(".")) continue; // .obsidian, .trash, .git
          const path = joinPath(at, e.name);
          if (e.kind === "directory") { if (depth < 8 && e.name !== "node_modules" && out.dirs.length < 3000) { out.dirs.push(path); await walk(e, path, depth + 1); } else out.partial = true; }
          else if (supported(e.name)) { if (out.files.length >= MAX_LIST) { out.partial = true; continue; } try { out.files.push(entry(path, await e.getFile())); } catch (x) { if (!missing(x)) throw x; } }
        }
      };
      await walk(root, "", 0); return out;
    },
    async stat(path) { try { return entry(path, await (await (await dirAt(root, parentOf(path))).getFileHandle(lastOf(path))).getFile()); } catch (e) { if (missing(e)) return null; throw e; } },
    async names(dir) { try { return await names(await dirAt(root, dir)); } catch (e) { if (missing(e)) return new Set(); throw e; } },
    async put(path, data, old) {
      const dir = await dirAt(root, parentOf(path), true), h = await dir.getFileHandle(lastOf(path), { create: true });
      if (old) { const f = await h.getFile(); if (f.lastModified !== old.mod || f.size !== old.size) return null; } // once more, just before writing
      return entry(path, await write(h, data));
    },
    async move(e, to) { const from = await dirAt(root, parentOf(e.path)); return entry(to, await moveFile(from, await from.getFileHandle(lastOf(e.path)), await dirAt(root, parentOf(to), true), lastOf(to))); },
    async mkdir(path) { await dirAt(root, path, true); },
    async moveDir(from, to) {
      const out: [string, Entry][] = [];
      const go = async (a: string, b: string) => {
        const src = await dirAt(root, a), dst = await dirAt(root, b, true), kids: (DiskDir | DiskFile)[] = []; for await (const e of src.values()) kids.push(e);
        for (const e of kids) {
          if (e.kind === "directory") { await go(joinPath(a, e.name), joinPath(b, e.name)); continue; }
          const has = await names(dst), ext = e.name.match(/\.[^.]+$/)?.[0] ?? "", base = e.name.slice(0, e.name.length - ext.length); let n = e.name, i = 2; while (has.has(low(n))) n = `${base} (${i++})${ext}`;
          try { out.push([joinPath(a, e.name), entry(joinPath(b, n), await moveFile(src, e, dst, n))]); } catch (x) { console.warn("folder move", (x as Error).name); } // open in another program: it stays where it was
        }
        await rmdir(a).catch(() => false);
      };
      await go(from, to); return out;
    },
    rmdir,
  };
}

export interface Ctx { root: DiskDir; courses: (CourseLike & { name: string })[]; /** What was made before this is not written unless asked for. */ since: number; old?: string[]; now?: number }
const side = (c: Ctx): Side => ({ store: diskStore(c.root), keys: { map: MAP, dirs: DIRS }, onDisk: true, courses: c.courses, since: c.since, old: c.old, now: c.now });
export const syncDisk = (c: Ctx, o: { only?: string; all?: boolean } = {}): Promise<DiskState> => syncMirror(side(c), o);
/** Where a new PDF goes in the folder. */
export const newPath = async (root: DiskDir, f: Parameters<typeof pathThere>[1]) => pathThere(side({ root, since: 0, courses: await namedCourses() }), f);
export const settle = (c: Ctx, id: string, keep: "disk" | "mine") => settleMirror(side(c), id, keep);

/* ---------- in the app ---------- */
export async function namedCourses() { const { courseName } = await import("../courses/prefs"); return (await db.courses.toArray()).map((c) => ({ ...c, alias: courseName(c), name: courseName(c) })); }
const usable = (d: Disk | null): d is Disk => typeof d?.handle?.getDirectoryHandle === "function";
export const getDisk = async () => { const d = await getKV<Disk | null>(DISK_KEY, null); return usable(d) ? d : null; };
type Picker = { showDirectoryPicker?: (o?: { id?: string; mode?: "readwrite" }) => Promise<DiskDir> };

/** Opens the folder window and connects what was chosen. Throws AbortError when it was closed. */
export async function connectDisk(): Promise<Disk> {
  const pick = (window as unknown as Picker).showDirectoryPicker; if (!pick) throw new Error("FOLDER_UNSUPPORTED");
  const handle = await pick({ id: "havruta-files", mode: "readwrite" });
  if (handle.requestPermission && (await handle.requestPermission({ mode: "readwrite" })) !== "granted") throw new Error("FOLDER_PERMISSION");
  const d: Disk = { name: handle.name, handle, since: Date.now(), old: Object.entries(await foldersKv()).flatMap(([book, l]) => l.flatMap((p) => { const out: string[] = []; for (let x = cleanFolder(p); x; x = parentOf(x)) out.push(folderKey(book, x)); return out; })) };
  await db.kv.bulkDelete([MAP, DIRS, STATE]); await setKV(DISK_KEY, d);
  return d;
}
/** The notes stay here and the files stay there; they just stop following each other. */
export async function disconnectDisk() { await db.kv.bulkDelete([DISK_KEY, MAP, DIRS, STATE]); }

const queues = new Map<string, Promise<unknown>>();
/** One at a time, also across tabs. */
export function alone<T>(f: () => Promise<T>, name = "havruta-notes-disk"): Promise<T> {
  const run = () => (navigator.locks ? (navigator.locks.request(name, f) as Promise<T>) : f()), p = (queues.get(name) ?? Promise.resolve()).then(run, run);
  queues.set(name, p.catch(() => {})); return p;
}
async function ctx(ask: boolean): Promise<Ctx | "none" | "locked"> {
  const d = await getDisk(); if (!d) return "none";
  let p: Perm = (await d.handle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  if (p !== "granted" && ask) p = (await d.handle.requestPermission?.({ mode: "readwrite" })) ?? "granted";
  if (p !== "granted") { const s = await getKV<DiskState | null>(STATE, null); if (!s?.locked) await setKV(STATE, { added: 0, updated: 0, written: 0, clashes: 0, ...s, at: s?.at ?? 0, locked: true }); return "locked"; }
  return { root: d.handle, since: d.since, old: d.old, courses: await namedCourses() };
}
/** `ask`: from a click, so the browser may show its question. Returns null when there is no folder, or no permission yet. */
export async function runDisk(o: { only?: string; all?: boolean; ask?: boolean } = {}): Promise<DiskState | null> {
  const c = await ctx(!!o.ask); if (typeof c === "string") return null;
  return alone(async () => {
    try { const r = await syncDisk(c, o); await setKV(STATE, r); return r; }
    catch (e) { console.warn("notes folder", (e as Error).name); const s = await getKV<DiskState | null>(STATE, null); const r = { added: 0, updated: 0, written: 0, clashes: s?.clashes ?? 0, at: s?.at ?? 0, failed: true }; await setKV(STATE, r); return r; }
  });
}
/** A file that is gone from the folder, written there again. */
export async function putBack(id: string) { const c = await ctx(true); if (typeof c === "string") return; await alone(async () => { await writeAgain(side(c), id); await setKV(STATE, await syncDisk(c)); }); }
export async function settleClash(id: string, keep: "disk" | "mine") { const c = await ctx(true); if (typeof c === "string") return; await alone(async () => { await settle(c, id, keep); await setKV(STATE, await syncDisk(c, { only: id })); }); }

const soon = new Map<string, ReturnType<typeof setTimeout>>();
/** A little after a save: this note's file. Without an id: the whole folder, and at once when something was made or moved. The student's cloud follows, when it keeps the notebooks too. */
export function diskSoon(id = "", ms = 900) {
  clearTimeout(soon.get(id)); soon.set(id, setTimeout(() => { soon.delete(id); void getDisk().then((d) => d && runDisk(id ? { only: id } : {})).catch(() => {}); }, ms));
  clearTimeout(cloud); cloud = setTimeout(() => void import("../cloud").then((m) => m.booksSoon()).catch((e) => console.warn("books cloud", (e as Error).message)), id ? 12_000 : 2500);
}
let cloud: ReturnType<typeof setTimeout> | undefined;
