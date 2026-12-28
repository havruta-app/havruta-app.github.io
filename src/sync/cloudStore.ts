/**
 * Havruta/Sync/v2 in the student's own cloud: the same few operations over Google Drive, Dropbox and OneDrive. A write
 * says which version it replaces, so two devices never silently write over each other: Dropbox and OneDrive refuse the
 * later one themselves; Google Drive can't, so the write is checked right after it by the file's list of versions.
 */
import { stopOr } from "../util/timeout";
import { api as dbx, apiArg } from "../cloud/dropbox";
import { errorTag } from "../cloud/errors";
import { api as drive, findOrCreateFolder, forgetFolders, upload } from "../cloud/gdrive";
import { graph } from "../cloud/onedrive";
import { parseJson } from "../lib/safe";
import { CloudConflict } from "../cloud/types";
import type { Got, ShardStore } from "./engine";

type Bytes = Uint8Array<ArrayBuffer>;
export const ROOT = "Sync/v2";
const TYPE = "application/octet-stream";
const bytesOf = async (r: Response): Promise<Bytes> => new Uint8Array(await r.arrayBuffer());
const fail = async (who: string, r: Response) => new Error(`${who} ${r.status} ${await errorTag(r)}`);

/** Asked to slow down, or a hiccup there: waits as long as it was told (up to 20 seconds) and asks again. */
export async function polite(ask: () => Promise<Response>, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<Response> {
  for (let i = 0; ; i++) {
    const r = await ask();
    if (i >= 3 || !(r.status === 429 || r.status >= 500 && r.status !== 507 || (r.status === 403 && /rateLimit/i.test(await errorTag(r))))) return r;
    const told = Number(r.headers.get("retry-after"));
    await wait(Math.min(20_000, told > 0 ? told * 1000 : (0.5 + Math.random()) * 600 * 2 ** i));
  }
}

/* ---------- Dropbox ---------- */

export function dropboxStore(): ShardStore {
  const at = (path: string) => `/${ROOT}/${path}`;
  const send = (path: string, bytes: Bytes, mode: unknown) => polite(() => dbx("https://content.dropboxapi.com/2/files/upload", { method: "POST", headers: { "content-type": TYPE, "Dropbox-API-Arg": apiArg({ path: at(path), mode, strict_conflict: true, autorename: false, mute: true }) }, body: new Blob([bytes]) }));
  const put = async (path: string, bytes: Bytes, tag: string | null) => {
    const r = await send(path, bytes, tag === null ? "add" : { ".tag": "update", update: tag });
    if (r.status === 409 && /conflict/.test(await r.clone().text())) throw new CloudConflict();
    if (!r.ok) throw await fail("Dropbox", r);
    return (await r.json()).rev as string;
  };
  return {
    async get(path) {
      const r = await polite(() => dbx("https://content.dropboxapi.com/2/files/download", { method: "POST", headers: { "Dropbox-API-Arg": apiArg({ path: at(path) }) } }));
      if (r.status === 409 && /not_found/.test(await r.clone().text())) return null;
      if (!r.ok) throw await fail("Dropbox", r);
      let tag = parseJson<{ rev?: string }>(r.headers.get("Dropbox-API-Result"), {}).rev; const bytes = await bytesOf(r);
      if (!tag) { // the browser wasn't shown the header: the file is asked about, and read again if it changed in between
        const m = await polite(() => dbx("https://api.dropboxapi.com/2/files/get_metadata", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: at(path) }) }));
        if (!m.ok) throw await fail("Dropbox", m);
        const meta = await m.json() as { rev: string; size: number }; tag = meta.rev; if (meta.size !== bytes.length) return this.get(path);
      }
      return { bytes, tag };
    },
    put,
    async putOnce(path, bytes) { await put(path, bytes, null).catch((e) => { if (!(e instanceof CloudConflict)) throw e; }); },
    async remove(path) { const r = await polite(() => dbx("https://api.dropboxapi.com/2/files/delete_v2", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: at(path) }) })); if (!r.ok && r.status !== 409) throw await fail("Dropbox", r); },
  };
}

/* ---------- OneDrive ---------- */

