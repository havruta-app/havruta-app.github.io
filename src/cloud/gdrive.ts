/**
 * Google Drive with Google Identity Services (token model, no client secret).
 * Scope drive.file: the app sees only files it created itself, in a visible "Havruta" folder.
 */
import { stopOr } from "../util/timeout";
import { db, getKV, setKV } from "../db/db";
import { vault, type Sealed } from "../crypto/vault";
import { parseJson } from "../lib/safe";
import { errorTag } from "./errors";
import { CloudConflict, CloudNotConfigured, safeFileName, type CloudFile, type CloudPdf, type CloudProvider } from "./types";

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const ACCOUNT = "cloud.gdrive.account";
const FOLDER_MIME = "application/vnd.google-apps.folder";

interface TokenResponse { access_token?: string; expires_in?: number; error?: string; /** What was really allowed. */ scope?: string }
interface GisWindow { google?: { accounts: { oauth2: {
  initTokenClient(cfg: { client_id: string; scope: string; login_hint?: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type: string }) => void }): { requestAccessToken(o?: { prompt?: string; login_hint?: string }): void };
  revoke(token: string, done?: () => void): void;
} } } }
const gis = () => (window as unknown as GisWindow).google?.accounts.oauth2;

export async function googleClientId(): Promise<string> {
  return (await getKV<string>("settings.googleClientId", "")) || import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
}

let loading: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (gis()) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error("GOOGLE_SCRIPT_BLOCKED")); };
    document.head.append(s);
  });
  return loading;
}

/** Opens Google's small window. `prompt` "": it closes by itself when everything was approved before. `hint`: the account, so there is none to pick. */
export async function googleToken(scope: string, prompt: "" | "select_account" | "consent" = "", hint?: string): Promise<{ token: string; exp: number; scope: string }> {
  const clientId = await googleClientId();
  if (!clientId) throw new CloudNotConfigured("gdrive");
  await loadGis();
  return new Promise((resolve, reject) => {
    gis()!.initTokenClient({
      client_id: clientId,
      scope,
      callback: (r) => {
        if (!r.access_token) return reject(new Error(r.error ?? "GOOGLE_AUTH_FAILED"));
        resolve({ token: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000, scope: r.scope ?? scope });
      },
      error_callback: (e) => reject(new Error(e.type === "popup_closed" ? "CANCELLED" : e.type)),
    }).requestAccessToken({ prompt, ...(hint ? { login_hint: hint } : {}) });
  });
}

/** Folder ids belong to one account. */
export const forgetFolders = () => { seen.clear(); return db.kv.where("key").startsWith("cloud.gdrive.folder.").delete(); };

/* ---------- The access itself: about an hour, kept so that a reload doesn't ask for it again ---------- */

/** What Google gave, for whom, and for which permissions. */
interface Access { token: string; exp: number; scope: string; account?: string }
let access: Access | null = null;
/**
 * Sealed with the vault's key, so it opens only after the code is entered: in the database, or on a shared computer
 * (sync/office.ts) in this tab's own storage, which ends with the tab. With no vault it stays in memory only.
 */
export const KEPT = "cloud.gdrive.access";
/** Google says how long it lasts; it is given up a little before, so nothing starts with one that ends in the middle. */
const EARLY = 90_000;
const fits = (a: Access | null | undefined, scope: string): a is Access => !!a && a.exp > Date.now() + EARLY && scope.split(" ").every((s) => a.scope.split(" ").includes(s));
const inTab = { get: (): Sealed | null => { try { return parseJson<Sealed | null>(sessionStorage.getItem(KEPT) ?? "", null); } catch { return null; } }, clear: () => { try { sessionStorage.removeItem(KEPT); } catch { /* storage is blocked */ } } };
const office = async () => !!(await db.syncMeta.get("officeMode"))?.value;

async function keep() {
  const a = access; if (!a || !vault.isUnlocked()) return;
  try {
    const sealed = await vault.sealJSON(a), shared = await office(); if (access !== a || !vault.isUnlocked()) return; // locked or signed out meanwhile
    if (shared) { await db.kv.delete(KEPT); sessionStorage.setItem(KEPT, JSON.stringify(sealed)); } else { inTab.clear(); await setKV(KEPT, sealed); }
  } catch { /* it still works until the page closes */ }
}
/** Signed out, refused by Google, or another account. */
async function drop() { access = null; inTab.clear(); await db.kv.delete(KEPT); }
/** One that works now and covers `scope`: from memory, or kept from before a reload or by another tab. Never opens a window. */
async function usable(scope = DRIVE_SCOPE): Promise<Access | null> {
  if (fits(access, scope)) return access;
  if (!vault.isUnlocked()) return null;
  const shared = await office(), sealed = shared ? inTab.get() : await getKV<Sealed | null>(KEPT, null), a = sealed && (await vault.openJSON<Access>(sealed));
  if (!a || a.account !== (await getKV<string | null>(ACCOUNT, null)) || !fits(a, scope) || !vault.isUnlocked()) return null;
  return (access = a);
}
let open = vault.isUnlocked();
vault.subscribe(() => {
  const was = open; open = vault.isUnlocked();
  if (was && !open) { access = null; inTab.clear(); } // locked. On a shared computer nothing is left of it; elsewhere what is left is sealed
  else if (!was && open) void keep(); // signed in on the lock screen, before there was a code to seal it with
});

