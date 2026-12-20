/**
 * A linked summaries folder (File System Access, Chrome/Edge desktop, read only).
 * Students point it at the folder their notes app exports to — Samsung Notes / Notability /
 * GoodNotes auto-backup, or a folder inside OneDrive, iCloud Drive, Dropbox or Google Drive on the
 * computer. Each subfolder is matched to a course by its name; files inside mirror into "My notes".
 * The handle and mapping are device-local (kv "cloud.*" never goes into backups).
 */
import { db, getKV, setKV } from "../db/db";
import { supported, type MyFile } from "./myFiles";

export const HANDLE_KEY = "cloud.notesfolder.handle";
export const MAP_KEY = "cloud.notesfolder.map";
export const LAST_KEY = "cloud.notesfolder.last";

type Perm = "granted" | "denied" | "prompt";
interface FsEntry { kind: "file" | "directory"; name: string }
interface FsDir extends FsEntry {
  kind: "directory";
  values(): AsyncIterable<FsDir | FsFile>;
  queryPermission(o: { mode: "read" }): Promise<Perm>;
  requestPermission(o: { mode: "read" }): Promise<Perm>;
}
interface FsFile extends FsEntry { kind: "file"; getFile(): Promise<File> }
type PickerWindow = { showDirectoryPicker?: (o?: { id?: string; mode?: "read" }) => Promise<FsDir> };

export const folderLinkSupported = () => typeof window !== "undefined" && typeof (window as unknown as PickerWindow).showDirectoryPicker === "function";

/* ---------- matching folder names to courses (pure, tested) ---------- */

export interface CourseLike { id: string; fullname: string; shortname?: string; courseCode?: string; alias?: string }

const fold = (s: string) => s.normalize("NFKD").replace(/[\u0591-\u05C7\u0300-\u036f]/g, "").toLowerCase().replace(/[_\-–—.()[\]{}]+/g, " ").replace(/\s+/g, " ").trim();
const words = (s: string) => fold(s).split(" ").filter((w) => w.length > 1);
const digits = (s: string) => s.match(/\d{5,9}/g) ?? [];

/** Best course for a folder name, or null when nothing is a clear match. */
export function matchCourse(folder: string, courses: CourseLike[]): string | null {
  const f = fold(folder);
  if (!f) return null;
  let best: { id: string; score: number } | null = null;
  for (const c of courses) {
    const names = [c.alias, c.fullname, c.shortname].filter(Boolean) as string[];
    let score = 0;
    if (names.some((n) => fold(n) === f)) score = 100;
    const codes = [c.courseCode ?? "", ...names.flatMap(digits)].filter(Boolean).map((d) => d.replace(/^0+/, ""));
    if (digits(folder).some((d) => codes.includes(d.replace(/^0+/, "")))) score = Math.max(score, 90);
    if (!score) {
      const fw = new Set(words(folder));
      for (const n of names) {
        const nw = words(n);
        if (!nw.length || !fw.size) continue;
        const common = nw.filter((w) => fw.has(w)).length;
        const s = (common / Math.max(fw.size, 1)) * 60 + (common / nw.length) * 20;
        if (common && s > score) score = s;
      }
    }
    if (score > (best?.score ?? 0)) best = { id: c.id, score };
  }
  return best && best.score >= 45 ? best.id : null;
}

/* ---------- linking and scanning (browser) ---------- */

export async function linkedFolderName(): Promise<string | null> {
  const h = await getKV<FsDir | null>(HANDLE_KEY, null);
  return h && typeof h.queryPermission === "function" ? h.name : null;
}

export async function linkFolder(): Promise<string> {
  const pick = (window as unknown as PickerWindow).showDirectoryPicker;
  if (!pick) throw new Error("FOLDER_UNSUPPORTED");
  const h = await pick({ id: "havruta-notes", mode: "read" });
  await setKV(HANDLE_KEY, h);
  return h.name;
}

export async function unlinkFolder(removeFiles: boolean) {
  await setKV(HANDLE_KEY, null);
  await setKV(LAST_KEY, null);
  if (removeFiles) await db.myFiles.filter((f) => f.source === "folder").delete();
}

