/**
 * Files the student imported ("My notes"), copied through their own cloud to their other devices. Off until they turn it on.
 * Each file is one cloud file; a small list next to them says which exist and which were deleted. Files that mirror a
 * linked folder go only when the student asked for that folder on their phone (FolderLink.phone). They travel one way:
 * the folder decides, and a copy deleted on the phone never touches the folder.
 */
import { db, getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";
import type { MyFile } from "../notes/myFiles";
import { CloudConflict, type CloudProvider } from "./types";

export const FILES_ON = "settings.syncFiles";
export const FILES_INDEX = "havruta-files.json";
export const MAX_FILE = 25 * 1024 * 1024;
export const MAX_ALL = 500 * 1024 * 1024;
export interface FileEntry { courseId?: string; name?: string; mime?: string; size?: number; addedAt?: number; at: number; deleted?: true; /** From a linked folder: when it last changed there, and its subfolder. */ mod?: number; dir?: string }
export type FileIndex = Record<string, FileEntry>;
export interface FilesResult { up: number; down: number; gone: number; /** Too big, or no room left in the quota we keep to. */ skipped: number }

const blobName = (id: string) => `file-${id}`;
const SAFE_ID = /^[\w-]{8,64}$/;
/** Files this device had after the last sync with this cloud: one that is missing now was deleted here. */
const haveKey = (p: CloudProvider) => `cloud.files.${p.id}`;
/** Which version of each file both sides had then, for files that were written on (the PDF studio). */
const modsKey = (p: CloudProvider) => `cloud.filemods.${p.id}`;

/** Later entry wins for each file. */
export function mergeIndex(a: FileIndex, b: FileIndex): FileIndex {
  const out = { ...a };
  for (const [id, e] of Object.entries(b)) if (SAFE_ID.test(id) && e && typeof e.at === "number" && e.at > (out[id]?.at ?? -1)) out[id] = e;
  return out;
}

export async function syncFiles(p: CloudProvider, now = Date.now()): Promise<FilesResult> {
  const r: FilesResult = { up: 0, down: 0, gone: 0, skipped: 0 };
  if (isDemo() || !p.putFile || !p.getFile || !p.removeFile || !(await getKV<boolean>(FILES_ON, false))) return r;
  const phone = await phoneFolders();
  // The notebooks go to the cloud as folders and files of their own (notes/cloudBooks.ts): what is there is not sent twice, and is not "missing" here.
  const books = !!p.books && (await getKV<boolean>("settings.syncBooks", false)) ? new Set((await db.myFiles.filter((f) => f.source === "import").primaryKeys()) as string[]) : new Set<string>();
  const remote = await p.read<FileIndex>(FILES_INDEX);
  const index = mergeIndex({}, remote?.data ?? {}), mine: FileIndex = {};
  const local = new Map((await db.myFiles.toArray()).filter((f) => (f.source === "import" && !books.has(f.id)) || phone.has(f.link ?? "main")).map((f) => [f.id, f] as const));
  const had = await getKV<string[]>(haveKey(p), []), mods = await getKV<Record<string, number>>(modsKey(p), {}), theirs = new Set<string>();

  for (const id of had) if (!local.has(id) && !books.has(id) && index[id] && !index[id].deleted) {
    // A folder's copy deleted here (the phone) stays deleted until the file changes in the folder. When the folder itself was switched off, it may come back.
    const off = (await db.myFiles.get(id))?.source === "folder";
    mine[id] = { at: now, deleted: true, ...(off || !index[id].mod ? {} : { mod: index[id].mod }) };
  }
  let total = Object.entries(index).reduce((n, [id, e]) => n + (e.deleted || mine[id] ? 0 : e.size ?? 0), 0);
  for (const f of local.values()) {
    const e = index[f.id];
    const folder = f.source === "folder", newer = !!e && (folder || (!!f.edited && f.lastModified !== mods[f.id])) && (f.lastModified ?? 0) > (e.mod ?? 0);
    if (e?.deleted && !folder) { await db.myFiles.delete(f.id); local.delete(f.id); r.gone++; continue; }
    const both = !!e?.mod && !folder && !!f.edited && f.lastModified !== mods[f.id] && e.mod !== mods[f.id] && e.mod !== f.lastModified;
    if (e && !newer && !both) continue;
    if (both) { // written on here and on another device: this one stays as a copy, and goes up next time
      const { freeTitle } = await import("../notes/tree"), bare = (n: string) => n.replace(/\.pdf$/i, "");
      await db.myFiles.put({ ...f, id: crypto.randomUUID(), name: `${freeTitle(bare(f.name), [...local.values()].filter((x) => x.courseId === f.courseId).map((x) => bare(x.name)))}.pdf`, disk: undefined });
      theirs.add(f.id); continue;
    }
    if (folder && !e && Object.values(index).some((x) => !x.deleted && x.name === f.name && x.courseId === f.courseId && x.size === f.size && (x.dir ?? "") === (f.dir ?? ""))) continue; // another computer with the same folder sent it
    if (f.size > MAX_FILE || total + f.size - (e?.size ?? 0) > MAX_ALL) { r.skipped++; continue; }
    await p.putFile(blobName(f.id), f.blob);
    mine[f.id] = { courseId: f.courseId, name: f.name, mime: f.mime, size: f.size, addedAt: f.addedAt, at: now, ...(folder ? { mod: f.lastModified, dir: f.dir } : f.edited ? { mod: f.lastModified } : {}) };
    total += f.size - (e?.deleted ? 0 : e?.size ?? 0); r.up++;
  }
  // The list is written only after the files are up, so another device never finds a name without its file.
  if (Object.keys(mine).length) await writeIndex(p, mine, remote?.etag, index);
  for (const [id, e] of Object.entries(mine)) if (e.deleted) await p.removeFile(blobName(id)).catch(() => { /* an orphan in the cloud, harmless */ });

  for (const [id, e] of Object.entries(index)) {
    const here = local.get(id), changed = theirs.has(id) || (here?.source === "import" && (e.mod ?? 0) > (here.lastModified ?? 0) && !!e.mod);
    if (e.deleted || mine[id] || books.has(id) || (here && !changed) || typeof e.courseId !== "string" || typeof e.name !== "string" || (e.size ?? 0) > MAX_FILE) continue;
    if (e.mod && !here && (await db.myFiles.where("courseId").equals(e.courseId).filter((f) => f.source === "folder" && f.name === e.name && f.size === e.size).count())) continue; // this computer has the folder itself
    const blob = await p.getFile(blobName(id));
    if (!blob) continue;
    const { toMyFile } = await import("../notes/importFiles");
    const rec: MyFile = await toMyFile(new File([blob], e.name.slice(0, 200), { type: e.mime, ...(e.mod ? { lastModified: e.mod } : {}) }), e.courseId, { id, addedAt: e.addedAt, dir: typeof e.dir === "string" ? e.dir.slice(0, 300) : undefined });
    if (here?.disk) rec.disk = { ...here.disk, wait: true };
    await db.myFiles.put(rec); local.set(id, rec); r.down++;
  }
  await setKV(modsKey(p), Object.fromEntries([...local].flatMap(([id, f]) => { const m = mine[id]?.mod ?? index[id]?.mod; return m && m === f.lastModified ? [[id, m]] : mods[id] ? [[id, mods[id]]] : []; })));
  await setKV(haveKey(p), [...new Set([...local.keys(), ...had.filter((id) => books.has(id))])].filter((id) => (index[id] && !index[id].deleted) || (mine[id] && !mine[id].deleted)));
  return r;
}

/** The linked folders whose files go to the phone. Their newest files are read first, when the browser allows it without asking. */
export async function phoneFolders(): Promise<Set<string>> {
  const { folderLinks, scanFolder } = await import("../notes/folderLink");
  const on = (await folderLinks()).filter((l) => l.phone).map((l) => l.id);
  if (on.length) {
    const { courseName } = await import("../courses/prefs"), courses = (await db.courses.toArray()).map((c) => ({ ...c, alias: courseName(c) }));
    for (const id of on) await scanFolder(courses, false, undefined, id).catch(() => { /* the files read last time go */ });
  }
  return new Set(on);
}

async function writeIndex(p: CloudProvider, mine: FileIndex, etag: string | undefined, index: FileIndex) {
  for (let i = 0; ; i++) {
    try { return await p.write(FILES_INDEX, mergeIndex(index, mine), etag); } catch (e) {
      if (!(e instanceof CloudConflict) || i >= 2) throw e;
      const again = await p.read<FileIndex>(FILES_INDEX); // another device wrote it a moment ago
      index = mergeIndex(index, again?.data ?? {}); etag = again?.etag;
    }
  }
}
