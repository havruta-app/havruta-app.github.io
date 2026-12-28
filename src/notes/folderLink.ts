/**
 * Linked summaries folders (File System Access, Chrome/Edge desktop, read only). Several can be linked: one that holds
 * all the courses (each subfolder is matched by name), or one that belongs to a single course.
 * Students point it at the folder their notes app exports to — Samsung Notes / Notability /
 * GoodNotes auto-backup, or a folder inside OneDrive, iCloud Drive, Dropbox or Google Drive on the
 * computer. Each subfolder is matched to a course by its name; files inside mirror into "My notes".
 * The handle and mapping are device-local (kv "cloud.*" never goes into backups).
 */
import { db, getKV, setKV } from "../db/db";
import { supported, type MyFile } from "./myFiles";

export const HANDLE_KEY = "cloud.notesfolder.handle";
/** The list of links. HANDLE_KEY holds the only folder older versions knew; it becomes the first link. */
export const LINKS_KEY = "cloud.notesfolder.links";
export const MAP_KEY = "cloud.notesfolder.map";
export const LAST_KEY = "cloud.notesfolder.last";

type Perm = "granted" | "denied" | "prompt";
interface FsEntry { kind: "file" | "directory"; name: string }
export interface FolderLink {
  id: string; name: string; handle: FsDir;
  /** Everything in it belongs to this course; without it, subfolders are matched to courses. */
  courseId?: string;
  /** false: its files stay on this computer. Otherwise they go to the other devices when files do (cloud/files.ts). */
  phone?: boolean;
}
interface FsDir extends FsEntry {
  isSameEntry?(o: FsDir): Promise<boolean>;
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

/** The folder linked before there were several of them. Its files carry no link id. */
const FIRST = "main";
const usable = (h: unknown): h is FsDir => typeof (h as FsDir | null)?.queryPermission === "function";
export async function folderLinks(): Promise<FolderLink[]> {
  const list = await getKV<FolderLink[] | null>(LINKS_KEY, null);
  if (list) return list.filter((l) => usable(l.handle));
  const old = await getKV<FsDir | null>(HANDLE_KEY, null);
  return usable(old) ? [{ id: FIRST, name: old.name, handle: old }] : [];
}
async function saveLinks(list: FolderLink[]) { await setKV(LINKS_KEY, list); await setKV(HANDLE_KEY, null); }

/** Opens the folder window. A folder that is already linked only changes its course. */
export async function linkFolder(courseId?: string): Promise<FolderLink> {
  const pick = (window as unknown as PickerWindow).showDirectoryPicker;
  if (!pick) throw new Error("FOLDER_UNSUPPORTED");
  const handle = await pick({ id: "havruta-notes", mode: "read" }), list = await folderLinks();
  for (const l of list) if (await l.handle.isSameEntry?.(handle).catch(() => false)) { await updateLink(l.id, { courseId }); return { ...l, courseId }; }
  const link: FolderLink = { id: list.length ? crypto.randomUUID() : FIRST, name: handle.name, handle, ...(courseId ? { courseId } : {}) };
  await saveLinks([...list, link]);
  return link;
}
export async function updateLink(id: string, patch: Partial<Pick<FolderLink, "courseId" | "phone">>) {
  await saveLinks((await folderLinks()).map((l) => (l.id === id ? { ...l, ...patch } : l)));
}
const fromLink = (id: string) => (f: MyFile) => f.source === "folder" && (f.link ?? FIRST) === id;
/** Files kept after unlinking become ordinary imported files, so a new link never takes them for its own. */
export async function unlinkFolder(id: string, removeFiles: boolean) {
  await saveLinks((await folderLinks()).filter((l) => l.id !== id));
  if (removeFiles) await db.myFiles.filter(fromLink(id)).delete();
  else await db.myFiles.filter(fromLink(id)).modify((f) => { f.source = "import"; delete f.link; delete f.path; });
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

/** Subfolder names directly in a linked folder, for the mapping table. */
export async function listSubfolders(link: FolderLink, interactive = false): Promise<string[]> {
  const h = await permitted(link.handle, interactive);
  const names: string[] = [];
  for await (const e of h.values()) if (e.kind === "directory" && !e.name.startsWith(".")) names.push(e.name);
  return names.sort((a, b) => a.localeCompare(b));
}

async function permitted(h: FsDir, interactive: boolean): Promise<FsDir> {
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

export interface ScanResult { added: number; updated: number; removed: number; unmatched: string[]; /** Folders the browser wants to ask about again, by link id. */ locked: string[]; /** Folders that could not be read: moved, renamed or on a disk that is not connected. */ failed: string[] }

/** What the last reading found; `loose`: folders with no course, by link. */
export interface Last extends ScanResult { at: number; loose?: Record<string, string[]> }

/**
 * Mirrors the linked folders into "My notes": new and changed files are read, files gone from their folder
 * are removed (only those that came from it). A folder that can't be read now keeps the files it brought.
 * `only`: one link. `root`: a folder given by a test.
 */
export async function scanFolder(courses: CourseLike[], interactive = false, root?: unknown, only?: string): Promise<ScanResult> {
  const links = root ? [{ id: FIRST, name: "", handle: root as FsDir } as FolderLink] : (await folderLinks()).filter((l) => !only || l.id === only);
  if (!links.length) throw new Error("NOT_LINKED");
  const manual = await getKV<Record<string, string>>(MAP_KEY, {});
  const r: ScanResult = { added: 0, updated: 0, removed: 0, unmatched: [], locked: [], failed: [] };
  // The browser asks about one folder for each click, so ask first and read after.
  const open: FolderLink[] = [];
  for (const l of links) {
    try { await permitted(l.handle, interactive); open.push(l); } catch { r.locked.push(l.id); }
  }
  const per: Record<string, string[]> = {};
  for (const l of open) {
    const one: ScanResult = { ...r, unmatched: [] };
    try { await scanOne(l, courses, manual, one); per[l.id] = one.unmatched; } catch { r.failed.push(l.id); }
    r.added = one.added; r.updated = one.updated; r.removed = one.removed;
    r.unmatched.push(...one.unmatched.filter((x) => !r.unmatched.includes(x)));
  }
  const ids = new Set((await folderLinks()).map((l) => l.id));
  const was = await getKV<Last | null>(LAST_KEY, null), rest = <T,>(m: Record<string, T> | undefined) => (only ? Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k !== only && ids.has(k))) : {}) as Record<string, T>;
  const loose = { ...rest(was?.loose), ...per };
  await setKV(LAST_KEY, { at: Date.now(), added: r.added, updated: r.updated, removed: r.removed, loose, unmatched: [...new Set(Object.values(loose).flat())],
    locked: [...(only ? (was?.locked ?? []).filter((x) => x !== only) : []), ...r.locked], failed: [...(only ? (was?.failed ?? []).filter((x) => x !== only) : []), ...r.failed] } satisfies Last);
  return r;
}

async function scanOne(l: FolderLink, courses: CourseLike[], manual: Record<string, string>, r: ScanResult) {
  const found: Found[] = [];
  await walk(l.handle, "", "", found, 0);
  const existing = await db.myFiles.filter(fromLink(l.id)).toArray();
  const byPath = new Map(existing.map((f) => [f.path, f]));
  const { toMyFile } = await import("./importFiles");
  const seen = new Set<string>(), link = l.id === FIRST ? undefined : l.id;
  for (const f of found) {
    const place = l.courseId ? { courseId: l.courseId, base: "", dir: f.path.split("/").slice(0, -1).join("/") } : placeOf(f.path, manual, courses);
    if (!place) { if (f.folder && !r.unmatched.includes(f.folder)) r.unmatched.push(f.folder); continue; }
    const { courseId, base, dir } = place;
    seen.add(f.path);
    const old = byPath.get(f.path);
    if (old?.disk?.wait) continue; // written on here and not in the file yet: the studio settles it
    if (old && old.courseId === courseId && old.size === f.file.size && old.lastModified === f.file.lastModified && old.dir === dir && old.base === base) continue;
    try {
      const rec: MyFile = await toMyFile(f.file, courseId, { id: old?.id, source: "folder", link, path: f.path, base, dir, addedAt: old?.addedAt ?? Date.now() });
      await db.myFiles.put(rec);
      if (old) r.updated++; else r.added++;
    } catch { /* too big or unreadable: skipped, the rest go on */ }
  }
  const gone = existing.filter((f) => !seen.has(f.path ?? "")).map((f) => f.id);
  if (gone.length) { await db.myFiles.bulkDelete(gone); r.removed += gone.length; }
}
