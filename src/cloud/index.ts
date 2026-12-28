import { isDemo } from "../demo/mode";
import { withTabLock } from "../sync/tabs";
/** Cloud registry + sync engine shared by every provider. */
import { db, getKV, setKV, type Attachment } from "../db/db";
import { contentMark, exportSnapshot, importSnapshot, snapshotHash, stable, validateSnapshot, type Snapshot } from "../db/snapshot";
import { vault, type VaultBlob } from "../crypto/vault";
import { adopt, owns, takeMissing } from "../crypto/vaultJoin";
import { cloudErrorKind } from "./errors";
import { onedrive } from "./onedrive";
import { gdrive } from "./gdrive";
import { dropbox } from "./dropbox";
import { folder } from "./folder";
import { keepCopy } from "../backup/copies";
import { captureLook, applySyncedLook } from "./look";
import { syncFiles, type FilesResult } from "./files";
import type { DiskState } from "../notes/mirror";
import type { PdfsState } from "./pdfs";
import { CloudConflict, MAX_SHARE_BYTES, type CloudFile, type CloudProvider, type ProviderId } from "./types";

export const PROVIDERS: CloudProvider[] = [gdrive, onedrive, dropbox, folder];
export const BACKUP = "havruta-backup.json";
export const VAULT = "havruta-vault.json";

export const providerById = (id: ProviderId | null | undefined) => PROVIDERS.find((p) => p.id === id) ?? null;
export async function activeProvider(): Promise<CloudProvider | null> { return providerById(await getKV<ProviderId | null>("cloud.active", null)); }
export async function setActiveProvider(id: ProviderId | null) { await setKV("cloud.active", id); }
const sharded = async (p: CloudProvider) => !!p.store && !isDemo() && (await vault.exists());
/** Is there anything of the student's in this cloud, from any device? */
export const hasVault = async (p: CloudProvider) => { await p.renew?.(); return (!!p.store && !!(await (await import("../sync/join")).cloudVault(p))) || !!(await p.read(VAULT)); };

export interface SyncResult { pulled: boolean; files?: FilesResult; /** The backup went through, the files did not. */ filesError?: unknown; pdfs?: PdfsState | null; pdfsError?: unknown; books?: DiskState | null; booksError?: unknown; /** Keys and grades there belong to another code, and were left alone. */ foreign?: boolean }

export interface SyncOptions {
  /** The student chose to give up the other device's keys and put this device's in their place. */
  replace?: boolean;
}

/** Pull remote, merge (field-level LWW), push guarded by the remote version; retry on conflict. */
export async function syncNow(p: CloudProvider, o: SyncOptions = {}): Promise<SyncResult> {
  await p.renew?.(); // first of all: a window opens only right after the click
  // A cloud that can hold shards syncs one shard at a time (sync/run.ts). A linked folder, or a device with no code, keeps one backup file.
  if (await sharded(p)) return (await import("../sync/run")).syncV2(p, o);
  // One tab at a time: two tabs merging and uploading together would race on the same backup file.
  return (await withTabLock("havruta-cloud-sync", () => syncLocked(p, o), { wait: true }))!;
}

/** Set when the keys in the cloud belong to a vault with another code: which provider. */
export const FOREIGN = "cloud.foreign";
export const PENDING = "cloud.pendingRestore";

const DAMAGED = "cloud.damagedAt", SENT = "cloud.sent";
const same = (a: VaultBlob, b: VaultBlob) => stable(a) === stable(b);
/**
 * The two files in the cloud. One that can't be read may still be on its way there (another device is writing it), so the
 * first time only says so. Still unreadable at the next sync: this device writes a good one over it.
 */
export async function readBoth(p: CloudProvider): Promise<{ remote: CloudFile<Snapshot> | null; theirs: CloudFile<VaultBlob> | null }> {
  let damaged: unknown = null;
  const damage = (e: unknown) => { if (cloudErrorKind(e) !== "corrupt") throw e; damaged = e; return null; };
  const remote = await p.read<Snapshot>(BACKUP).then(async (r) => { if (r) await validateSnapshot(r.data); return r; }).catch(damage);
  const theirs = await p.read<VaultBlob>(VAULT).catch(damage);
  if (!damaged) { await setKV(DAMAGED, null); return { remote, theirs }; }
  const since = await getKV<string | null>(DAMAGED, null), [who, at] = (since ?? "|0").split("|");
  if (who === p.id && Date.now() - Number(at) >= 60_000) { await setKV(DAMAGED, null); return { remote, theirs }; }
  if (who !== p.id) await setKV(DAMAGED, `${p.id}|${Date.now()}`);
  throw damaged;
}

