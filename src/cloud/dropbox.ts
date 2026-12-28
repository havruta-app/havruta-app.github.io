/**
 * Dropbox with OAuth 2 + PKCE from the browser (no app secret), "App folder" access:
 * the app sees only Apps/<app name>/ in the user's Dropbox.
 */
import { stopOr } from "../util/timeout";
import { getKV, setKV } from "../db/db";
import { errorTag } from "./errors";
import { parseJson } from "../lib/safe";
import { authorizeInPopup, pkcePair, redirectUri } from "./pkce";
import { secrets } from "./secrets";
import { CloudConflict, CloudNotConfigured, safeFileName, type CloudFile, type CloudPdf, type CloudProvider } from "./types";

const REFRESH = "cloud:dropbox:refresh";
const ACCOUNT = "cloud.dropbox.account";
let access: { token: string; exp: number } | null = null;

export async function dropboxAppKey(): Promise<string> {
  return (await getKV<string>("settings.dropboxAppKey", "")) || import.meta.env.VITE_DROPBOX_APP_KEY || "";
}

/** Dropbox-API-Arg is an HTTP header, so non-ASCII characters must be \u-escaped. */
export function apiArg(obj: unknown): string {
  return JSON.stringify(obj).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch("https://api.dropboxapi.com/oauth2/token", { method: "POST", body: new URLSearchParams(body) });
  if (!res.ok) throw new Error(`Dropbox auth ${res.status}`);
  return res.json() as Promise<{ access_token: string; expires_in: number; refresh_token?: string }>;
}

async function accessToken(): Promise<string> {
  if (access && access.exp > Date.now() + 60_000) return access.token;
  const refresh = await secrets.get(REFRESH);
  if (!refresh) throw new Error("NOT_SIGNED_IN");
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh, client_id: await dropboxAppKey() });
  access = { token: t.access_token, exp: Date.now() + t.expires_in * 1000 };
  return access.token;
}

export async function api(url: string, init: RequestInit) {
  return fetch(url, { ...init, signal: stopOr(init.signal, init.body instanceof Blob ? 30 * 60_000 : 120_000), headers: { ...(init.headers ?? {}), authorization: `Bearer ${await accessToken()}` } });
}

async function isConflict(res: Response) {
  if (res.status !== 409) return false;
  const text = await res.clone().text();
  return text.includes("conflict");
}

interface DropFile { ".tag"?: string; path_display: string; path_lower: string; rev: string; size: number; server_modified: string }
const asPdf = (f: DropFile): CloudPdf => ({ path: f.path_display.split("/").slice(2).join("/"), ref: f.path_lower, rev: f.rev, size: f.size, mod: Date.parse(f.server_modified) || 0 });

