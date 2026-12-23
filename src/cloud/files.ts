/**
 * Files the student imported ("My notes"), copied through their own cloud to their other devices. Off until they turn it on.
 * Each file is one cloud file; a small list next to them says which exist and which were deleted. Files that mirror a
 * linked folder are left out: that folder is already their copy.
 */
import { db, getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";
import type { MyFile } from "../notes/myFiles";
import { CloudConflict, type CloudProvider } from "./types";

export const FILES_ON = "settings.syncFiles";
export const FILES_INDEX = "havruta-files.json";
export const MAX_FILE = 25 * 1024 * 1024;
export const MAX_ALL = 500 * 1024 * 1024;
export interface FileEntry { courseId?: string; name?: string; mime?: string; size?: number; addedAt?: number; at: number; deleted?: true }
export type FileIndex = Record<string, FileEntry>;
export interface FilesResult { up: number; down: number; gone: number; /** Too big, or no room left in the quota we keep to. */ skipped: number }

const blobName = (id: string) => `file-${id}`;
const SAFE_ID = /^[\w-]{8,64}$/;
/** Files this device had after the last sync with this cloud: one that is missing now was deleted here. */
const haveKey = (p: CloudProvider) => `cloud.files.${p.id}`;

/** Later entry wins for each file. */
export function mergeIndex(a: FileIndex, b: FileIndex): FileIndex {
  const out = { ...a };
  for (const [id, e] of Object.entries(b)) if (SAFE_ID.test(id) && e && typeof e.at === "number" && e.at > (out[id]?.at ?? -1)) out[id] = e;
  return out;
}

export async function syncFiles(p: CloudProvider, now = Date.now()): Promise<FilesResult> {
  const r: FilesResult = { up: 0, down: 0, gone: 0, skipped: 0 };
  if (isDemo() || !p.putFile || !p.getFile || !p.removeFile || !(await getKV<boolean>(FILES_ON, false))) return r;
  const remote = await p.read<FileIndex>(FILES_INDEX);
  const index = mergeIndex({}, remote?.data ?? {}), mine: FileIndex = {};
  const local = new Map((await db.myFiles.toArray()).filter((f) => f.source === "import").map((f) => [f.id, f] as const));
  const had = await getKV<string[]>(haveKey(p), []);

  for (const id of had) if (!local.has(id) && index[id] && !index[id].deleted) mine[id] = { at: now, deleted: true };
  let total = Object.entries(index).reduce((n, [id, e]) => n + (e.deleted || mine[id] ? 0 : e.size ?? 0), 0);
  for (const f of local.values()) {
    const e = index[f.id];
    if (e?.deleted) { await db.myFiles.delete(f.id); local.delete(f.id); r.gone++; continue; }
    if (e) continue;
    if (f.size > MAX_FILE || total + f.size > MAX_ALL) { r.skipped++; continue; }
    await p.putFile(blobName(f.id), f.blob);
    mine[f.id] = { courseId: f.courseId, name: f.name, mime: f.mime, size: f.size, addedAt: f.addedAt, at: now };
    total += f.size; r.up++;
  }
  // The list is written only after the files are up, so another device never finds a name without its file.
  if (Object.keys(mine).length) await writeIndex(p, mine, remote?.etag, index);
  for (const [id, e] of Object.entries(mine)) if (e.deleted) await p.removeFile(blobName(id)).catch(() => { /* an orphan in the cloud, harmless */ });

  for (const [id, e] of Object.entries(index)) {
    if (e.deleted || mine[id] || local.has(id) || typeof e.courseId !== "string" || typeof e.name !== "string" || (e.size ?? 0) > MAX_FILE) continue;
    const blob = await p.getFile(blobName(id));
    if (!blob) continue;
    const { toMyFile } = await import("../notes/importFiles");
    const rec: MyFile = await toMyFile(new File([blob], e.name.slice(0, 200), { type: e.mime }), e.courseId, { id, addedAt: e.addedAt });
    await db.myFiles.put(rec); local.set(id, rec); r.down++;
  }
  await setKV(haveKey(p), [...local.keys()].filter((id) => (index[id] && !index[id].deleted) || (mine[id] && !mine[id].deleted)));
  return r;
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