export interface Found { path: string; folder: string; file: File }

async function walk(dir: FsDir, prefix: string, top: string, out: Found[], depth: number) {
  for await (const e of dir.values()) {
    if (e.name.startsWith(".")) continue;
    const path = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.kind === "directory") { if (depth < 6 && out.length < 3000) await walk(e as FsDir, path, top || e.name, out, depth + 1); }
    else if (supported(e.name)) out.push({ path, folder: top, file: await (e as FsFile).getFile() });
  }
}

/** Subfolder names directly in the linked folder, for the mapping table. */
export async function listSubfolders(interactive = false): Promise<string[]> {
  const h = await permitted(interactive);
  const names: string[] = [];
  for await (const e of h.values()) if (e.kind === "directory" && !e.name.startsWith(".")) names.push(e.name);
  return names.sort((a, b) => a.localeCompare(b));
}

async function permitted(interactive: boolean, given?: unknown): Promise<FsDir> {
  const h = (given as FsDir | undefined) ?? await getKV<FsDir | null>(HANDLE_KEY, null);
  if (!h || typeof h.queryPermission !== "function") throw new Error("NOT_LINKED");
  let p = await h.queryPermission({ mode: "read" });
  if (p === "prompt" && interactive) p = await h.requestPermission({ mode: "read" });
  if (p !== "granted") throw new Error("FOLDER_PERMISSION");
  return h;
}

/**
 * Which course a file belongs to: the first folder on its path that is a course (the mapping table first,
 * then by name), so "2026/Semester A/Data structures/Lectures/1.pdf" works as well as "Data structures/1.pdf".
 * Folders below the course folder are kept as the file's subfolder.
 */
export function placeOf(path: string, manual: Record<string, string>, courses: CourseLike[]): { courseId: string; base: string; dir: string } | null {
  const dirs = path.split("/").slice(0, -1);
  for (let i = 0; i < dirs.length; i++) {
    const m = manual[dirs[i]];
    if (m === "-") return null;
    const id = m || matchCourse(dirs[i], courses);
    if (id) return { courseId: id, base: dirs.slice(0, i + 1).join("/"), dir: dirs.slice(i + 1).join("/") };
  }
  return null;
}

export interface ScanResult { added: number; updated: number; removed: number; unmatched: string[] }

/**
 * Mirrors the folder into "My notes": new and changed files are read, files gone from the folder
 * are removed (only those that came from the folder). Folders with no course are reported.
 */
export async function scanFolder(courses: CourseLike[], interactive = false, root?: unknown): Promise<ScanResult> {
  const h = await permitted(interactive, root);
  const found: Found[] = [];
  await walk(h, "", "", found, 0);
  const manual = await getKV<Record<string, string>>(MAP_KEY, {});
  const existing = await db.myFiles.filter((f) => f.source === "folder").toArray();
  const byPath = new Map(existing.map((f) => [f.path, f]));
  const { toMyFile } = await import("./importFiles");
  const r: ScanResult = { added: 0, updated: 0, removed: 0, unmatched: [] };
  const seen = new Set<string>();
  for (const f of found) {
    const place = placeOf(f.path, manual, courses);
    if (!place) { if (f.folder && !r.unmatched.includes(f.folder)) r.unmatched.push(f.folder); continue; }
    const { courseId, base, dir } = place;
    seen.add(f.path);
    const old = byPath.get(f.path);
    if (old && old.courseId === courseId && old.size === f.file.size && old.lastModified === f.file.lastModified && old.dir === dir && old.base === base) continue;
    try {
      const rec: MyFile = await toMyFile(f.file, courseId, { id: old?.id, source: "folder", path: f.path, base, dir, addedAt: old?.addedAt ?? Date.now() });
      await db.myFiles.put(rec);
      if (old) r.updated++; else r.added++;
    } catch { /* too big or unreadable: skipped, the rest go on */ }
  }
  const gone = existing.filter((f) => !seen.has(f.path ?? "")).map((f) => f.id);
  if (gone.length) { await db.myFiles.bulkDelete(gone); r.removed = gone.length; }
  await setKV(LAST_KEY, { at: Date.now(), ...r });
  return r;
}
