/** OneDrive via Microsoft Graph + MSAL (auth code + PKCE). Data lives in the app folder (approot). */
import { stopOr, within } from "../util/timeout";
import type { PublicClientApplication } from "@azure/msal-browser";
import { errorTag } from "./errors";
import { getKV } from "../db/db";
import { CloudConflict, CloudNotConfigured, safeFileName, type CloudFile, type CloudPdf, type CloudProvider } from "./types";

const SCOPES = ["Files.ReadWrite.AppFolder", "User.Read"];
const GRAPH = "https://graph.microsoft.com/v1.0";
let pca: Promise<PublicClientApplication> | null = null;

/** Havruta's public Microsoft app ID (OneDrive and Outlook sign-in). Not a secret: it is sent to Microsoft on every sign-in. */
const HAVRUTA_MSAL_CLIENT_ID = "91f03c5f-a5e4-427f-b49e-b2f6cb6fb71c";

export async function msalClientId(): Promise<string> {
  return (await getKV<string>("settings.msalClientId", "")) || import.meta.env.VITE_MSAL_CLIENT_ID || HAVRUTA_MSAL_CLIENT_ID;
}

export function msalApp(): Promise<PublicClientApplication> {
  // Kept only once it is ready: a failed start (offline, or a file from before an update) is retried next time.
  pca ??= (async () => {
    const clientId = await msalClientId();
    if (!clientId) throw new CloudNotConfigured("onedrive");
    const msal = await import("@azure/msal-browser"); // loaded only when Microsoft sign-in is used
    const app = new msal.PublicClientApplication({
      auth: { clientId, authority: "https://login.microsoftonline.com/common", redirectUri: `${location.origin}${location.pathname}` },
      cache: { cacheLocation: "localStorage" },
    });
    await app.initialize();
    await app.handleRedirectPromise().catch(() => null);
    return app;
  })().catch((e) => { pca = null; throw e; });
  return pca;
}

async function token(interactive: boolean): Promise<string> {
  const a = await msalApp();
  const account = a.getAllAccounts()[0];
  if (!account) throw new Error("NOT_SIGNED_IN");
  try {
    return (await a.acquireTokenSilent({ scopes: SCOPES, account })).accessToken;
  } catch (e) {
    const { InteractionRequiredAuthError } = await import("@azure/msal-browser");
    if (interactive && e instanceof InteractionRequiredAuthError) return (await a.acquireTokenPopup({ scopes: SCOPES, account })).accessToken;
    throw e;
  }
}

export async function graph(path: string, init: RequestInit = {}) {
  return fetch(`${GRAPH}${path}`, { ...init, signal: stopOr(init.signal, init.body instanceof Blob ? 30 * 60_000 : 120_000), headers: { ...(init.headers ?? {}), authorization: `Bearer ${await token(true)}` } });
}