async function syncLocked(p: CloudProvider, o: SyncOptions = {}, attempt = 0): Promise<SyncResult> {
  await captureLook();
  const { remote, theirs } = await readBoth(p);
  // Keys and grades made with another code can't be opened here. They are left exactly as they are: writing ours over them
  // would destroy the only copy of the other device's. Everything else still merges both ways.
  const sealed = remote?.data.sealedGrades;
  const foreign = !o.replace && !!theirs && (await vault.exists())
    && (!(await owns(theirs.data)) || (!!sealed && vault.isUnlocked() && (await vault.openJSON(sealed)) === null));
  if (remote) {
    // A local copy from before merging another device's backup (device-local, never uploaded).
    await keepCopy();
    await importSnapshot(remote.data);
  }
  if (theirs && !foreign && !o.replace) {
    // An institution the other device connected: its key comes along, so it works here too.
    const accounts = await db.accounts.toArray(), taken = await takeMissing(theirs.data, accounts.map((a) => a.tokenRef).filter(Boolean));
    for (const a of accounts) if (taken.includes(a.tokenRef) && a.status === "expired") await db.accounts.update(a.id, { status: "ok" });
  }
  const mine = await exportSnapshot();
  if (sealed && !o.replace && (foreign || !vault.isUnlocked())) { mine.sealedGrades = sealed; mine.sha256 = await snapshotHash(mine); }
  // Nothing new here, and the cloud still has exactly what this device wrote: no need to send it all again.
  const mark = await contentMark(mine), sent = await getKV<{ id: string; sha?: string; mark: string } | null>(SENT, null);
  if (o.replace || !remote || !remote.data.sha256 || sent?.id !== p.id || sent.sha !== remote.data.sha256 || sent.mark !== mark) {
    try {
      await p.write(BACKUP, mine, remote?.etag);
    } catch (e) {
      if (e instanceof CloudConflict && attempt < 2) return syncLocked(p, o, attempt + 1);
      throw e;
    }
    await setKV(SENT, { id: p.id, sha: mine.sha256, mark });
  }
  const blob = await vault.exportBlob();
  if (blob && !foreign && (await getKV<boolean>("settings.syncVault", true)) && !(theirs && same(theirs.data, blob))) await p.write(VAULT, blob);
  await setKV(FOREIGN, foreign ? p.id : null);
  await setKV(PENDING, null);
  await setKV("cloud.lastSync", Date.now());
  await setKV("cloud.lastError", null);
  if (remote) await applySyncedLook().catch((e) => console.warn("look", e));
  const out: SyncResult = { pulled: !!remote, foreign };
  try { out.files = await syncFiles(p); } catch (e) { out.filesError = e; console.warn("files sync failed", e); }
  const books = !!p.books && (await getKV<boolean>("settings.syncBooks", false));
  if (books) try { out.books = await (await import("../notes/cloudBooks")).syncBooks(p); } catch (e) { out.booksError = e; console.warn("books sync failed", e); }
  else if (await getKV<boolean>("settings.syncPdfs", false)) try { out.pdfs = await (await import("./pdfs")).syncPdfs(p); } catch (e) { out.pdfsError = e; console.warn("pdf sync failed", e); }
  return out;
}

/** On a device with no code yet: take the vault from the cloud; it then opens with the other device's code. False: nothing there. */
export async function restoreVault(p: CloudProvider): Promise<boolean> {
  await p.renew?.(); if (await vault.exists()) throw new Error("VAULT_EXISTS"); // adoptVault joins the two instead of replacing one
  if (!(p.store && (await (await import("../sync/join")).takeVault(p)))) {
    const remote = await p.read<VaultBlob>(VAULT);
    if (!remote) return false;
    await vault.importBlob(remote.data);
  }
  // Only keys came so far. The courses, groups and grades follow once it is opened (see finishRestore), also after a reload.
  await setKV(PENDING, p.id);
  return true;
}
/** Right after unlocking: bring the rest, when it needs no window. Otherwise the home screen offers one click (pausedCloud). */
export async function finishRestore() {
  const p = isDemo() ? null : providerById(await getKV<ProviderId | null>(PENDING, null));
  if (p && vault.isUnlocked() && (await p.silentReady())) await syncNow(p).catch((e) => console.warn("restore sync", e));
}
/** The vault opened with "I forgot my code, start over": what was waiting for the old one no longer applies. */
export const forgetRestore = () => setKV(PENDING, null);

/** This device already has a code: join the vault in the cloud with that device's code, and sync. False: nothing there. Throws BAD_PIN. */
export async function adoptVault(p: CloudProvider, pin: string): Promise<boolean> {
  await p.renew?.();
  if (!(p.store && (await (await import("../sync/join")).joinVault(p, pin)))) {
    const remote = await p.read<VaultBlob>(VAULT);
    if (!remote) return false;
    await adopt(remote.data, pin);
  }
  await syncNow(p);
  return true;
}