const label = async (token: string): Promise<string | undefined> => {
  const res = await fetch(`${API}/about?fields=user(emailAddress,displayName)`, { headers: { authorization: `Bearer ${token}` }, signal: stopOr(undefined, 30_000) });
  if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
  const { user } = await res.json(); return user?.emailAddress || user?.displayName;
};
/** Signed in: remember this access for the next hour, and whose Drive it is. */
export async function adoptToken(r: { token: string; exp: number; scope?: string }): Promise<string> {
  const name = (await label(r.token).catch(() => undefined)) ?? "Google Drive"; // no name is no reason to stop
  if (name !== (await getKV<string | null>(ACCOUNT, null))) await forgetFolders();
  await setKV(ACCOUNT, name);
  access = { token: r.token, exp: r.exp, scope: r.scope ?? DRIVE_SCOPE, account: name };
  await keep();
  return name;
}

/** Its hour is over (or Google took it back): one click brings the next. */
const expired = () => new Error("GOOGLE_EXPIRED");
/** Browsers let a page open a window only right after a click. Where they don't say, it is tried. */
const clicked = () => navigator.userActivation?.isActive !== false;
/** Google wants more than its quick window this time. Remembered, for a second window needs a click of its own. */
let fuller: "" | "select_account" | "consent" = "";
/** The same account again, with nothing to choose or approve: Google's window opens and closes by itself. */
async function ask(scope: string): Promise<Access> {
  const account = await getKV<string | null>(ACCOUNT, null); if (!account) throw new Error("NOT_SIGNED_IN");
  if (!clicked()) throw expired();
  const had = vault.isUnlocked(), hint = account.includes("@") ? account : undefined; let r: Awaited<ReturnType<typeof googleToken>>;
  try { r = await googleToken(scope, fuller, hint); } catch (e) {
    const m = /(interaction|consent|login|account_selection)_required/.exec((e as Error).message); if (!m) throw e;
    fuller = m[1] === "consent" ? "consent" : "select_account"; if (!clicked()) throw expired();
    r = await googleToken(scope, fuller, hint);
  }
  fuller = "";
  if (!r.scope.includes(DRIVE_SCOPE)) throw new Error("NO_SHARE");
  // Another account was picked in the window: its Drive is another place, and nothing of this one's may go there.
  const who = await label(r.token); if (hint && who !== account) { fuller = "select_account"; throw new Error("OTHER_ACCOUNT"); }
  if ((had && !vault.isUnlocked()) || (await getKV<string | null>(ACCOUNT, null)) !== account) throw expired(); // locked or disconnected while the window was open
  access = { ...r, account }; await keep(); return access;
}
let asking: Promise<Access> | null = null, askedAt = 0;
/** Access for what a click asked for, with Google's window when the hour is over. Asked for by several at once: one window. */
export function googleAccess(scope = DRIVE_SCOPE): Promise<Access> {
  if (asking && Date.now() - askedAt > 30_000 && navigator.userActivation?.isActive) asking = null; // a window that never answered doesn't hold up the next click
  if (asking && scope !== DRIVE_SCOPE) return asking.catch(() => {}).then(() => googleAccess(scope));
  if (asking) return asking;
  askedAt = Date.now(); const mine: Promise<Access> = (async () => (await usable(scope)) ?? ask(scope))().finally(() => { if (asking === mine) asking = null; });
  return (asking = mine);
}
/** Google refused this one. */
export async function refused(token: string) { if (access?.token === token || !access) await drop(); }

/** Google's script, fetched when a click is about to come: a window opened long after the click would be blocked. */
export const warmGoogle = () => { void googleClientId().then((id) => (id ? loadGis() : undefined)).catch(() => {}); };

/** For whatever runs by itself: never opens a window. */
export async function api(url: string, init: RequestInit = {}) {
  const a = await usable(); if (!a) throw (await getKV<string | null>(ACCOUNT, null)) ? expired() : new Error("NOT_SIGNED_IN");
  const res = await fetch(url, { ...init, signal: stopOr(init.signal, init.body instanceof Blob ? 30 * 60_000 : 120_000), headers: { ...(init.headers ?? {}), authorization: `Bearer ${a.token}` } });
  if (res.status === 401) { await refused(a.token); throw expired(); }
  return res;
}