export function onedriveStore(): ShardStore {
  const at = (path: string) => `/me/drive/special/approot:/${ROOT}/${path.split("/").map(encodeURIComponent).join("/")}`, SMALL = 4 * 1024 * 1024;
  const put = async (path: string, bytes: Bytes, tag: string | null) => {
    const match: Record<string, string> = tag ? { "if-match": tag } : {}, clash = tag === null ? "fail" : "replace"; let r: Response;
    if (bytes.length <= SMALL) r = await polite(() => graph(`${at(path)}:/content${tag === null ? "?@microsoft.graph.conflictBehavior=fail" : ""}`, { method: "PUT", headers: { "content-type": TYPE, ...match }, body: new Blob([bytes]) }));
    else {
      const s = await polite(() => graph(`${at(path)}:/createUploadSession`, { method: "POST", headers: { "content-type": "application/json", ...match }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": clash } }) }));
      if (s.status === 409 || s.status === 412) throw new CloudConflict(); if (!s.ok) throw await fail("OneDrive", s);
      r = await fetch((await s.json()).uploadUrl, { method: "PUT", headers: { "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, body: new Blob([bytes]), signal: stopOr(undefined, 30 * 60_000) });
    }
    if (r.status === 409 || r.status === 412) throw new CloudConflict(); if (!r.ok) throw await fail("OneDrive", r);
    return (await r.json()).eTag as string;
  };
  return {
    async get(path) {
      const m = await polite(() => graph(at(path))); if (m.status === 404) return null; if (!m.ok) throw await fail("OneDrive", m);
      const item = await m.json(), r = await polite(() => fetch(item["@microsoft.graph.downloadUrl"], { signal: stopOr(undefined, 30 * 60_000) })); if (!r.ok) throw await fail("OneDrive", r);
      return { bytes: await bytesOf(r), tag: item.eTag as string };
    },
    put,
    async putOnce(path, bytes) { await put(path, bytes, null).catch((e) => { if (!(e instanceof CloudConflict)) throw e; }); },
    async remove(path) { const r = await polite(() => graph(at(path), { method: "DELETE" })); if (!r.ok && r.status !== 404) throw await fail("OneDrive", r); },
  };
}

/* ---------- Google Drive ---------- */

const API = "https://www.googleapis.com/drive/v3", FOLDER = "application/vnd.google-apps.folder";
interface DFile { id: string; name: string; headRevisionId?: string; createdTime?: string }
const quote = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
/** Of several with one name, the oldest is the one: every device picks the same. */
const oldest = (l: DFile[]) => [...l].sort((a, b) => (a.createdTime ?? "").localeCompare(b.createdTime ?? "") || (a.id < b.id ? -1 : 1));
const LIST_MS = 15_000;

async function every(q: string, fields: string): Promise<DFile[]> {
  const out: DFile[] = []; let page = "";
  do {
    const r = await polite(() => drive(`${API}/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(${fields})&pageSize=1000&spaces=drive${page && `&pageToken=${encodeURIComponent(page)}`}`));
    if (!r.ok) throw await fail("Google Drive", r); // not "there is none"
    const j = await r.json(); out.push(...(j.files ?? [])); page = j.nextPageToken ?? "";
  } while (page);
  return out;
}

/** `saved`: the id of the v2 folder from last time (kept in syncMeta); it is checked before it is used. */
export function driveStore(saved?: { get(): Promise<string | undefined>; set(id: string): Promise<void> }): ShardStore {
  const dirs = new Map<string, Promise<string>>(), lists = new Map<string, { at: number; files: Promise<Map<string, DFile>> }>();
  const named = (name: string, parent: string, folder: boolean) => every(`name='${quote(name)}' and '${parent}' in parents and mimeType${folder ? "=" : "!="}'${FOLDER}' and trashed=false`, "id,name,headRevisionId,createdTime");
  const drop = (id: string) => polite(() => drive(`${API}/files/${id}`, { method: "DELETE" }));
  /** A folder with no twin: two devices that made one at the same moment both keep the older, and the other goes. */
  const folder = async (name: string, parent: string): Promise<string> => {
    const have = oldest(await named(name, parent, true))[0]; if (have) return have.id;
    const r = await polite(() => drive(`${API}/files?fields=id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }) }));
    if (!r.ok) throw await fail("Google Drive", r);
    const mine = (await r.json()).id as string, first = oldest(await named(name, parent, true))[0]?.id ?? mine;
    if (first !== mine) await drop(mine); return first;
  };
  const root = async () => {
    const old = await saved?.get();
    if (old) { const r = await polite(() => drive(`${API}/files/${old}?fields=trashed`)); if (r.ok && !(await r.json()).trashed) return old; if (!r.ok && r.status !== 404) throw await fail("Google Drive", r); }
    let at = await findOrCreateFolder("Havruta"); for (const n of ROOT.split("/")) at = await folder(n, at);
    await saved?.set(at); return at;
  };
  const dir = (path: string): Promise<string> => {
    let p = dirs.get(path);
    if (!p) { const cut = path.lastIndexOf("/"); p = (path ? dir(cut < 0 ? "" : path.slice(0, cut)).then((up) => folder(path.slice(cut + 1), up)) : root()); p.catch(() => dirs.delete(path)); dirs.set(path, p); }
    return p;
  };
  const split = (path: string) => { const i = path.lastIndexOf("/"); return { up: i < 0 ? "" : path.slice(0, i), name: path.slice(i + 1) }; };
  /** The folder was deleted in Drive while the app was open: looked for again, once. */
  const again = async <T>(f: () => Promise<T>): Promise<T> => {
    try { return await f(); } catch (e) { if (!/^Google Drive 404/.test((e as Error).message)) throw e; dirs.clear(); lists.clear(); await forgetFolders(); return f(); }
  };
  const find = async (path: string) => { const { up, name } = split(path); return oldest(await named(name, await dir(up), false)); };
  /** All notes at once instead of one question for each. Only for reading: a write asks again. */
  const listed = async (path: string): Promise<DFile | undefined> => {
    const { up, name } = split(path); if (up !== "shards/notes") return (await find(path))[0];
    let l = lists.get(up);
    if (!l || Date.now() - l.at > LIST_MS) { l = { at: Date.now(), files: (async () => new Map(oldest(await every(`'${await dir(up)}' in parents and trashed=false`, "id,name,headRevisionId,createdTime")).reverse().map((f) => [f.name, f])))() }; l.files.catch(() => lists.delete(up)); lists.set(up, l); }
    return (await l.files).get(name);
  };
  const tagOf = (f: DFile) => `${f.id}:${f.headRevisionId ?? ""}`;
  const send = async (name: string, up: string, bytes: Bytes, id?: string): Promise<string> => {
    const r = await polite(() => upload(name, up, new Blob([bytes]), TYPE, id)); if (!r.ok) throw await fail("Google Drive", r); return (await r.json()).id as string;
  };
  const versions = async (id: string): Promise<string[]> => {
    const out: string[] = []; let page = "";
    do { const r = await polite(() => drive(`${API}/files/${id}/revisions?fields=nextPageToken,revisions(id)&pageSize=1000${page && `&pageToken=${encodeURIComponent(page)}`}`)); if (!r.ok) throw await fail("Google Drive", r); const j = await r.json(); out.push(...(j.revisions ?? []).map((x: { id: string }) => x.id)); page = j.nextPageToken ?? ""; } while (page);
    return out;
  };
  const put = (path: string, bytes: Bytes, tag: string | null): Promise<string> => again(async () => {
    const { up, name } = split(path), have = await find(path), f = have[0];
    lists.delete(up);
    if (tag === null ? f : !f || tagOf(f) !== tag) throw new CloudConflict();
    const id = await send(name, await dir(up), bytes, f?.id);
    if (!f) { // made at the same moment on another device: the older stays, and this one is written again onto it
      const all = await find(path); if (all[0] && all[0].id !== id) { await drop(id); throw new CloudConflict(); }
      return tagOf(all[0] ?? { id, name });
    }
    const l = await versions(id), before = f.headRevisionId, at = before ? l.indexOf(before) : -1;
    // Someone wrote between the look and the write, and ours covered it. Their device sees that its version is gone and adds what is missing; this one reads again.
    if (at >= 0 && l.length > at + 2) throw new CloudConflict();
    return `${id}:${l.at(-1) ?? ""}`;
  });
  return {
    get: (path) => again(async (): Promise<Got | null> => {
      const f = await listed(path); if (!f) return null;
      const r = await polite(() => drive(`${API}/files/${f.id}?alt=media`)); if (r.status === 404) { lists.clear(); return null; } if (!r.ok) throw await fail("Google Drive", r);
      return { bytes: await bytesOf(r), tag: tagOf(f) };
    }),
    put,
    putOnce: (path, bytes) => again(async () => { if ((await find(path)).length) return; const { up, name } = split(path); await send(name, await dir(up), bytes); }),
    remove: (path) => again(async () => { for (const f of await find(path)) { const r = await drop(f.id); if (!r.ok && r.status !== 404) throw await fail("Google Drive", r); } }),
  };
}
