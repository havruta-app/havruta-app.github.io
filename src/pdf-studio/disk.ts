/**
 * PDFs as real files on the computer (File System Access: Chrome and Edge on a computer). A file is written back to where
 * it came from: a linked summaries folder, the notebook's folder, or a file chosen by itself. A copy of a course file goes
 * into the notebook's folder, under its course. Before every writing the file is looked at once more: when it is not the
 * version this copy was made from, nothing is written and the student chooses. Files are never deleted.
 */
import { db, getKV, setKV } from "../db/db";
import { getDisk, type DiskDir, type DiskFile } from "../notes/disk";
import { folderLinks, matchCourse, placeOf, type CourseLike } from "../notes/folderLink";
import { MAX_MY_FILE, type MyFile } from "../notes/myFiles";
import { cleanFolder, fileNameOf, GENERAL } from "../notes/tree";

type Named = CourseLike & { name: string };
export interface Known { path?: string; /** Chosen by itself: its handle is in kv. */ own?: true; size: number; mod: number; /** This copy is newer: the file still has to be written. */ wait?: true }
export type Put = { k: "none" | "ask" | "away" } | { k: "clash"; file: File } | { k: "ok"; size: number; mod: number; disk: Known };
const ownKey = (id: string) => `cloud.pdfhandle.${id}`;
const missing = (e: unknown) => (e as DOMException).name === "NotFoundError";