const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

/** One look per folder at a time: two files uploaded together must not make two folders. */
const finding = new Map<string, Promise<string>>();
/** Folders seen in Drive since the page opened. One remembered from before may have been deleted there meanwhile. */
const seen = new Set<string>();
export function findOrCreateFolder(name: string, parent?: string): Promise<string> {
  const cacheKey = `cloud.gdrive.folder.${parent ?? "root"}.${name}`;
  const p = finding.get(cacheKey) ?? lookForFolder(cacheKey, name, parent).finally(() => finding.delete(cacheKey));
  finding.set(cacheKey, p);
  return p;
}
async function lookForFolder(cacheKey: string, name: string, parent?: string): Promise<string> {
  const cached = await getKV<string>(cacheKey, "");
  if (cached && seen.has(cached)) return cached;
  if (cached) {
    const r = await api(`${API}/files/${cached}?fields=trashed`);
    if (r.ok && !(await r.json()).trashed) { seen.add(cached); return cached; }
    if (!r.ok && r.status !== 404) throw new Error(`Google Drive ${r.status} ${await errorTag(r)}`);
  }
  const query = `name='${q(name)}' and mimeType='${FOLDER_MIME}' and trashed=false${parent ? ` and '${parent}' in parents` : ""}`;
  const found = await api(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id)&orderBy=createdTime&spaces=drive`);
  if (!found.ok) throw new Error(`Google Drive ${found.status} ${await errorTag(found)}`); // not "there is none"
  let id: string | undefined = (await found.json()).files?.[0]?.id;
  if (!id) {
    const res = await api(`${API}/files?fields=id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: parent ? [parent] : undefined }) });
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
    id = (await res.json()).id as string;
  }
  await setKV(cacheKey, id);
  seen.add(id);
  return id;
}

async function findFile(name: string, folder: string): Promise<{ id: string; version: string } | null> {
  const query = `name='${q(name)}' and '${folder}' in parents and trashed=false`;
  const res = await api(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id,version)&orderBy=createdTime&spaces=drive`);
  if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
  return (await res.json()).files?.[0] ?? null;
}

export async function upload(name: string, folder: string, body: string | Blob, mime: string, existingId?: string, appProperties?: Record<string, string>) {
  if (existingId) {
    return api(`${UPLOAD}/files/${existingId}?uploadType=media`, { method: "PATCH", headers: { "content-type": mime }, body });
  }
  const boundary = `havruta${crypto.randomUUID()}`;
  const multipart = new Blob([`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder], ...(appProperties ? { appProperties } : {}) })}\r\n--${boundary}\r\ncontent-type: ${mime}\r\n\r\n`, body, `\r\n--${boundary}--`]);
  return api(`${UPLOAD}/files?uploadType=multipart`, { method: "POST", headers: { "content-type": `multipart/related; boundary=${boundary}` }, body: multipart });
}

/** Multipart upload of a binary file; returns its id. */
async function uploadBinary(file: File, folder: string): Promise<string> {
  const boundary = `havruta${crypto.randomUUID()}`;
  const meta = JSON.stringify({ name: safeFileName(file.name), parents: [folder] });
  const body = new Blob([
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\ncontent-type: ${file.type || "application/octet-stream"}\r\n\r\n`,
    file,
    `\r\n--${boundary}--`,
  ]);
  const res = await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: "POST", headers: { "content-type": `multipart/related; boundary=${boundary}` }, body });
  if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
  return (await res.json()).id as string;
}

export interface DriveFile { id: string; name: string; parents?: string[]; md5Checksum?: string; size?: string; modifiedTime?: string }
const PDF_FIELDS = "id,name,parents,md5Checksum,size,modifiedTime";
const asPdf = (f: DriveFile, dir: string): CloudPdf => ({ path: `${dir}/${f.name}`, ref: f.id, rev: f.md5Checksum ?? f.modifiedTime ?? "", size: Number(f.size ?? 0), mod: Date.parse(f.modifiedTime ?? "") || 0 });
export async function every(query: string, fields: string): Promise<DriveFile[]> {
  const out: DriveFile[] = []; let page = "";
  do {
    const res = await api(`${API}/files?q=${encodeURIComponent(query)}&fields=nextPageToken,files(${fields})&pageSize=1000&spaces=drive${page && `&pageToken=${encodeURIComponent(page)}`}`);
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
    const j = await res.json(); out.push(...(j.files ?? [])); page = j.nextPageToken ?? "";
  } while (page);
  return out;
}
const summaries = async () => findOrCreateFolder("summaries", await findOrCreateFolder("Havruta"));

