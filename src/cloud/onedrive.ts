/** OneDrive via Microsoft Graph + MSAL (auth code + PKCE). Data lives in the app folder (approot). */
import { stopOr, within } from "../util/timeout";
import type { PublicClientApplication } from "@azure/msal-browser";
import { errorTag } from "./errors";
import { getKV } from "../db/db";
import { CloudConflict, CloudNotConfigured, safeFileName, type CloudFile, type CloudProvider } from "./types";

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

async function graph(path: string, init: RequestInit = {}) {
  return fetch(`${GRAPH}${path}`, { ...init, signal: stopOr(init.signal, init.body instanceof Blob ? 30 * 60_000 : 120_000), headers: { ...(init.headers ?? {}), authorization: `Bearer ${await token(true)}` } });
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
  async putFile(name, data) {
    // Above 4 MB Graph's docs ask for an upload session: one PUT to the address it gives (no token there).
    const at = `/me/drive/special/approot:/files/${encodeURIComponent(name)}:`;
    let res: Response;
    if (data.size <= 4 * 1024 * 1024) res = await graph(`${at}/content`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: data });
    else {
      const s = await graph(`${at}/createUploadSession`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }) });
      if (!s.ok) throw new Error(`OneDrive ${s.status} ${await errorTag(s)}`);
      res = await fetch((await s.json()).uploadUrl, { method: "PUT", headers: { "content-range": `bytes 0-${data.size - 1}/${data.size}` }, body: data });
    }
    if (!res.ok) throw new Error(`OneDrive ${res.status} ${await errorTag(res)}`);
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
  async saveText(fileName, text) {
    const res = await graph(`/me/drive/special/approot:/summaries/${encodeURIComponent(safeFileName(fileName))}.md:/content`, {
      method: "PUT", headers: { "content-type": "text/markdown" }, body: text,
    });
    if (!res.ok) throw new Error(`OneDrive ${res.status} ${await errorTag(res)}`);
  },
};

export function resetOneDrive() { pca = null; }