interface Place { root: DiskDir | DiskFile; /** Inside the root; none when the root is the file. */ path?: string }
/** The file this record belongs to. null: it lives only here. */
async function placeFor(rec: MyFile): Promise<Place | null> {
  if (rec.source === "folder" && rec.path) { const l = (await folderLinks()).find((x) => x.id === (rec.link ?? "main")); return l ? { root: l.handle as unknown as DiskDir, path: rec.path } : null; }
  if (rec.disk?.own) { const h = await getKV<DiskFile | null>(ownKey(rec.id), null); return h ? { root: h } : null; }
  if (rec.disk?.path) { const d = await getDisk(); return d ? { root: d.handle, path: rec.disk.path } : null; }
  return null;
}
export async function allowed(h: DiskDir | DiskFile, ask: boolean): Promise<boolean> {
  const x = h as DiskDir; let p = (await x.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  if (p !== "granted" && ask) p = (await x.requestPermission?.({ mode: "readwrite" })) ?? "granted";
  return p === "granted";
}
/** Reading needs less than writing: a linked folder is allowed for reading only until the first save. */
async function readable(h: DiskDir | DiskFile) { const q = (h as unknown as { queryPermission?: (o: { mode: "read" }) => Promise<string> }).queryPermission; return !q || (await q.call(h, { mode: "read" })) === "granted"; }
const cut = (path: string) => { const p = path.split("/"), name = p.pop()!; return { dirs: p, name }; };
async function dirAt(root: DiskDir, dirs: string[], create = false) { let d = root; for (const x of dirs) d = await d.getDirectoryHandle(x, { create }); return d; }
async function handleAt(p: Place, create = false): Promise<DiskFile> { if (!p.path) return p.root as DiskFile; const { dirs, name } = cut(p.path); return (await dirAt(p.root as DiskDir, dirs, create)).getFileHandle(name, { create }); }
async function writeTo(h: DiskFile, bytes: Blob): Promise<File> { const w = await h.createWritable(); try { await w.write(bytes); await w.close(); } catch (e) { await w.abort?.().catch(() => {}); throw e; } return h.getFile(); }
/** A name nobody has in that folder; Windows and Mac do not tell "A.pdf" from "a.pdf". */
async function freeName(dir: DiskDir, bare: string) {
  const has = new Set<string>(); for await (const e of dir.values()) has.add(e.name.normalize("NFC").toLowerCase());
  let n = `${bare}.pdf`, i = 2; while (has.has(n.toLowerCase())) n = `${bare} (${i++}).pdf`; return n;
}
const knownOf = (rec: MyFile): { size: number; mod: number } => rec.disk ?? { size: rec.size, mod: rec.lastModified ?? 0 };
const differs = (f: File, k: { size: number; mod: number }) => f.size !== k.size || f.lastModified !== k.mod;

/** The file on the computer, when it is not the version this copy knows. null: the same, or it can't be read now. */
export async function changedOutside(rec: MyFile): Promise<File | null> {
  const p = await placeFor(rec); if (!p || !(await readable(p.root))) return null;
  try { const f = await (await handleAt(p)).getFile(); return differs(f, knownOf(rec)) ? f : null; } catch { return null; }
}
/** The version on the computer takes the place of this copy. */
export async function takeDisk(rec: MyFile, file: File): Promise<MyFile> {
  const { toMyFile } = await import("../notes/importFiles"), at = { size: file.size, mod: file.lastModified };
  const made = await toMyFile(file, rec.courseId), next: MyFile = { ...rec, blob: new Blob([await file.arrayBuffer()], { type: "application/pdf" }), text: made.text, size: file.size, lastModified: file.lastModified, disk: { ...(rec.disk?.path ? { path: rec.disk.path } : {}), ...(rec.disk?.own ? { own: true as const } : {}), ...at } };
  await db.myFiles.put(next); return next;
}

async function courses(): Promise<Named[]> { const { courseName } = await import("../courses/prefs"); return (await db.courses.toArray()).map((c) => ({ ...c, alias: courseName(c), name: courseName(c) })); }
/** The course's folder that is there already, under whatever name the student gave it, or a new one. */
async function courseDirs(root: DiskDir, courseId: string, all: Named[]): Promise<string[]> {
  if (courseId === GENERAL) return [];
  const look = async (d: DiskDir, at: string[], depth: number): Promise<string[] | null> => {
    const next: [DiskDir, string[]][] = [];
    for await (const e of d.values()) if (e.kind === "directory" && !e.name.startsWith(".")) { if (matchCourse(e.name, all) === courseId) return [...at, e.name]; next.push([e, [...at, e.name]]); }
    if (depth < 3) for (const [e, p] of next) { const r = await look(e, p, depth + 1); if (r) return r; }
    return null;
  };
  return (await look(root, [], 0)) ?? [fileNameOf(all.find((c) => c.id === courseId)?.name ?? courseId)];
}

/**
 * Writes a changed PDF to its file. `ask`: from a click, so the browser may show its question. `force`: over a version
 * that was changed outside, because the student chose so.
 */
export async function putOnDisk(rec: MyFile, bytes: Blob, o: { ask?: boolean; force?: boolean } = {}): Promise<Put> {
  let p = await placeFor(rec), fresh = false;
  if (!p) {
    if (rec.source === "folder") return { k: "none" };
    const d = await getDisk(); if (!d) return { k: "none" };
    if (!(await allowed(d.handle, !!o.ask))) return { k: "ask" };
    try { const dirs = await courseDirs(d.handle, rec.courseId, await courses()), dir = await dirAt(d.handle, dirs, true); p = { root: d.handle, path: [...dirs, await freeName(dir, fileNameOf(rec.name.replace(/\.pdf$/i, "")))].join("/") }; fresh = true; }
    catch (e) { console.warn("pdf folder", (e as Error).name); return { k: "away" }; }
  }
  try {
    if (!(await allowed(p.root, !!o.ask))) return { k: "ask" };
    if (!fresh && !o.force) {
      const now = await handleAt(p).then((h) => h.getFile()).catch((e) => { if (missing(e)) return null; throw e; }); // moved or deleted there: written again, nothing is lost
      if (now && differs(now, knownOf(rec))) return { k: "clash", file: now };
    }
    const f = await writeTo(await handleAt(p, true), bytes), at = { size: f.size, mod: f.lastModified };
    return { k: "ok", ...at, disk: { ...(p.path ? { path: p.path } : { own: true as const }), ...at } };
  } catch (e) { console.warn("pdf file", (e as Error).name); return { k: "away" }; } // open in a program that locks it, or a disk that is not connected
}
/** My version as a file next to the other one. The fields of its record, or nothing when there is no folder. */
export async function putBeside(rec: MyFile, bytes: Blob): Promise<Partial<MyFile>> {
  const p = await placeFor(rec); if (!p?.path || !(await allowed(p.root, false))) return {};
  const { dirs, name } = cut(p.path), dir = await dirAt(p.root as DiskDir, dirs), n = await freeName(dir, name.replace(/\.pdf$/i, "")), f = await writeTo(await dir.getFileHandle(n, { create: true }), bytes), path = [...dirs, n].join("/"), at = { size: f.size, mod: f.lastModified };
  return { name: n, size: f.size, lastModified: f.lastModified, disk: { path, ...at }, ...(rec.source === "folder" ? { source: "folder" as const, link: rec.link, path, base: rec.base, dir: rec.dir } : {}) };
}

/** Written on while the folder was closed, or before it was connected: now they go in. Returns how many. */
export async function writeWaiting(ask = false): Promise<number> {
  const d = await getDisk(); let n = 0;
  if (d && !(await allowed(d.handle, ask))) return 0;
  for (const rec of await db.myFiles.filter((f) => f.kind === "pdf" && (!!f.disk?.wait || (!!f.edited && f.source === "import" && !f.disk))).toArray()) {
    const r = await putOnDisk(rec, rec.blob);
    if (r.k === "ok") n += await db.myFiles.where("id").equals(rec.id).modify((f) => { if (f.size === rec.size && f.lastModified === rec.lastModified) { f.disk = r.disk; f.size = r.size; f.lastModified = r.mod; } });
  }
  return n;
}

/* ---------- the folder's own PDFs ---------- */
export interface DiskPdf { path: string; name: string; courseId: string; size: number; mod: number }
/** PDFs in the notebook's folder that have no copy here yet. null: no folder, or the browser wants to ask first. */
export async function listDisk(courseId: string): Promise<DiskPdf[] | null> {
  const d = await getDisk(); if (!d || !(await allowed(d.handle, false))) return null;
  const out: DiskPdf[] = [], all = await courses(), mine = await db.myFiles.filter((f) => f.kind === "pdf").toArray();
  const has = new Set(mine.flatMap((f) => (f.disk?.path ? [f.disk.path] : []))), same = new Set(mine.map((f) => `${f.name}:${f.size}:${f.lastModified}`));
  const walk = async (dir: DiskDir, at: string, depth: number) => {
    for await (const e of dir.values()) {
      if (e.name.startsWith(".") || out.length >= 300) continue; const path = at ? `${at}/${e.name}` : e.name;
      if (e.kind === "directory") { if (depth < 6) await walk(e, path, depth + 1); continue; }
      if (!/\.pdf$/i.test(e.name) || has.has(path) || (placeOf(path, {}, all)?.courseId ?? GENERAL) !== courseId) continue;
      const f = await e.getFile(); if (f.size <= MAX_MY_FILE && !same.has(`${f.name}:${f.size}:${f.lastModified}`)) out.push({ path, name: e.name, courseId, size: f.size, mod: f.lastModified });
    }
  };
  await walk(d.handle, "", 0); return out.sort((a, b) => b.mod - a.mod);
}
/** Opens one of them: a copy is made here, tied to the file. */
export async function openFromDisk(x: DiskPdf): Promise<string> {
  const d = await getDisk(); if (!d) throw new Error("GONE");
  const f = await (await handleAt({ root: d.handle, path: x.path })).getFile(), { addPdf } = await import("./newBook"), dir = placeOf(x.path, {}, await courses())?.dir;
  return (await addPdf(x.courseId, f, { ...(dir ? { dir: cleanFolder(dir) } : {}), disk: { path: x.path, size: f.size, mod: f.lastModified } })).id;
}

/* ---------- one file by itself ---------- */
type Pick = { showOpenFilePicker?: (o: object) => Promise<(DiskFile & { isSameEntry?(o: DiskFile): Promise<boolean> })[]> };
export const canPickFile = () => typeof window !== "undefined" && typeof (window as unknown as Pick).showOpenFilePicker === "function";
/** Opens the file window; the file chosen is saved in place from now on. Throws AbortError when it was closed. */
export async function pickPdf(courseId: string): Promise<string> {
  const [h] = await (window as unknown as Required<Pick>).showOpenFilePicker({ id: "havruta-pdf", types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }] });
  for (const f of await db.myFiles.filter((x) => !!x.disk?.own).toArray()) { const old = await getKV<DiskFile | null>(ownKey(f.id), null); if (old && (await h.isSameEntry?.(old).catch(() => false))) return f.id; }
  const file = await h.getFile(), id = crypto.randomUUID(), { addPdf } = await import("./newBook");
  await setKV(ownKey(id), h); await addPdf(courseId, file, { id, disk: { own: true, size: file.size, mod: file.lastModified } });
  return id;
}
