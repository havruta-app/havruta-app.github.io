import { isDemo } from "../demo/mode";
import { withTabLock } from "../sync/tabs";
/** Cloud registry + sync engine shared by every provider. */
import { getKV, setKV, type Attachment } from "../db/db";
import { exportSnapshot, importSnapshot, type Snapshot } from "../db/snapshot";
import { vault } from "../crypto/vault";
import { onedrive } from "./onedrive";
import { gdrive } from "./gdrive";
import { dropbox } from "./dropbox";
import { folder } from "./folder";
import { captureLook, applySyncedLook } from "./look";
import { syncFiles, type FilesResult } from "./files";
import { CloudConflict, MAX_SHARE_BYTES, type CloudProvider, type ProviderId } from "./types";

export const PROVIDERS: CloudProvider[] = [gdrive, onedrive, dropbox, folder];
export const BACKUP = "havruta-backup.json";
export const VAULT = "havruta-vault.json";

export const providerById = (id: ProviderId | null | undefined) => PROVIDERS.find((p) => p.id === id) ?? null;
export async function activeProvider(): Promise<CloudProvider | null> { return providerById(await getKV<ProviderId | null>("cloud.active", null)); }
export async function setActiveProvider(id: ProviderId | null) { await setKV("cloud.active", id); }

export interface SyncResult { pulled: boolean; files?: FilesResult; /** The backup went through, the files did not. */ filesError?: unknown }

/** Pull remote, merge (field-level LWW), push guarded by the remote version; retry on conflict. */
export async function syncNow(p: CloudProvider): Promise<SyncResult> {
  // One tab at a time: two tabs merging and uploading together would race on the same backup file.
  return (await withTabLock("havruta-cloud-sync", () => syncLocked(p), { wait: true }))!;
}

async function syncLocked(p: CloudProvider, attempt = 0): Promise<SyncResult> {
  await captureLook();
  const remote = await p.read<Snapshot>(BACKUP);
  if (remote) {
    // One automatic local copy before merging another device's backup (device-local, never uploaded).
    await setKV("backup.preMerge", await exportSnapshot());
    await importSnapshot(remote.data);
  }
  try {
    await p.write(BACKUP, await exportSnapshot(), remote?.etag);
  } catch (e) {
    if (e instanceof CloudConflict && attempt < 2) return syncLocked(p, attempt + 1);
    throw e;
  }
  const blob = await vault.exportBlob();
  if (blob && (await getKV<boolean>("settings.syncVault", true))) await p.write(VAULT, blob);
  await setKV("cloud.lastSync", Date.now());
  await setKV("cloud.lastError", null);
  if (remote) await applySyncedLook().catch((e) => console.warn("look", e));
  const out: SyncResult = { pulled: !!remote };
  try { out.files = await syncFiles(p); } catch (e) { out.filesError = e; console.warn("files sync failed", e); }
  return out;
}

/** Restore the encrypted vault on a new device; the user then unlocks with the same PIN. */
export async function restoreVault(p: CloudProvider): Promise<boolean> {
  const remote = await p.read<Parameters<typeof vault.importBlob>[0]>(VAULT);
  if (!remote) return false;
  await vault.importBlob(remote.data);
  // Only keys came so far. The courses, groups and grades follow once it is opened with its code.
  const off = vault.subscribe(() => { if (!vault.isUnlocked()) return; off(); void syncNow(p).catch((e) => console.warn("restore sync", e)); });
  return true;
}

/** Share a file through the active cloud for a post. Throws NO_CLOUD, NO_SHARE or TOO_BIG. */
export async function shareToCloud(file: File): Promise<Attachment> {
  if (file.size > MAX_SHARE_BYTES) throw new Error("TOO_BIG");
  const p = await activeProvider();
  if (!p || !(await p.connected())) throw new Error("NO_CLOUD");
  if (!p.shareFile) throw new Error("NO_SHARE");
  return p.shareFile(file);
}

export async function saveToCloud(fileName: string, text: string): Promise<string> {
  const p = await activeProvider();
  if (!p || !(await p.connected())) throw new Error("NO_CLOUD");
  await p.saveText(fileName, text);
  return p.name;
}

let timer: ReturnType<typeof setInterval> | undefined;
/** Background sync: soon after the app is unlocked, then every 10 minutes. Only when it needs no window or prompt. */
export function startAutoSync(everyMs = 10 * 60_000) {
  if (isDemo()) return;
  clearInterval(timer);
  let last = 0;
  timer = setInterval(async () => {
    if (!vault.isUnlocked() || !navigator.onLine || Date.now() - last < everyMs) return;
    const p = await activeProvider();
    if (!p || !(await getKV<boolean>("settings.autoSync", true)) || !(await p.connected()) || !(await p.silentReady())) return;
    last = Date.now();
    try { await withTabLock("havruta-cloud-sync", () => syncLocked(p), { wait: false }); } catch (e) {
      console.warn("auto-sync failed", e);
      await setKV("cloud.lastError", `${p.id}|${e instanceof Error ? e.message : String(e)}`);
    }
  }, Math.min(everyMs, 30_000));
}

/** Google gives a page access for about an hour and then wants a click; a folder asks again after the browser closes. */
export const PAUSED_AFTER = 24 * 3600_000;
export async function pausedCloud(now = Date.now()): Promise<{ provider: CloudProvider; last: number } | null> {
  if (isDemo()) return null;
  const p = await activeProvider();
  if (!p || !(await getKV<boolean>("settings.autoSync", true))) return null;
  const last = await getKV<number>("cloud.lastSync", 0);
  if (!last || now - last < PAUSED_AFTER || now < (await getKV<number>("cloud.nudgeUntil", 0))) return null;
  if (!(await p.connected()) || (await p.silentReady())) return null;
  return { provider: p, last };
}

export { CloudConflict };
export type { CloudProvider, ProviderId };
