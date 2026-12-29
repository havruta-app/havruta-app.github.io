/**
 * Google Drive with Google Identity Services (token model, no client secret).
 * Scope drive.file: the app sees only files it created itself, in a visible "Havruta" folder.
 */
import { stopOr } from "../util/timeout";
import { parseJson } from "../lib/safe";
import { secrets } from "./secrets";
import { db, getKV, setKV } from "../db/db";
import { errorTag } from "./errors";
import { CloudConflict, CloudNotConfigured, safeFileName, type CloudFile, type CloudProvider } from "./types";

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const ACCOUNT = "cloud.gdrive.account";
const FOLDER_MIME = "application/vnd.google-apps.folder";
interface Access { token: string; exp: number; /** What it allows; Drive when missing. */ scope?: string }
let access: Access | null = null;
/**
 * Google opens a window for every new access, about once an hour, and offers no way around it without a server. So the
 * hour is used in full: the access is kept in the vault (sealed, this device only) and a refresh does not ask again.
 */
const KEPT = "device:gdrive-access";
const fresh = (a: Access | null): a is Access => !!a && typeof a.token === "string" && a.exp > Date.now() + 60_000;
async function current(): Promise<Access | null> {
  if (!access) {
    const kept = parseJson<Access | null>(await secrets.get(KEPT).catch(() => null), null);
    access ??= fresh(kept) ? kept : null; // a sign-in that finished meanwhile wins
  }
  return fresh(access) ? access : null;
}
/** Google refused it before its time (the permission was taken back): the next click asks again. */
export async function forget() { access = null; await secrets.remove(KEPT).catch(() => {}); }

interface TokenResponse { access_token?: string; expires_in?: number; error?: string; /** What was really allowed. */ scope?: string }
interface GisWindow { google?: { accounts: { oauth2: {
  initTokenClient(cfg: { client_id: string; scope: string; callback: (r: TokenResponse) => void; login_hint?: string; error_callback?: (e: { type: string }) => void }): { requestAccessToken(o?: { prompt?: string }): void };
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

/** Needs a click when no valid token is cached (Google opens a small window). */
async function requestToken(): Promise<string> {
  const r = await googleToken(DRIVE_SCOPE);
  await keep(r);
  return r.token;
}
async function keep(r: Access) {
  access = { token: r.token, exp: r.exp, scope: r.scope };
  await secrets.set(KEPT, JSON.stringify(access)).catch(() => {}); // then it lasts until the page closes
}

/** A Google access token for these scopes. Opens Google's small window, unless the access at hand already allows them. */
export async function googleToken(scope: string, prompt: "" | "select_account" = ""): Promise<{ token: string; exp: number; scope: string }> {
  const clientId = await googleClientId();
  if (!clientId) throw new CloudNotConfigured("gdrive");
  if (!prompt) {
    const a = await current(), has = (a?.scope ?? DRIVE_SCOPE).split(" ");
    if (a && scope.split(" ").every((s) => has.includes(s))) return { token: a.token, exp: a.exp, scope: a.scope ?? DRIVE_SCOPE };
  }
  // The account in use, so Google does not stop to ask which one.
  const account = prompt ? "" : (await getKV<string | null>(ACCOUNT, null)) ?? "";
  await loadGis();
  return new Promise((resolve, reject) => {
    gis()!.initTokenClient({
      client_id: clientId,
      scope,
      ...(account.includes("@") ? { login_hint: account } : {}),
      callback: (r) => {
        if (!r.access_token) return reject(new Error(r.error ?? "GOOGLE_AUTH_FAILED"));
        resolve({ token: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000, scope: r.scope ?? scope });
      },
      error_callback: (e) => reject(new Error(e.type === "popup_closed" ? "CANCELLED" : e.type)),
    }).requestAccessToken({ prompt });
  });
}

/** Folder ids belong to one account. */
const forgetFolders = () => db.kv.where("key").startsWith("cloud.gdrive.folder.").delete();

/** Signed in: remember this access for the next hour, and whose Drive it is. */
export async function adoptToken(r: Access): Promise<string> {
  await keep(r);
  let label = "Google Drive";
  try {
    const me = await (await api(`${API}/about?fields=user(emailAddress,displayName)`)).json();
    label = me.user?.emailAddress || me.user?.displayName || label;
  } catch { /* keep generic label */ }
  if (label !== (await getKV<string | null>(ACCOUNT, null))) await forgetFolders();
  await setKV(ACCOUNT, label);
  return label;
}

/** Google's script, fetched when a click is about to come: a window opened long after the click would be blocked. */
export const warmGoogle = () => { void googleClientId().then((id) => (id ? loadGis() : undefined)).catch(() => {}); };

async function token(): Promise<string> {
  return (await current())?.token ?? requestToken();
}

async function api(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, signal: stopOr(init.signal, init.body instanceof Blob ? 30 * 60_000 : 120_000), headers: { ...(init.headers ?? {}), authorization: `Bearer ${await token()}` } });
  if (res.status === 401) await forget();
  return res;
}

const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

/** One look per folder at a time: two files uploaded together must not make two folders. */
const finding = new Map<string, Promise<string>>();
/** Folders seen in Drive since the page opened. One remembered from before may have been deleted there meanwhile. */
const seen = new Set<string>();
function findOrCreateFolder(name: string, parent?: string): Promise<string> {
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
  const res = await api(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id,version)&spaces=drive`);
  if (!res.ok) throw new Error(`Google Drive ${res.status} ${await errorTag(res)}`);
  return (await res.json()).files?.[0] ?? null;
}

async function upload(name: string, folder: string, body: string | Blob, mime: string, existingId?: string) {
  if (existingId) {
    return api(`${UPLOAD}/files/${existingId}?uploadType=media`, { method: "PATCH", headers: { "content-type": mime }, body });
  }
  const boundary = `havruta${crypto.randomUUID()}`;
  const multipart = new Blob([`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder] })}\r\n--${boundary}\r\ncontent-type: ${mime}\r\n\r\n`, body, `\r\n--${boundary}--`]);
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

export const gdrive: CloudProvider = {
  id: "gdrive",
  name: "Google Drive",
  available: async () => !!(await googleClientId()),
  async connected() { return getKV<string | null>(ACCOUNT, null); },
  async connect() {
    return adoptToken(await googleToken(DRIVE_SCOPE, "select_account"));
  },
  async disconnect() {
    const a = await current();
    if (a) { if (gis()) gis()!.revoke(a.token); else void fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(a.token)}`, { method: "POST" }).catch(() => {}); }
    await forget();
    await setKV(ACCOUNT, null);
    await forgetFolders();
  },
  // Google's token model has no refresh token in the browser: background sync only while a token is fresh.
  silentReady: async () => !!(await current()),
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
  async removeFile(name) {
    const f = await findFile(name, await findOrCreateFolder("files", await findOrCreateFolder("Havruta")));
    if (f) await api(`${API}/files/${f.id}`, { method: "DELETE" });
  },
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
