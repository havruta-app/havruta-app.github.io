/** Havruta/Notebooks in each cloud, for notes/cloudBooks.ts: a list of what is there, and the few things done to it. */
import * as gd from "../cloud/gdrive";
import * as dbx from "../cloud/dropbox";
import * as od from "../cloud/onedrive";
import { errorTag } from "../cloud/errors";
import { CloudConflict, type CloudPlace, type PlaceNode } from "../cloud/types";
import { numberedFile } from "../util/numbered";
import { stopOr } from "../util/timeout";
import { joinPath, parentOf } from "./tree";

const ROOT = "Notebooks";
const ok = async (name: string, res: Response) => { if (!res.ok) throw new Error(`${name} ${res.status} ${await errorTag(res)}`); return res; };
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/**
 * Google Drive. Every file carries the id of its note or file (`havrutaId`), so it is known on every device whatever its
 * name is and whatever became of the list. Havruta sees only files it made, so what is taken away goes to Drive's trash
 * and is never erased: a folder may hold a file the student put there.
 */
export async function drivePlace(): Promise<CloudPlace> {
  type File = gd.DriveFile & { mimeType?: string; appProperties?: Record<string, string>; createdTime?: string };
  const API = "https://www.googleapis.com/drive/v3/files", FIELDS = "id,name,parents,md5Checksum,size,modifiedTime,createdTime,mimeType,appProperties", FOLDER = "application/vnd.google-apps.folder", LEFT = "havrutaLeft" /* an empty folder that versions until 12/2026 only hid */, TAG = "havrutaId";
  const root = await gd.findOrCreateFolder(ROOT, await gd.findOrCreateFolder("Havruta"));
  const node = (f: File, path: string): PlaceNode => ({ path, id: f.id, size: Number(f.size ?? 0), mod: Date.parse(f.modifiedTime ?? "") || 0, ver: f.md5Checksum ?? f.modifiedTime, ...(f.mimeType === FOLDER ? { dir: true } : f.appProperties?.[TAG] ? { tag: f.appProperties[TAG] } : {}) });
  const call = async (url: string, init?: RequestInit) => ok("Google Drive", await gd.api(url, init));
  const get = async (id: string) => { const res = await gd.api(`${API}/${id}?fields=${FIELDS},trashed`); if (res.status === 404) return null; const f = (await (await ok("Google Drive", res)).json()) as File & { trashed?: boolean }; return f.trashed ? null : f; };
  const patch = async (id: string, body: unknown, query = "") => (await call(`${API}/${id}?fields=${FIELDS}${query}`, json("PATCH", body))).json() as Promise<File>;
  const trash = async (id: string) => { const res = await gd.api(`${API}/${id}?fields=id`, json("PATCH", { trashed: true })); if (res.status !== 404) await ok("Google Drive", res); };
  /** Asked again right before: another device may have put something in it a moment ago. */
  const drop = async (id: string) => { if ((await gd.every(`'${id}' in parents and trashed=false`, "id")).length) return false; await trash(id); return true; };
  return {
    own: true,
    async tree() {
      const kids = new Map<string, File[]>(), out: PlaceNode[] = [], left: string[] = [];
      for (const f of (await gd.every("trashed=false", FIELDS)) as File[]) for (const p of f.parents ?? []) kids.set(p, [...(kids.get(p) ?? []), f]);
      const walk = (ids: string[], at: string, depth: number): boolean => {
        const used = new Map<string, string[]>(); let some = false;
        for (const f of ids.flatMap((id) => kids.get(id) ?? []).sort((a, b) => (a.createdTime ?? "").localeCompare(b.createdTime ?? "") || a.id.localeCompare(b.id))) {
          const name = f.name.replace(/[/\\]/g, "_").trim() || "_", k = `${f.mimeType === FOLDER ? "d" : "f"}${name.toLowerCase()}`;
          if (f.mimeType === FOLDER) { used.set(k, [...(used.get(k) ?? []), f.id]); if (used.get(k)!.length === 1) out.push(node(f, joinPath(at, name))); }
          else if (!f.mimeType?.startsWith("application/vnd.google-apps")) { some = true; const n = numberedFile(name, (x) => used.has(`f${x.toLowerCase()}`)); used.set(`f${n.toLowerCase()}`, []); out.push(node(f, joinPath(at, n))); } // Drive allows two files of one name
        }
        // Two devices may have made the same folder at once: it is read as one.
        if (depth < 9) for (const [k, l] of used) if (k[0] === "d") { const i = out.findIndex((x) => x.dir && x.id === l[0]), path = out[i].path, had = walk(l, path, depth + 1), f = [...kids.values()].flat().find((x) => x.id === l[0])!; if (f.appProperties?.[LEFT] && !had) { left.push(f.id); out.splice(out.findIndex((x) => x.id === l[0]), 1); } else some = true; }
        return some;
      };
      walk([root], "", 0); for (const id of left) await drop(id); return out;
    },
    async look(n) { const f = await get(n.id); return f && node(f, n.path); },
    blob: async (n) => (await call(`${API}/${n.id}?alt=media`)).blob(),
    async upload(parent, name, data, old, tag) {
      if (old) { const f = await get(old.id); if (!f || (f.md5Checksum ?? f.modifiedTime) !== old.ver) return null; }
      const res = await ok("Google Drive", await gd.upload(name, parent?.id ?? root, data, data.type || "application/octet-stream", old?.id, tag ? { [TAG]: tag } : undefined)), f = await get(((await res.json()) as File).id);
      return f && node(f, joinPath(parent?.path ?? "", name));
    },
    async folder(parent, name) {
      const path = joinPath(parent?.path ?? "", name);
      return node((await (await call(`${API}?fields=${FIELDS}`, json("POST", { name, mimeType: FOLDER, parents: [parent?.id ?? root] }))).json()) as File, path);
    },
    async move(n, parent, name) {
      const to = parent?.id ?? root, f = await get(n.id); if (!f) throw new Error("Google Drive 404");
      const from = (f.parents ?? []).filter((p) => p !== to); return node(await patch(n.id, { name }, from.length ? `&addParents=${to}&removeParents=${from.join(",")}` : ""), joinPath(parent?.path ?? "", name));
    },
    async mark(n, tag) { await patch(n.id, { appProperties: { [TAG]: tag } }); },
    trash: (n) => trash(n.id),
    drop: (n) => drop(n.id),
  };
}