/** Nothing of ours in the account they picked: let go of it, so the next try can pick another one. */
export async function wrongAccount(p: CloudProvider) {
  await p.disconnect();
  await setActiveProvider(null);
}

/** Share a file through the active cloud for a post. Throws NO_CLOUD, NO_SHARE or TOO_BIG. */
export async function shareToCloud(file: File): Promise<Attachment> {
  if (file.size > MAX_SHARE_BYTES) throw new Error("TOO_BIG");
  const p = await activeProvider();
  if (!p || !(await p.connected())) throw new Error("NO_CLOUD");
  if (!p.shareFile) throw new Error("NO_SHARE");
  await p.renew?.();
  await (await import("../sync/device")).mayWrite();
  return p.shareFile(file);
}

export async function saveToCloud(fileName: string, text: string): Promise<string> {
  const p = await activeProvider();
  if (!p || !(await p.connected())) throw new Error("NO_CLOUD");
  await p.renew?.();
  await (await import("../sync/device")).mayWrite();
  await p.saveText(fileName, text);
  return p.name;
}

/** After something changed in the notebooks: the whole sync, so a note reaches the other devices together with its file. */
export async function booksSoon(): Promise<void> {
  if (isDemo() || !navigator.onLine || !(await getKV<boolean>("settings.syncBooks", false)) || !(await getKV<boolean>("settings.autoSync", true))) return;
  const p = await activeProvider(); if (!p?.books || !(await p.connected()) || !(await p.silentReady())) return;
  if (await sharded(p)) { if (vault.isUnlocked()) (await import("../sync/run")).booksSoon(); return; }
  await syncNow(p);
}
/** Right after a PDF was written on: only the PDFs, when it needs no window. */
export async function pdfsSoon(): Promise<void> {
  if (isDemo() || !navigator.onLine || !(await getKV<boolean>("settings.syncPdfs", false)) || (await getKV<boolean>("settings.syncBooks", false))) return;
  const p = await activeProvider(); if (!p || !(await p.connected()) || !(await p.silentReady())) return;
  if (await sharded(p)) { if (vault.isUnlocked()) (await import("../sync/run")).booksSoon(); return; }
  await withTabLock("havruta-cloud-sync", async () => (await import("./pdfs")).syncPdfs(p), { wait: true });
}

let timer: ReturnType<typeof setInterval> | undefined, stopLive: (() => void) | undefined;
/** Background sync: soon after the app is unlocked, then every 10 minutes. Only when it needs no window or prompt. */
export function startAutoSync(everyMs = 10 * 60_000) {
  if (isDemo()) return;
  clearInterval(timer);
  // Between devices: watched and synced as things change, from the moment the vault is open.
  const live = () => void activeProvider().then(async (p) => { if (p && vault.isUnlocked() && (await sharded(p))) (await import("../sync/run")).start(); }).catch((e) => console.warn("sync start", e));
  stopLive?.(); stopLive = vault.subscribe(live); live();
  let last = 0;
  timer = setInterval(async () => {
    if (!vault.isUnlocked() || !navigator.onLine || Date.now() - last < everyMs) return;
    const p = await activeProvider();
    if (!p || (await sharded(p)) || !(await getKV<boolean>("settings.autoSync", true)) || !(await p.connected()) || !(await p.silentReady())) return;
    last = Date.now();
    try { await withTabLock("havruta-cloud-sync", () => syncLocked(p), { wait: false }); } catch (e) {
      console.warn("auto-sync failed", e);
      await setKV("cloud.lastError", `${p.id}|${e instanceof Error ? e.message : String(e)}`);
    }
  }, Math.min(everyMs, 30_000));
}

/** Google gives a page access for about an hour and then wants a click; a folder asks again after the browser closes. */
export const PAUSED_AFTER = 24 * 3600_000;
export async function pausedCloud(now = Date.now()): Promise<{ provider: CloudProvider; last: number; pending?: boolean } | null> {
  if (isDemo()) return null;
  const waiting = providerById(await getKV<ProviderId | null>(PENDING, null));
  if (waiting && !(await waiting.silentReady())) return { provider: waiting, last: 0, pending: true };
  const p = await activeProvider();
  if (!p || !(await getKV<boolean>("settings.autoSync", true))) return null;
  const last = await getKV<number>("cloud.lastSync", 0);
  if (!last || now - last < PAUSED_AFTER || now < (await getKV<number>("cloud.nudgeUntil", 0))) return null;
  if (!(await p.connected()) || (await p.silentReady())) return null;
  return { provider: p, last };
}

export { CloudConflict };
export type { CloudProvider, ProviderId };
