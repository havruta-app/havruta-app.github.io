/**
 * Encrypted backup file on the user's own device, with no cloud at all.
 * The file is sealed with a backup password chosen at export (PBKDF2-SHA256 310k → AES-GCM-256),
 * so it can be restored on a new device whose vault is different. It holds the data snapshot and,
 * if chosen, the vault secrets (Moodle tokens, AI keys, Nostr key). The owner's admin key is never included.
 */
import { b64, deriveKey, open, seal, vault, type Sealed } from "../crypto/vault";
import { exportSnapshot, importSnapshot, validateSnapshot, type Snapshot } from "../db/snapshot";

export const FILE_KIND = "havruta-backup-v1";
const NEVER_EXPORT = /^admin-/;

export interface BackupFile { kind: typeof FILE_KIND; salt: string; iterations: number; sealed: Sealed; createdAt: number }
interface Inner { snapshot: Snapshot; secrets?: Record<string, string> }

export async function makeBackupFile(password: string, withSecrets: boolean, iterations = 310_000): Promise<BackupFile> {
  if (password.length < 8) throw new Error("WEAK_PASSWORD");
  const inner: Inner = { snapshot: await exportSnapshot() };
  if (withSecrets && vault.isUnlocked()) {
    inner.secrets = {};
    for (const name of await vault.list()) {
      if (NEVER_EXPORT.test(name)) continue;
      const v = await vault.get(name);
      if (v !== null) inner.secrets[name] = v;
    }
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt, iterations);
  return { kind: FILE_KIND, salt: b64.encode(salt), iterations, sealed: await seal(key, JSON.stringify(inner)), createdAt: Date.now() };
}

/** Throws NOT_A_BACKUP, BAD_PASSWORD, BACKUP_CORRUPT or BACKUP_NEWER; on any of these nothing local is changed. */
export async function restoreBackupFile(file: unknown, password: string): Promise<{ secrets: number }> {
  const f = file as Partial<BackupFile> | null;
  if (!f || f.kind !== FILE_KIND || !f.salt || !f.sealed || typeof f.iterations !== "number") throw new Error("NOT_A_BACKUP");
  let inner: Inner;
  try {
    const key = await deriveKey(password, b64.decode(f.salt) as Uint8Array<ArrayBuffer>, f.iterations);
    inner = JSON.parse(await open(key, f.sealed));
  } catch { throw new Error("BAD_PASSWORD"); }
  await validateSnapshot(inner.snapshot);
  await importSnapshot(inner.snapshot);
  let n = 0;
  if (inner.secrets && vault.isUnlocked()) {
    for (const [name, v] of Object.entries(inner.secrets)) {
      if (NEVER_EXPORT.test(name) || typeof v !== "string") continue;
      if ((await vault.get(name)) === null) { await vault.set(name, v); n++; }
    }
  }
  return { secrets: n };
}

export function downloadJSON(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
