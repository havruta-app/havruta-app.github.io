/**
 * The notebook in a real folder on the computer (File System Access: Chrome and Edge on a computer). Every note in it is an
 * ordinary .md file, so Obsidian or any editor can open the same folder.
 *
 * Nothing is overwritten blindly. For each file the text both sides last agreed on is remembered (a hash). Only the file
 * changed: the note takes it. Only the note changed: the file is written, after looking at it once more. Both changed: neither
 * is touched, and the student chooses; the other text goes to the note's earlier versions. A file is never deleted because a
 * note was; a note is never deleted because a file was. The handle and the hashes stay on this device (kv "cloud.*").
 */
import { db, getKV, setKV } from "../db/db";
import { folderLinkSupported, placeOf, type CourseLike } from "./folderLink";
import { MAX_VERSIONS, withVersion, type Note } from "./notes";
import { cleanFolder, createNote, fileNameOf, GENERAL, isNoteFile, MAX_NOTE_FILE, splitFile, titleOfFile, typing } from "./tree";

export const DISK_KEY = "cloud.notesdisk", MAP = "cloud.notesdisk.map", STATE = "cloud.notesdisk.state";
type Perm = "granted" | "denied" | "prompt";
interface Writable { write(s: string | Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }
export interface DiskFile { kind: "file"; name: string; getFile(): Promise<File>; createWritable(): Promise<Writable> }
export interface DiskDir {
  kind: "directory"; name: string; values(): AsyncIterable<DiskDir | DiskFile>;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DiskDir>; getFileHandle(name: string, o?: { create?: boolean }): Promise<DiskFile>; removeEntry(name: string): Promise<void>;
  queryPermission?(o: { mode: "readwrite" }): Promise<Perm>; requestPermission?(o: { mode: "readwrite" }): Promise<Perm>;
}
/** What is known about one note's file. `off`: the file is gone from the folder, the note stays only here. */
export interface Rec { path: string; mtime: number; size: number; hash: string; title: string; courseId: string; folder: string; clash?: boolean; off?: boolean }
export type DiskMap = Record<string, Rec>;
export interface Disk { name: string; handle: DiskDir; since: number }
export interface DiskState { at: number; locked?: boolean; failed?: boolean; added: number; updated: number; written: number; clashes: number }

export const diskSupported = folderLinkSupported;
/** Short and stable (cyrb53): tells texts apart, not a seal. */
export function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${s.length.toString(36)}.${((b >>> 0) * 4294967296 + (a >>> 0)).toString(36)}`;
}

/* ---------- files ---------- */
interface Found { path: string; handle: DiskFile; file: File }
async function walk(dir: DiskDir, prefix = "", out: Found[] = [], depth = 0): Promise<Found[]> {
  for await (const e of dir.values()) {
    if (e.name.startsWith(".")) continue; // .obsidian, .trash, .git
    const path = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.kind === "directory") { if (depth < 7 && e.name !== "node_modules") await walk(e, path, out, depth + 1); }
    else if (isNoteFile(e.name) && out.length < 3000) { const file = await e.getFile(); if (file.size <= MAX_NOTE_FILE) out.push({ path, handle: e, file }); }
  }
  return out;
}
const split = (path: string) => { const p = path.split("/"), name = p.pop()!; return { dirs: p, name }; };
async function dirAt(root: DiskDir, dirs: string[], create = false) { let d = root; for (const x of dirs) d = await d.getDirectoryHandle(x, { create }); return d; }
async function find(root: DiskDir, path: string): Promise<Found | null> {
  try { const { dirs, name } = split(path), handle = await (await dirAt(root, dirs)).getFileHandle(name); return { path, handle, file: await handle.getFile() }; } catch (e) { if ((e as DOMException).name === "NotFoundError") return null; throw e; }
}
async function write(h: DiskFile, text: string): Promise<File> { const w = await h.createWritable(); try { await w.write(text); await w.close(); } catch (e) { await w.abort?.().catch(() => {}); throw e; } return h.getFile(); }
/** A name nobody has in that folder. Compared without case: Windows and Mac see "A.md" and "a.md" as one file. */
async function freeName(dir: DiskDir, base: string): Promise<string> {
  const has = new Set<string>(); for await (const e of dir.values()) has.add(e.name.normalize("NFC").toLowerCase());
  let n = `${base}.md`, i = 2; while (has.has(n.toLowerCase())) n = `${base} (${i++}).md`;
  return n;
}

export interface Ctx { root: DiskDir; courses: (CourseLike & { name: string })[]; /** Notes made before this are not written unless asked for. */ since: number; now?: number }

/** One reading of the folder, both ways. `only`: just this note, right after it was saved. `all`: write older notes too. */
export async function syncDisk(c: Ctx, o: { only?: string; all?: boolean } = {}): Promise<DiskState> {
  const now = c.now ?? Date.now(), map = { ...(await getKV<DiskMap>(MAP, {})) }, r: DiskState = { at: now, added: 0, updated: 0, written: 0, clashes: 0 };
  const placeIn = (path: string) => { const p = placeOf(path, {}, c.courses); return p ? { courseId: p.courseId, folder: cleanFolder(p.dir) } : { courseId: GENERAL, folder: cleanFolder(split(path).dirs.join("/")) }; };
  const dirsOf = (n: Pick<Note, "courseId" | "folder">) => {
    const inner = cleanFolder(n.folder).split("/").filter(Boolean).map(fileNameOf); if (n.courseId === GENERAL) return inner;
    // The course's folder that is already there, under whatever name the student gave it.
    for (const x of Object.values(map)) if (x.courseId === n.courseId && !x.off) { const p = placeOf(x.path, {}, c.courses); if (p?.courseId === n.courseId) return [...p.base.split("/"), ...inner]; }
    return [fileNameOf(c.courses.find((x) => x.id === n.courseId)?.name ?? n.courseId), ...inner];
  };
  const agree = (id: string, n: Note, f: { path: string; file: File }, h: string) => { map[id] = { path: f.path, mtime: f.file.lastModified, size: f.file.size, hash: h, title: n.title, courseId: n.courseId, folder: cleanFolder(n.folder) }; };
  const pull = async (n: Note, f: Found, body: string) => { 
    // Reading the file took a moment. Written here meanwhile: leave both, and the next reading sees that both changed.
    const next = await db.transaction("rw", db.notes, async () => {
      const cur = await db.notes.get(n.id); if (!cur || cur.deleted || cur.body !== n.body || typing.has(n.id)) return null;
      const x = { ...cur, body, versions: withVersion(cur.versions, cur.body, body, now), updatedAt: Date.now() }; await db.notes.put(x); return x;
    });
    if (next) { agree(n.id, next, f, hash(body)); r.updated++; }
  };
  const create = async (n: Note) => { const dirs = dirsOf(n), dir = await dirAt(c.root, dirs, true), name = await freeName(dir, fileNameOf(n.title)), h = await dir.getFileHandle(name, { create: true }); agree(n.id, n, { path: [...dirs, name].join("/"), file: await write(h, n.body) }, hash(n.body)); r.written++; };

  const pair = async (id: string, n: Note, f: Found) => {
    const rec = map[id], mine = hash(n.body), moved = rec.title !== n.title || rec.courseId !== n.courseId || rec.folder !== cleanFolder(n.folder);
    let text: string | null = null;
    if (rec.clash || rec.off || rec.mtime !== f.file.lastModified || rec.size !== f.file.size || mine !== rec.hash || moved) text = await f.file.text();
    if (text === null) return;
    const s = splitFile(text), theirs = hash(s.body);
    if (theirs !== mine && theirs !== rec.hash && (mine !== rec.hash || typing.has(id))) { map[id] = { ...rec, off: undefined, clash: true }; r.clashes++; return; }
    if (theirs !== mine && theirs !== rec.hash) await pull(n, f, s.body);
    else if (theirs !== mine) {
      const last = await f.handle.getFile(); // once more, just before writing
      if (last.lastModified !== f.file.lastModified || last.size !== f.file.size) return; // changing right now: next time
      const out = s.head + n.body;
      agree(id, n, { path: f.path, file: await write(f.handle, s.crlf ? out.replace(/\n/g, "\r\n") : out) }, mine); r.written++;
    } else agree(id, n, f, mine);
    if (!moved || (theirs !== mine && theirs !== rec.hash)) return;
    // Renamed or moved here: the file follows. The new one is written first and only then the old one goes.
    const old = split(f.path), dirs = rec.courseId === n.courseId && rec.folder === cleanFolder(n.folder) ? old.dirs : dirsOf(n), ext = old.name.match(/\.[^.]+$/)?.[0] ?? ".md";
    if (dirs.join("/") === old.dirs.join("/") && `${fileNameOf(n.title)}${ext}`.toLowerCase() === old.name.normalize("NFC").toLowerCase()) return;
    const dir = await dirAt(c.root, dirs, true), name = await freeName(dir, fileNameOf(n.title)), whole = await (await f.handle.getFile()).text();
    const file = await write(await dir.getFileHandle(name, { create: true }), whole);
    if ((await file.text()) === whole) { await (await dirAt(c.root, old.dirs)).removeEntry(old.name); agree(id, n, { path: [...dirs, name].join("/"), file }, map[id].hash); }
  };

  if (o.only) {
    const n = await db.notes.get(o.only), rec = map[o.only];
    if (n && !n.deleted) {
      if (!rec) { if (n.body.trim() && (o.all || n.createdAt >= c.since)) await create(n); }
      else if (!rec.off) { const f = await find(c.root, rec.path); if (f) await pair(n.id, n, f); }
    }
  } else {
    const files = await walk(c.root), byPath = new Map(files.map((f) => [f.path, f])), notes = new Map((await db.notes.toArray()).map((n) => [n.id, n]));
    for (const id of Object.keys(map)) if (!notes.has(id)) delete map[id];
    const known = new Set(Object.values(map).map((x) => x.path));
    const fresh = [] as (Found & { body: string; hash: string })[];
    for (const f of files) if (!known.has(f.path)) { const { body } = splitFile(await f.file.text()); if (!body.includes("\u0000")) fresh.push({ ...f, body, hash: hash(body) }); }
    // A file that went away while the same text turned up elsewhere was moved or renamed on the computer.
    for (const [id, rec] of Object.entries(map)) {
      const n = notes.get(id)!; if (byPath.has(rec.path) || n.deleted) continue;
      const i = fresh.findIndex((f) => f.hash === rec.hash && f.body.trim());
      if (i < 0) { map[id] = { ...rec, off: true, clash: undefined }; continue; }
      const [f] = fresh.splice(i, 1), kept = rec.title === n.title && rec.courseId === n.courseId && rec.folder === cleanFolder(n.folder), to = placeIn(f.path), title = titleOfFile(split(f.path).name);
      const next: Note = kept ? { ...n, title: fileNameOf(n.title) === title ? n.title : title, courseId: to.courseId, folder: to.folder || undefined, updatedAt: Date.now() } : n;
      if (kept) await db.notes.update(id, { title: next.title, courseId: next.courseId, folder: next.folder, updatedAt: next.updatedAt }); // the text stays as it is now
      notes.set(id, next); map[id] = { ...rec, path: f.path, mtime: f.file.lastModified, size: f.file.size, off: undefined, title: next.title, courseId: next.courseId, folder: cleanFolder(next.folder) };
      byPath.set(f.path, f); r.updated++;
    }
    const loose = [...notes.values()].filter((n) => !n.deleted && !map[n.id]);
    for (const f of fresh) {
      const to = placeIn(f.path), title = titleOfFile(split(f.path).name);
      // The same note may have come here already through the cloud.
      const twin = loose.find((n) => !map[n.id] && n.courseId === to.courseId && cleanFolder(n.folder) === to.folder && fileNameOf(n.title).toLowerCase() === fileNameOf(title).toLowerCase());
      if (twin) { agree(twin.id, twin, f, twin.body === f.body ? f.hash : ""); if (twin.body !== f.body) { map[twin.id].clash = true; r.clashes++; } continue; }
      const n = await createNote({ ...to, title, body: f.body }); agree(n.id, n, f, f.hash); r.added++;
    }
    const done = new Set(fresh.map((f) => f.path));
    for (const [id, rec] of Object.entries(map)) { const n = notes.get(id), f = byPath.get(rec.path); if (n && !n.deleted && f && !done.has(rec.path)) await pair(id, (await db.notes.get(id)) ?? n, f); }
    for (const n of loose) if (!map[n.id] && n.body.trim() && (o.all || n.createdAt >= c.since)) await create(n);
  }
  r.clashes = Object.values(map).filter((x) => x.clash).length;
  await setKV(MAP, map);
  return r;
}

/** Both sides changed and the student chose. The text not chosen is kept among the note's earlier versions. */
export async function settle(c: Ctx, id: string, keep: "disk" | "mine"): Promise<void> {
  const map = { ...(await getKV<DiskMap>(MAP, {})) }, rec = map[id], n = await db.notes.get(id), f = rec && (await find(c.root, rec.path));
  if (!rec || !n) return;
  if (!f) { map[id] = { ...rec, clash: undefined, off: true }; await setKV(MAP, map); return; }
  const s = splitFile(await f.file.text());
  const body = await db.transaction("rw", db.notes, async () => { // the note as it is now, not as it was before the file was read
    const cur = (await db.notes.get(id)) ?? n, [body, lost] = keep === "disk" ? [s.body, cur.body] : [cur.body, s.body];
    await db.notes.put({ ...cur, body, versions: lost.trim() && lost !== body ? [...cur.versions, { at: Date.now(), body: lost }].slice(-MAX_VERSIONS) : cur.versions, updatedAt: Date.now() });
    return body;
  });
  const out = s.head + body, file = keep === "disk" ? f.file : await write(f.handle, s.crlf ? out.replace(/\n/g, "\r\n") : out);
  map[id] = { ...rec, clash: undefined, off: undefined, mtime: file.lastModified, size: file.size, hash: hash(body) };
  await setKV(MAP, map);
}

/* ---------- in the app ---------- */
const usable = (d: Disk | null): d is Disk => typeof d?.handle?.getDirectoryHandle === "function";
export const getDisk = async () => { const d = await getKV<Disk | null>(DISK_KEY, null); return usable(d) ? d : null; };
type Picker = { showDirectoryPicker?: (o?: { id?: string; mode?: "readwrite" }) => Promise<DiskDir> };

/** Opens the folder window and connects what was chosen. Throws AbortError when it was closed. */
export async function connectDisk(): Promise<Disk> {
  const pick = (window as unknown as Picker).showDirectoryPicker; if (!pick) throw new Error("FOLDER_UNSUPPORTED");
  const handle = await pick({ id: "havruta-files", mode: "readwrite" });
  if (handle.requestPermission && (await handle.requestPermission({ mode: "readwrite" })) !== "granted") throw new Error("FOLDER_PERMISSION");
  const d = { name: handle.name, handle, since: Date.now() };
  await setKV(MAP, {}); await setKV(STATE, null); await setKV(DISK_KEY, d);
  return d;
}
/** The notes stay here and the files stay there; they just stop following each other. */
export async function disconnectDisk() { await db.kv.bulkDelete([DISK_KEY, MAP, STATE]); }

let queue: Promise<unknown> = Promise.resolve();
/** One at a time, also across tabs. */
function alone<T>(f: () => Promise<T>): Promise<T> {
  const run = () => (navigator.locks ? (navigator.locks.request("havruta-notes-disk", f) as Promise<T>) : f()), p = queue.then(run, run);
  queue = p.catch(() => {}); return p;
}
async function ctx(ask: boolean): Promise<Ctx | "none" | "locked"> {
  const d = await getDisk(); if (!d) return "none";
  let p: Perm = (await d.handle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  if (p !== "granted" && ask) p = (await d.handle.requestPermission?.({ mode: "readwrite" })) ?? "granted";
  if (p !== "granted") { const s = await getKV<DiskState | null>(STATE, null); if (!s?.locked) await setKV(STATE, { added: 0, updated: 0, written: 0, clashes: 0, ...s, at: s?.at ?? 0, locked: true }); return "locked"; }
  const { courseName } = await import("../courses/prefs");
  return { root: d.handle, since: d.since, courses: (await db.courses.toArray()).map((c) => ({ ...c, alias: courseName(c), name: courseName(c) })) };
}
/** `ask`: from a click, so the browser may show its question. Returns null when there is no folder, or no permission yet. */
export async function runDisk(o: { only?: string; all?: boolean; ask?: boolean } = {}): Promise<DiskState | null> {
  const c = await ctx(!!o.ask); if (typeof c === "string") return null;
  return alone(async () => {
    try { const r = await syncDisk(c, o); await setKV(STATE, r); return r; }
    catch (e) { console.warn("notes folder", (e as Error).name); const s = await getKV<DiskState | null>(STATE, null); const r = { added: 0, updated: 0, written: 0, clashes: s?.clashes ?? 0, at: s?.at ?? 0, failed: true }; await setKV(STATE, r); return r; }
  });
}
export async function settleClash(id: string, keep: "disk" | "mine") { const c = await ctx(true); if (typeof c === "string") return; await alone(async () => { await settle(c, id, keep); await setKV(STATE, await syncDisk(c, { only: id })); }); }

const soon = new Map<string, ReturnType<typeof setTimeout>>();
/** A little after a save: this note's file. Without an id: the whole folder. */
export function diskSoon(id = "") { clearTimeout(soon.get(id)); soon.set(id, setTimeout(() => { soon.delete(id); void getDisk().then((d) => d && runDisk(id ? { only: id } : {})).catch(() => {}); }, 900)); }