export interface Item { id: string; name: string; size: number; cTag?: string; eTag?: string; lastModifiedDateTime?: string; folder?: object; file?: { hashes?: { quickXorHash?: string } } }
const asPdf = (f: Item, dir: string): CloudPdf => ({ path: `${dir}/${f.name}`, ref: f.id, rev: f.file?.hashes?.quickXorHash ?? f.cTag ?? f.eTag ?? "", size: f.size, mod: Date.parse(f.lastModifiedDateTime ?? "") || 0 });
/** Above 4 MB Graph's docs ask for an upload session: one PUT to the address it gives (no token there). */
export async function send(at: string, data: Blob, clash: "replace" | "fail" = "replace"): Promise<Item> {
  let res: Response;
  if (data.size <= 4 * 1024 * 1024) res = await graph(`${at}/content${clash === "fail" ? "?@microsoft.graph.conflictBehavior=fail" : ""}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: data });
  else {
    const s = await graph(`${at}/createUploadSession`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": clash } }) });
    if (!s.ok) throw new Error(`OneDrive ${s.status} ${await errorTag(s)}`);
    res = await fetch((await s.json()).uploadUrl, { method: "PUT", headers: { "content-range": `bytes 0-${data.size - 1}/${data.size}` }, body: data });
  }
  if (!res.ok) throw new Error(`OneDrive ${res.status} ${await errorTag(res)}`);
  return res.json();
}
export async function children(at: string): Promise<Item[]> {
  const out: Item[] = []; let next = `${at}/children?$top=200`;
  while (next) {
    const res = await graph(next); if (res.status === 404) return out;
    if (!res.ok) throw new Error(`OneDrive ${res.status} ${await errorTag(res)}`);
    const j = await res.json(); out.push(...(j.value ?? [])); next = String(j["@odata.nextLink"] ?? "").replace(GRAPH, "");
  }
  return out;
}

export const onedrive: CloudProvider = {
  id: "onedrive",
  name: "OneDrive",
  available: async () => !!(await msalClientId()),
  async connected() {
    try { const acc = (await msalApp()).getAllAccounts()[0]; return acc ? acc.username || acc.name || "OneDrive" : null; } catch { return null; }
  },
  async connect() {
    const res = await (await msalApp()).loginPopup({ scopes: SCOPES, prompt: "select_account" });
    return res.account.username || res.account.name || "OneDrive";
  },
  async disconnect() {
    const a = await msalApp();
    const account = a.getAllAccounts()[0];
    // Forget the account in this app only; signing out of Microsoft everywhere is not ours to do.
    if (account) await a.clearCache({ account });
  },
  async silentReady() {
    try { await token(false); return true; } catch { return false; }
  },
  async read<T>(name: string): Promise<CloudFile<T> | null> {
    const meta = await graph(`/me/drive/special/approot:/${encodeURIComponent(name)}`);
    if (meta.status === 404) return null;
    if (!meta.ok) throw new Error(`OneDrive ${meta.status} ${await errorTag(meta)}`);
    const item = await meta.json();
    const res = await fetch(item["@microsoft.graph.downloadUrl"], { signal: within(120_000) });
    if (!res.ok) throw new Error(`OneDrive ${res.status} download`); // an error page is not a damaged backup
    return { data: (await res.json()) as T, etag: item.eTag as string };
  },
  async write(name, data, etag) {
    const res = await graph(`/me/drive/special/approot:/${encodeURIComponent(name)}:/content`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...(etag ? { "if-match": etag } : {}) },
      body: JSON.stringify(data),
    });
    if (res.status === 412) throw new CloudConflict();
    if (!res.ok) throw new Error(`OneDrive ${res.status} ${await errorTag(res)}`);
  },
  async remove(name) {
    const res = await graph(`/me/drive/special/approot:/${encodeURIComponent(name)}`, { method: "DELETE" });
    if (res.status === 404) return false; if (!res.ok) throw new Error(`OneDrive ${res.status} ${await errorTag(res)}`);
    return true;
  },
  async putFile(name, data) {
    await send(`/me/drive/special/approot:/files/${encodeURIComponent(name)}:`, data);
  },
  async getFile(name) {
    const meta = await graph(`/me/drive/special/approot:/files/${encodeURIComponent(name)}`);
    if (meta.status === 404) return null;
    if (!meta.ok) throw new Error(`OneDrive ${meta.status} ${await errorTag(meta)}`);
    const res = await fetch((await meta.json())["@microsoft.graph.downloadUrl"]);
    if (!res.ok) throw new Error(`OneDrive ${res.status}`);
    return res.blob();
  },
  async removeFile(name) { await graph(`/me/drive/special/approot:/files/${encodeURIComponent(name)}`, { method: "DELETE" }); },
  async listPdfs() {
    const out: CloudPdf[] = [];
    for (const d of await children("/me/drive/special/approot:/summaries:")) if (d.folder) out.push(...(await children(`/me/drive/items/${d.id}`)).filter((f) => f.file && /\.pdf$/i.test(f.name)).map((f) => asPdf(f, d.name)));
    return out;
  },
  async putPdf(path, data, ref) {
    const [dir, name] = path.split("/");
    return { ...asPdf(await send(ref ? `/me/drive/items/${ref}` : `/me/drive/special/approot:/summaries/${encodeURIComponent(dir)}/${encodeURIComponent(name)}:`, data), dir), path };
  },
  async getPdf(ref) {
    const meta = await graph(`/me/drive/items/${ref}`); if (meta.status === 404) return null;
    if (!meta.ok) throw new Error(`OneDrive ${meta.status} ${await errorTag(meta)}`);
    const res = await fetch((await meta.json())["@microsoft.graph.downloadUrl"], { signal: within(120_000) }); if (!res.ok) throw new Error(`OneDrive ${res.status}`);
    return res.blob();
  },
  books: async () => (await import("../notes/cloudPlaces")).onedrivePlace(),
  store: async () => (await import("../sync/cloudStore")).onedriveStore(),
  async saveText(fileName, text) {
    const res = await graph(`/me/drive/special/approot:/summaries/${encodeURIComponent(safeFileName(fileName))}.md:/content`, {
      method: "PUT", headers: { "content-type": "text/markdown" }, body: text,
    });
    if (!res.ok) throw new Error(`OneDrive ${res.status} ${await errorTag(res)}`);
  },
};

export function resetOneDrive() { pca = null; }
