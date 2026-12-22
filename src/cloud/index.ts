import { isDemo } from "../demo/mode";
import { withTabLock } from "../sync/tabs";
/** Cloud registry + sync engine shared by every provider. */
import { exportSnapshot, getKV, importSnapshot, setKV, type Attachment, type Snapshot } from "../db/db";
import { vault } from "../crypto/vault";
import { onedrive } from "./onedrive";
import { gdrive } from "./gdrive";
import { dropbox } from "./dropbox";
import { folder } from "./folder";
import { CloudConflict, MAX_SHARE_BYTES, type CloudProvider, type ProviderId } from "./types";

export const PROVIDERS: CloudProvider[] = [gdrive, onedrive, dropbox, folder];
export const BACKUP = "havruta-backup.json";
export const VAULT = "havruta-vault.json";

export const providerById = (id: ProviderId | null | undefined) => PROVIDERS.find((p) => p.id === id) ?? null;
export async function activeProvider(): Promise<CloudProvider | null> { return providerById(await getKV<ProviderId | null>("cloud.active", null)); }
export async function setActiveProvider(id: ProviderId | null) { await setKV("cloud.active", id); }

/** Pull remote, merge (field-level LWW), push guarded by the remote version; retry on conflict. */
export async function syncNow(p: CloudProvider): Promise<{ pulled: boolean }> {
  // One tab at a time: two tabs merging and uploading together would race on the same backup file.
  return (await withTabLock("havruta-cloud-sync", () => syncLocked(p), { wait: true }))!;
}

async function syncLocked(p: CloudProvider, attempt = 0): Promise<{ pulled: boolean }> {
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
  return { pulled: !!remote };
}

/** Restore the encrypted vault on a new device; the user then unlocks with the same PIN. */
export async function restoreVault(p: CloudProvider): Promise<boolean> {
  const remote = await p.read<Parameters<typeof vault.importBlob>[0]>(VAULT);
  if (!remote) return false;
  await vault.importBlob(remote.data);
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
/** Background sync every 10 minutes, only when it needs no window or prompt. */
export function startAutoSync(everyMs = 10 * 60_000) {
  if (isDemo()) return;
  clearInterval(timer);
  timer = setInterval(async () => {
    if (!vault.isUnlocked() || !navigator.onLine) return;
    const p = await activeProvider();
    if (!p || !(await getKV<boolean>("settings.autoSync", true)) || !(await p.connected()) || !(await p.silentReady())) return;
    try { await withTabLock("havruta-cloud-sync", () => syncLocked(p), { wait: false }); } catch (e) {
      console.warn("auto-sync failed", e);
      await setKV("cloud.lastError", `${p.id}|${e instanceof Error ? e.message : String(e)}`);
    }
  }, everyMs);
}

export { CloudConflict };
export type { CloudProvider, ProviderId };