export const gdrive: CloudProvider = {
  id: "gdrive",
  name: "Google Drive",
  available: async () => !!(await googleClientId()),
  async connected() { return getKV<string | null>(ACCOUNT, null); },
  async connect() {
    return adoptToken(await googleToken(DRIVE_SCOPE, "select_account"));
  },
  async disconnect() {
    if (access) gis()?.revoke(access.token);
    await drop(); fuller = "";
    await setKV(ACCOUNT, null);
    await forgetFolders();
  },
  async forget() { await drop(); fuller = ""; await setKV(ACCOUNT, null); await forgetFolders(); },
  // Google's token model has no refresh token in the browser: background sync only while a token is fresh.
  silentReady: async () => !!(await usable()),
  async renew() { await googleAccess(); },
  async read<T>(name: string): Promise<CloudFile<T> | null> {
    const folder = await findOrCreateFolder("Havruta");
    const f = await findFile(name, folder);
    if (!f) return null;
    const res = await api(`${API}/files/${f.id}?alt=media`);
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
    return { data: (await res.json()) as T, etag: f.version };
  },
  async write(name, data, etag) {
    const folder = await findOrCreateFolder("Havruta");
    const f = await findFile(name, folder);
    if (etag && f && f.version !== etag) throw new CloudConflict();
    const res = await upload(name, folder, JSON.stringify(data), "application/json", f?.id);
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
  },
  async putFile(name, data) {
    const dir = await findOrCreateFolder("files", await findOrCreateFolder("Havruta"));
    const res = await upload(name, dir, data, "application/octet-stream", (await findFile(name, dir))?.id);
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
  },
  async getFile(name) {
    const f = await findFile(name, await findOrCreateFolder("files", await findOrCreateFolder("Havruta")));
    if (!f) return null;
    const res = await api(`${API}/files/${f.id}?alt=media`);
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
    return res.blob();
  },
  async remove(name) {
    const folder = await findOrCreateFolder("Havruta"), ids = new Set<string>(); // two files can have one name
    for (let f = await findFile(name, folder); f && !ids.has(f.id); f = await findFile(name, folder)) { ids.add(f.id); const r = await api(`${API}/files/${f.id}`, { method: "DELETE" }); if (!r.ok && r.status !== 404) throw new Error(`Google Drive ${r.status} ${await errorTag(r)}`); }
    return ids.size > 0;
  },
  async removeFile(name) {
    const f = await findFile(name, await findOrCreateFolder("files", await findOrCreateFolder("Havruta")));
    if (f) await api(`${API}/files/${f.id}`, { method: "DELETE" });
  },
  async listPdfs() {
    const top = await summaries(), dirs = new Map((await every(`mimeType='${FOLDER_MIME}' and '${top}' in parents and trashed=false`, "id,name")).map((d) => [d.id, d.name]));
    return (await every("mimeType='application/pdf' and trashed=false", PDF_FIELDS)).flatMap((f) => { const dir = dirs.get(f.parents?.[0] ?? ""); return dir ? [asPdf(f, dir)] : []; });
  },
  async putPdf(path, data, ref) {
    const [dir, name] = path.split("/"), up = await upload(name, ref ? "" : await findOrCreateFolder(dir, await summaries()), data, "application/pdf", ref);
    if (!up.ok) throw new Error(`Google Drive ${up.status} ${await errorTag(up)}`);
    const res = await api(`${API}/files/${(await up.json()).id}?fields=${PDF_FIELDS}`);
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
    return asPdf(await res.json(), dir);
  },
  async getPdf(ref) {
    const res = await api(`${API}/files/${ref}?alt=media`); if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
    return res.blob();
  },
  books: async () => (await import("../notes/cloudPlaces")).drivePlace(),
  store: async () => { const m = await import("../sync/device"); return (await import("../sync/cloudStore")).driveStore(m.savedFolder); },
  async saveText(fileName, text) {
    const folder = await findOrCreateFolder("summaries", await findOrCreateFolder("Havruta"));
    const name = `${safeFileName(fileName)}.md`;
    const f = await findFile(name, folder);
    const res = await upload(name, folder, text, "text/markdown", f?.id);
    if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
  },
  async shareFile(file) {
    const folder = await findOrCreateFolder("shared", await findOrCreateFolder("Havruta"));
    const id = await uploadBinary(file, folder);
    // drive.file lets the app share files it created: "anyone with the link can view".
    const perm = await api(`${API}/files/${id}/permissions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: "reader", type: "anyone" }) });
    if (!perm.ok) throw new Error(`Google Drive ${perm.status} ${await errorTag(perm)}`);
    const meta = await (await api(`${API}/files/${id}?fields=webViewLink`)).json();
    return { name: file.name, url: meta.webViewLink ?? `https://drive.google.com/file/d/${id}/view`, size: file.size };
  },
};