export async function dropboxPlace(): Promise<CloudPlace> {
  interface Entry { ".tag"?: string; id: string; name: string; path_display: string; path_lower: string; rev?: string; size?: number; server_modified?: string; content_hash?: string }
  const ask = (where: string, body: object) => dbx.api(`https://api.dropboxapi.com/2/files/${where}`, json("POST", body)), revs = new Map<string, string>(), at = (path: string) => (path ? `/${ROOT}/${path}` : `/${ROOT}`);
  const node = (f: Entry, path: string, dir = false): PlaceNode => { if (f.rev) revs.set(f.id, f.rev); return { path, id: f.id, size: f.size ?? 0, mod: Date.parse(f.server_modified ?? "") || 0, ...(dir ? { dir: true } : { ver: f.content_hash ?? f.rev }) }; };
  const list = async (path: string, recursive: boolean) => { const out: Entry[] = []; let res = await ask("list_folder", { path, recursive, limit: 2000 }); if (res.status === 409) return out; for (;;) { const j = (await (await ok("Dropbox", res)).json()) as { entries: Entry[]; cursor: string; has_more: boolean }; out.push(...j.entries); if (!j.has_more) return out; res = await ask("list_folder/continue", { cursor: j.cursor }); } };
  return {
    async tree() {
      const real = new Map<string, string>([[at("").toLowerCase(), ""]]), out: PlaceNode[] = []; // only the last name of a path is sure to be spelled as the student wrote it
      for (const f of (await list(at(""), true)).sort((a, b) => a.path_lower.split("/").length - b.path_lower.split("/").length)) {
        if (real.has(f.path_lower)) continue; const up = real.get(parentOf(f.path_lower)); if (up === undefined) continue;
        const path = joinPath(up, f.name); real.set(f.path_lower, path); if (f[".tag"] !== "deleted") out.push(node(f, path, f[".tag"] === "folder"));
      }
      return out;
    },
    async look(n) { const res = await ask("get_metadata", { path: n.id }); if (res.status === 409) return null; return node((await (await ok("Dropbox", res)).json()) as Entry, n.path); },
    blob: async (n) => (await ok("Dropbox", await dbx.api("https://content.dropboxapi.com/2/files/download", { method: "POST", headers: { "Dropbox-API-Arg": dbx.apiArg({ path: n.id }) } }))).blob(),
    async upload(parent, name, data, old) {
      const path = joinPath(parent?.path ?? "", name), res = await dbx.api("https://content.dropboxapi.com/2/files/upload", { method: "POST", headers: { "content-type": "application/octet-stream", "Dropbox-API-Arg": dbx.apiArg({ path: at(path), mode: old ? { ".tag": "update", update: revs.get(old.id) } : "add", autorename: false, mute: true, strict_conflict: true }) }, body: data });
      return res.status === 409 ? null : node((await (await ok("Dropbox", res)).json()) as Entry, path);
    },
    async folder(parent, name) {
      const path = joinPath(parent?.path ?? "", name), res = await ask("create_folder_v2", { path: at(path), autorename: false });
      return node(res.status === 409 ? ((await (await ok("Dropbox", await ask("get_metadata", { path: at(path) }))).json()) as Entry) : (((await (await ok("Dropbox", res)).json()) as { metadata: Entry }).metadata), path, true);
    },
    async move(n, parent, name) { const path = joinPath(parent?.path ?? "", name); return node(((await (await ok("Dropbox", await ask("move_v2", { from_path: at(n.path), to_path: at(path), autorename: false }))).json()) as { metadata: Entry }).metadata, path, n.dir); },
    async trash(n) { const res = await ask("delete_v2", { path: n.id }); if (res.status !== 409) await ok("Dropbox", res); }, // its deleted files can be brought back for a month
    async drop(n) { if ((await list(at(n.path), false)).length) return false; await ok("Dropbox", await ask("delete_v2", { path: at(n.path) })); return true; },
  };
}