export const dropbox: CloudProvider = {
  id: "dropbox",
  name: "Dropbox",
  available: async () => !!(await dropboxAppKey()),
  async connected() { return (await secrets.get(REFRESH)) ? getKV<string>(ACCOUNT, "Dropbox") : null; },
  async connect() {
    const clientId = await dropboxAppKey();
    if (!clientId) throw new CloudNotConfigured("dropbox");
    const { verifier, challenge } = await pkcePair();
    const state = crypto.randomUUID();
    const url = new URL("https://www.dropbox.com/oauth2/authorize");
    Object.entries({ client_id: clientId, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", redirect_uri: redirectUri(), token_access_type: "offline", state })
      .forEach(([k, v]) => url.searchParams.set(k, v));
    const code = await authorizeInPopup(url, state);
    const t = await tokenRequest({ code, grant_type: "authorization_code", code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri() });
    if (!t.refresh_token) throw new Error("NO_REFRESH_TOKEN");
    await secrets.set(REFRESH, t.refresh_token);
    access = { token: t.access_token, exp: Date.now() + t.expires_in * 1000 };
    let label = "Dropbox";
    try {
      const me = await (await api("https://api.dropboxapi.com/2/users/get_current_account", { method: "POST" })).json();
      label = me.email || me.name?.display_name || label;
    } catch { /* label stays generic */ }
    await setKV(ACCOUNT, label);
    return label;
  },
  async disconnect() {
    try { await api("https://api.dropboxapi.com/2/auth/token/revoke", { method: "POST" }); } catch { /* already revoked */ }
    access = null;
    await secrets.remove(REFRESH);
  },
  async silentReady() {
    try { await accessToken(); return true; } catch { return false; }
  },
  async read<T>(name: string): Promise<CloudFile<T> | null> {
    const res = await api("https://content.dropboxapi.com/2/files/download", { method: "POST", headers: { "Dropbox-API-Arg": apiArg({ path: `/${name}` }) } });
    if (res.status === 409) return null; // path/not_found
    if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
    let rev = parseJson<{ rev?: string }>(res.headers.get("Dropbox-API-Result"), {}).rev;
    const data = (await res.json()) as T;
    if (!rev) {
      const meta = await (await api("https://api.dropboxapi.com/2/files/get_metadata", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: `/${name}` }) })).json();
      rev = meta.rev;
    }
    return { data, etag: rev ?? "" };
  },
  async write(name, data, etag) {
    const mode = etag ? { ".tag": "update", update: etag } : "overwrite";
    const res = await api("https://content.dropboxapi.com/2/files/upload", {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "Dropbox-API-Arg": apiArg({ path: `/${name}`, mode, mute: true }) },
      body: JSON.stringify(data),
    });
    if (await isConflict(res)) throw new CloudConflict();
    if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
  },
  async remove(name) {
    const res = await api("https://api.dropboxapi.com/2/files/delete_v2", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: `/${name}` }) });
    if (res.ok) return true;
    const why = await errorTag(res); if (res.status === 409 && /not_found/.test(why)) return false;
    throw new Error(`Dropbox ${res.status} ${why}`);
  },
  async putFile(name, data) {
    const res = await api("https://content.dropboxapi.com/2/files/upload", {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "Dropbox-API-Arg": apiArg({ path: `/files/${name}`, mode: "overwrite", mute: true }) },
      body: data,
    });
    if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
  },
  async getFile(name) {
    const res = await api("https://content.dropboxapi.com/2/files/download", { method: "POST", headers: { "Dropbox-API-Arg": apiArg({ path: `/files/${name}` }) } });
    if (res.status === 409) return null; // path/not_found
    if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
    return res.blob();
  },
  async removeFile(name) {
    await api("https://api.dropboxapi.com/2/files/delete_v2", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: `/files/${name}` }) });
  },
  async listPdfs() {
    const out: CloudPdf[] = [], ask = (where: string, body: object) => api(`https://api.dropboxapi.com/2/files/${where}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    let res = await ask("list_folder", { path: "/summaries", recursive: true, limit: 2000 }); if (res.status === 409) return []; // no such folder yet
    for (;;) {
      if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
      const j = await res.json() as { entries: DropFile[]; cursor: string; has_more: boolean };
      out.push(...j.entries.filter((f) => f[".tag"] === "file" && /\.pdf$/i.test(f.path_lower)).map(asPdf));
      if (!j.has_more) return out; res = await ask("list_folder/continue", { cursor: j.cursor });
    }
  },
  async putPdf(path, data, ref) {
    const res = await api("https://content.dropboxapi.com/2/files/upload", { method: "POST", headers: { "content-type": "application/octet-stream", "Dropbox-API-Arg": apiArg({ path: ref ?? `/summaries/${path}`, mode: "overwrite", mute: true }) }, body: data });
    if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
    return { ...asPdf(await res.json()), path };
  },
  async getPdf(ref) {
    const res = await api("https://content.dropboxapi.com/2/files/download", { method: "POST", headers: { "Dropbox-API-Arg": apiArg({ path: ref }) } });
    if (res.status === 409) return null;
    if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
    return res.blob();
  },
  books: async () => (await import("../notes/cloudPlaces")).dropboxPlace(),
  store: async () => (await import("../sync/cloudStore")).dropboxStore(),
  async saveText(fileName, text) {
    const res = await api("https://content.dropboxapi.com/2/files/upload", {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "Dropbox-API-Arg": apiArg({ path: `/summaries/${safeFileName(fileName)}.md`, mode: "overwrite", autorename: false, mute: true }) },
      body: new TextEncoder().encode(text),
    });
    if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
  },
  async shareFile(file) {
    const up = await api("https://content.dropboxapi.com/2/files/upload", {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "Dropbox-API-Arg": apiArg({ path: `/shared/${safeFileName(file.name)}`, mode: "add", autorename: true, mute: true }) },
      body: file,
    });
    if (!up.ok) throw new Error(`Dropbox ${up.status} ${await errorTag(up)}`);
    const path = (await up.json()).path_lower as string;
    let res = await api("https://api.dropboxapi.com/2/sharing/create_shared_link_with_settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path, settings: { requested_visibility: "public", audience: "public", access: "viewer" } }) });
    if ([400, 401, 403].includes(res.status) && /missing_scope|insufficient_scope|sharing\.write/.test(await res.clone().text())) throw new Error("DROPBOX_SHARING_SCOPE");
    if (res.status === 409) {
      // A link already exists for this path: Dropbox usually returns it in the error itself.
      const err = await res.clone().json().catch(() => null) as { error?: { shared_link_already_exists?: { metadata?: { url?: string } } } } | null;
      const existing = err?.error?.shared_link_already_exists?.metadata?.url;
      if (existing) return { name: file.name, url: existing, size: file.size };
      res = await api("https://api.dropboxapi.com/2/sharing/list_shared_links", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path, direct_only: true }) });
      if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
      return { name: file.name, url: (await res.json()).links[0].url, size: file.size };
    }
    if (!res.ok) throw new Error(`Dropbox ${res.status} ${await errorTag(res)}`);
    return { name: file.name, url: (await res.json()).url, size: file.size };
  },
};
