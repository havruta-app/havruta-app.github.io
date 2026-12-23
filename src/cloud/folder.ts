/**
 * A folder on this computer, chosen by the user (File System Access API, Chrome/Edge desktop).
 * Pick a folder inside iCloud Drive / Google Drive / Dropbox / OneDrive desktop apps and their
 * sync client does the cloud part: no sign-in, no app registration.
 */
import { getKV, setKV } from "../db/db";
import { parseJson } from "../lib/safe";
import { CloudConflict, safeFileName, type CloudFile, type CloudProvider } from "./types";

type Perm = "granted" | "denied" | "prompt";
interface DirHandle {
  name: string;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileHandle>;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  removeEntry(name: string): Promise<void>;
  queryPermission(o: { mode: "readwrite" }): Promise<Perm>;
  requestPermission(o: { mode: "readwrite" }): Promise<Perm>;
}
interface FileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string | BufferSource | Blob): Promise<void>; close(): Promise<void> }>;
}
type PickerWindow = { showDirectoryPicker?: (o?: { id?: string; mode?: "readwrite" }) => Promise<DirHandle> };

const HANDLE = "cloud.folder.handle";

async function handle(interactive: boolean): Promise<DirHandle> {
  const h = await getKV<DirHandle | null>(HANDLE, null);
  if (!h || typeof h.queryPermission !== "function") throw new Error("NOT_SIGNED_IN");
  let perm = await h.queryPermission({ mode: "readwrite" });
  if (perm === "prompt" && interactive) perm = await h.requestPermission({ mode: "readwrite" });
  if (perm !== "granted") throw new Error("FOLDER_PERMISSION");
  return h;
}

async function fileIn(dir: DirHandle, name: string): Promise<FileHandle | null> {
  try { return await dir.getFileHandle(name); } catch (e) { if ((e as DOMException).name === "NotFoundError") return null; throw e; }
}

async function writeFile(dir: DirHandle, name: string, text: string | Blob) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(text);
  await w.close();
}

export const folder: CloudProvider = {
  id: "folder",
  name: "Folder",
  available: async () => typeof (window as unknown as PickerWindow).showDirectoryPicker === "function" || !!(await getKV(HANDLE, null)),
  async connected() {
    const h = await getKV<DirHandle | null>(HANDLE, null);
    return h && typeof h.queryPermission === "function" ? h.name : null;
  },
  async connect() {
    const pick = (window as unknown as PickerWindow).showDirectoryPicker;
    if (!pick) throw new Error("FOLDER_UNSUPPORTED");
    const h = await pick({ id: "havruta", mode: "readwrite" });
    await setKV(HANDLE, h);
    return h.name;
  },
  async disconnect() { await setKV(HANDLE, null); },
  async silentReady() { try { await handle(false); return true; } catch { return false; } },
  async read<T>(name: string): Promise<CloudFile<T> | null> {
    const f = await fileIn(await handle(true), name);
    if (!f) return null;
    const file = await f.getFile();
    const data = parseJson<T | null>(await file.text(), null);
    if (data === null) throw new Error("CORRUPT_BACKUP_FILE");
    return { data, etag: String(file.lastModified) };
  },
  async write(name, data, etag) {
    const dir = await handle(true);
    if (etag) {
      const cur = await fileIn(dir, name);
      if (cur && String((await cur.getFile()).lastModified) !== etag) throw new CloudConflict();
    }
    await writeFile(dir, name, JSON.stringify(data));
  },
  async putFile(name, data) {
    const dir = await (await handle(true)).getDirectoryHandle("files", { create: true });
    await writeFile(dir, name, data);
  },
  async getFile(name) {
    const dir = await (await handle(true)).getDirectoryHandle("files", { create: true });
    return (await (await fileIn(dir, name))?.getFile()) ?? null;
  },
  async removeFile(name) { await (await (await handle(true)).getDirectoryHandle("files", { create: true })).removeEntry(name); },
  async saveText(fileName, text) {
    const dir = await (await handle(true)).getDirectoryHandle("summaries", { create: true });
    await writeFile(dir, `${safeFileName(fileName)}.md`, text);
  },
};