export async function onedrivePlace(): Promise<CloudPlace> {
  const item = (id: string) => `/me/drive/items/${id}`, enc = encodeURIComponent;
  const node = (f: od.Item, path: string): PlaceNode => ({ path, id: f.id, size: f.size, mod: Date.parse(f.lastModifiedDateTime ?? "") || 0, ver: f.file?.hashes?.quickXorHash ?? f.cTag ?? f.eTag, ...(f.folder ? { dir: true } : {}) });
  const make = async (at: string, by: string, name: string): Promise<od.Item> => { const res = await od.graph(`${at}/children`, json("POST", { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" })); return (await ok("OneDrive", res.status === 409 ? await od.graph(`${by}/${enc(name)}`) : res)).json(); };
  const root = (await make("/me/drive/special/approot", "/me/drive/special/approot:", ROOT)).id;
  const get = async (id: string) => { const res = await od.graph(item(id)); return res.status === 404 ? null : ((await (await ok("OneDrive", res)).json()) as od.Item & { "@microsoft.graph.downloadUrl"?: string }); };
  return {
    async tree() {
      const out: PlaceNode[] = []; let level = [{ id: root, path: "" }];
      for (let depth = 0; level.length && depth < 9; depth++) {
        const next: typeof level = [];
        for (let i = 0; i < level.length; i += 4) for (const [j, l] of (await Promise.all(level.slice(i, i + 4).map((d) => od.children(item(d.id))))).entries()) for (const f of l) { const n = node(f, joinPath(level[i + j].path, f.name)); out.push(n); if (n.dir) next.push(n); }
        level = next;
      }
      return out;
    },
    async look(n) { const f = await get(n.id); return f && node(f, n.path); },
    async blob(n) { const f = await get(n.id), res = await fetch(f?.["@microsoft.graph.downloadUrl"] ?? "", { signal: stopOr(undefined, 120_000) }); return (await ok("OneDrive", res)).blob(); },
    async upload(parent, name, data, old) {
      if (old) { const f = await get(old.id); if (!f || node(f, "").ver !== old.ver) return null; }
      try { const f = await od.send(old ? item(old.id) : `${item(parent?.id ?? root)}:/${enc(name)}:`, data, old ? "replace" : "fail"); return node(f, joinPath(parent?.path ?? "", name)); }
      catch (e) { if (e instanceof CloudConflict || (!old && / 409\b/.test((e as Error).message))) return null; throw e; }
    },
    folder: async (parent, name) => { const id = item(parent?.id ?? root); return node(await make(id, `${id}:`, name), joinPath(parent?.path ?? "", name)); },
    async move(n, parent, name) { return node((await (await ok("OneDrive", await od.graph(item(n.id), json("PATCH", { name, parentReference: { id: parent?.id ?? root } })))).json()) as od.Item, joinPath(parent?.path ?? "", name)); },
    async trash(n) { const res = await od.graph(item(n.id), { method: "DELETE" }); if (res.status !== 404) await ok("OneDrive", res); }, // to the recycle bin
    async drop(n) { if ((await od.children(item(n.id))).length) return false; await ok("OneDrive", await od.graph(item(n.id), { method: "DELETE" })); return true; }, // to the recycle bin
  };
}
