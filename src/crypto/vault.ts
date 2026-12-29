/**
 * Zero-knowledge local vault: PBKDF2(SHA-256, 310k) wraps a random AES-GCM-256 data key.
 * Secrets (Moodle tokens, AI API keys) are stored only as encrypted blobs.
 * The data key lives in memory while unlocked and is never stored in readable form. If the student chose "remember on
 * this device", it is also kept encrypted with a key the browser holds and never hands out (see "remember" below).
 */
import { db, getKV, setKV } from "../db/db";

const ITERATIONS = 310_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const b64 = {
  encode(buf: ArrayBuffer | Uint8Array): string {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  },
  decode(s: string): Uint8Array<ArrayBuffer> {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

export async function deriveKey(pin: string, salt: Uint8Array<ArrayBuffer>, iterations = ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export interface Sealed { iv: string; ct: string }

export async function seal(key: CryptoKey, plaintext: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plaintext));
  return { iv: b64.encode(iv), ct: b64.encode(ct) };
}

export async function open(key: CryptoKey, s: Sealed): Promise<string> {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64.decode(s.iv) }, key, b64.decode(s.ct));
  return dec.decode(pt);
}

/**
 * v2 (current): a random data key encrypts the secrets. It is stored wrapped twice: with a key derived from the
 * PIN, and optionally with a key derived from a one-time recovery key, so either can open the vault.
 * v1 (legacy): the PIN-derived key encrypted the secrets directly; it is upgraded to v2 on the next unlock.
 */
interface Wrapped { salt: string; iterations: number; wrapped: Sealed }
/** `id`: the first salt, kept when the salt changes, so two copies of one vault can be recognised. */
export interface VaultMeta { v?: 2; id?: string; salt: string; iterations: number; check?: Sealed; wrapped?: Sealed; recovery?: Wrapped }
export interface VaultBlob { meta: VaultMeta; secrets: Record<string, Sealed> }

let sessionKey: CryptoKey | null = null;
let sessionRaw: Uint8Array<ArrayBuffer> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

const importDataKey = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

async function wrapWithSecret(secret: string, dataKey: Uint8Array<ArrayBuffer>): Promise<Wrapped> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const k = await deriveKey(secret, salt);
  return { salt: b64.encode(salt), iterations: ITERATIONS, wrapped: await seal(k, b64.encode(dataKey)) };
}

async function unwrapWithSecret(secret: string, w: { salt: string; iterations: number; wrapped: Sealed }): Promise<Uint8Array<ArrayBuffer> | null> {
  try { return b64.decode(await open(await deriveKey(secret, b64.decode(w.salt), w.iterations), w.wrapped)); } catch { return null; }
}

async function startSession(raw: Uint8Array<ArrayBuffer>) {
  sessionKey = await importDataKey(raw);
  sessionRaw = raw;
  notify();
}

/**
 * "Remember on this device": the data key, sealed with a non-extractable key that only this browser profile can use, so
 * a reload opens without the code. "vault.device" never goes into a backup (isDeviceLocalKey). The flag in localStorage
 * is what counts: locking clears it at once, even if the page closes before the database is written.
 */
const DEVICE = "vault.device";
interface DeviceKey { id: string; key: CryptoKey; sealed: Sealed }
const vaultId = (m: VaultMeta) => m.id ?? m.salt;
const flagName = () => `havruta.remember.${db.name}`;
const flag = () => { try { return localStorage.getItem(flagName()); } catch { return null; } };
const setFlag = (v: "on" | "locked" | null) => { try { if (v) localStorage.setItem(flagName(), v); else localStorage.removeItem(flagName()); } catch { /* storage is blocked: nothing is remembered */ } };
/** An office or public computer (sync/office.ts) always asks for the code. */
const shared = async () => !!(await db.syncMeta.get("officeMode"))?.value;
/** The code is needed again. `v` "locked" keeps the choice itself, so the box comes ticked next time. */
function dropDevice(v: "locked" | null) {
  if (v && !flag()) return;
  setFlag(v);
  void db.kv.delete(DEVICE).catch(() => {});
}

/** Recovery keys: 25 characters from an alphabet without look-alikes (O/0, I/1), shown in groups of five. */
const RK_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const normaliseRecoveryKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
function newRecoveryKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(25));
  const chars = [...bytes].map((b) => RK_ALPHABET[b % RK_ALPHABET.length]).join("");
  return chars.match(/.{5}/g)!.join("-");
}

/** Legacy v1: check the PIN, then move every secret under a new data key. */
async function upgradeV1(pin: string, { meta, secrets }: VaultBlob): Promise<{ raw: Uint8Array<ArrayBuffer>; blob: VaultBlob }> {
  const pinKey = await deriveKey(pin, b64.decode(meta.salt), meta.iterations);
  try {
    if (!meta.check || (await open(pinKey, meta.check)) !== "havruta-ok") throw new Error();
  } catch {
    throw new Error("BAD_PIN");
  }
  const raw = crypto.getRandomValues(new Uint8Array(32)), dataKey = await importDataKey(raw), moved: Record<string, Sealed> = {};
  for (const [name, sealed] of Object.entries(secrets)) moved[name] = await seal(dataKey, await open(pinKey, sealed));
  const w = await wrapWithSecret(pin, raw);
  return { raw, blob: { meta: { v: 2, id: meta.id ?? meta.salt, salt: w.salt, iterations: w.iterations, wrapped: w.wrapped }, secrets: moved } };
}

/** Reads, changes and writes the secrets in one step, so two changes at once (also from two tabs) never undo each other. */
export function editSecrets(change: (s: Record<string, Sealed>) => void): Promise<Record<string, Sealed>> {
  return db.transaction("rw", db.kv, async () => {
    const secrets = { ...(await getKV<Record<string, Sealed>>("vault.secrets", {})) };
    change(secrets);
    await setKV("vault.secrets", secrets);
    return secrets;
  });
}

export const isDeviceOnlySecret = (name: string) => /^admin-/.test(name);

export const vault = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  isUnlocked: () => sessionKey !== null,
  async exists() { return (await getKV<VaultMeta | null>("vault.meta", null)) !== null; },
  async hasRecovery() { return !!(await getKV<VaultMeta | null>("vault.meta", null))?.recovery; },

  async create(pin: string) {
    if (pin.length < 6) throw new Error("PIN_TOO_SHORT");
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const w = await wrapWithSecret(pin, raw);
    await setKV("vault.meta", { v: 2, salt: w.salt, iterations: w.iterations, wrapped: w.wrapped } satisfies VaultMeta);
    await setKV("vault.secrets", {});
    await startSession(raw);
  },

  async unlock(pin: string) {
    const meta = await getKV<VaultMeta | null>("vault.meta", null);
    if (!meta) throw new Error("NO_VAULT");
    if (meta.v === 2 && meta.wrapped) {
      const raw = await unwrapWithSecret(pin, { salt: meta.salt, iterations: meta.iterations, wrapped: meta.wrapped });
      if (!raw) throw new Error("BAD_PIN");
      return startSession(raw);
    }
    const up = await upgradeV1(pin, { meta, secrets: await getKV<Record<string, Sealed>>("vault.secrets", {}) });
    await setKV("vault.secrets", up.blob.secrets);
    await setKV("vault.meta", up.blob.meta);
    await startSession(up.raw);
  },

  /** Make (or replace) the one-time recovery key. Returns it once; it is never stored in readable form. */
  async createRecoveryKey(): Promise<string> {
    if (!sessionRaw) throw new Error("LOCKED");
    const meta = await getKV<VaultMeta | null>("vault.meta", null);
    if (!meta) throw new Error("NO_VAULT");
    const code = newRecoveryKey();
    await setKV("vault.meta", { ...meta, recovery: await wrapWithSecret(normaliseRecoveryKey(code), sessionRaw) });
    return code;
  },

  /** Open the vault with the recovery key and choose a new PIN. Everything inside stays as it was. */
  async recover(recoveryKey: string, newPin: string) {
    if (newPin.length < 6) throw new Error("PIN_TOO_SHORT");
    const meta = await getKV<VaultMeta | null>("vault.meta", null);
    if (!meta?.recovery) throw new Error("NO_RECOVERY");
    const raw = await unwrapWithSecret(normaliseRecoveryKey(recoveryKey), meta.recovery);
    if (!raw) throw new Error("BAD_RECOVERY");
    const w = await wrapWithSecret(newPin, raw);
    await setKV("vault.meta", { ...meta, id: meta.id ?? meta.salt, v: 2, salt: w.salt, iterations: w.iterations, wrapped: w.wrapped, check: undefined });
    await startSession(raw);
  },

  lock() { dropDevice("locked"); sessionKey = null; sessionRaw = null; notify(); },

  /** Opens by itself on this device now. */
  remembered: () => flag() === "on",
  /** Chose it before; a lock since then asks for the code once. */
  wantsRemember: () => flag() !== null,

  /** Needs the vault open. False when this browser can't keep such a key (some private windows). */
  async remember(on: boolean): Promise<boolean> {
    if (!on) { dropDevice(null); return true; }
    const meta = await getKV<VaultMeta | null>("vault.meta", null);
    if (!sessionRaw || !meta) throw new Error("LOCKED");
    if (await shared()) { dropDevice(null); return false; }
    const raw = sessionRaw;
    try {
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await setKV(DEVICE, { id: vaultId(meta), key, sealed: await seal(key, b64.encode(raw)) } satisfies DeviceKey);
      if (sessionRaw !== raw) { dropDevice("locked"); return false; } // locked meanwhile
      setFlag("on");
      return flag() === "on";
    } catch { dropDevice(null); return false; }
  },

  /** At start: opens a remembered vault. Anything unexpected just leaves the lock screen. */
  async resume(): Promise<boolean> {
    if (sessionKey || flag() !== "on") return !!sessionKey;
    try {
      const [meta, d] = await Promise.all([getKV<VaultMeta | null>("vault.meta", null), getKV<DeviceKey | null>(DEVICE, null)]);
      if (!meta || !d || d.id !== vaultId(meta) || (await shared())) { dropDevice(null); return false; }
      const raw = b64.decode(await open(d.key, d.sealed));
      // The code may have been replaced just before the page closed: a key that no longer fits must not open anything.
      const one = Object.values(await getKV<Record<string, Sealed>>("vault.secrets", {}))[0];
      if (one) await open(await importDataKey(raw), one);
      if (flag() !== "on") return false; // locked in another tab while this one was opening
      await startSession(raw);
      return true;
    } catch { dropDevice("locked"); return false; }
  },

  async set(name: string, value: string) {
    if (!sessionKey) throw new Error("LOCKED");
    const sealed = await seal(sessionKey, value);
    await editSecrets((s) => { s[name] = sealed; });
  },

  /** For a secret made here once (an identity): when two places make it at the same moment, both get the same one. */
  async setOnce(name: string, value: string): Promise<string> {
    if (!sessionKey) throw new Error("LOCKED");
    const sealed = await seal(sessionKey, value), kept = (await editSecrets((s) => { s[name] ??= sealed; }))[name];
    return kept === sealed ? value : open(sessionKey, kept);
  },

  async get(name: string): Promise<string | null> {
    if (!sessionKey) throw new Error("LOCKED");
    const secrets = await getKV<Record<string, Sealed>>("vault.secrets", {});
    return secrets[name] ? open(sessionKey, secrets[name]) : null;
  },

  async remove(name: string) {
    await editSecrets((s) => { delete s[name]; });
  },

  async list(): Promise<string[]> {
    return Object.keys(await getKV<Record<string, Sealed>>("vault.secrets", {}));
  },

  /** Encrypt any JSON with the session key (used for grades in cloud backups). */
  async sealJSON(value: unknown): Promise<Sealed> {
    if (!sessionKey) throw new Error("LOCKED");
    return seal(sessionKey, JSON.stringify(value));
  },

  /** Returns null when this vault's key cannot open it (another vault, or locked). */
  async openJSON<T>(s: Sealed): Promise<T | null> {
    if (!sessionKey) return null;
    try { return JSON.parse(await open(sessionKey, s)) as T; } catch { return null; }
  },

  /** Encrypted blob safe to upload to OneDrive (zero-knowledge: useless without the PIN). */
  async exportBlob(): Promise<VaultBlob | null> {
    const meta = await getKV<VaultMeta | null>("vault.meta", null);
    if (!meta) return null;
    // The owner's admin key (admin-*) never leaves this device: not in cloud backups, exports or pairing.
    const all = await getKV<Record<string, Sealed>>("vault.secrets", {});
    return { meta, secrets: Object.fromEntries(Object.entries(all).filter(([k]) => !isDeviceOnlySecret(k))) };
  },

  async importBlob(blob: VaultBlob) {
    await setKV("vault.meta", blob.meta);
    const local = await getKV<Record<string, Sealed>>("vault.secrets", {});
    const keep = Object.fromEntries(Object.entries(local).filter(([k]) => isDeviceOnlySecret(k)));
    await setKV("vault.secrets", { ...Object.fromEntries(Object.entries(blob.secrets).filter(([k]) => !isDeviceOnlySecret(k))), ...keep });
    dropDevice(null);
    sessionKey = null;
    sessionRaw = null;
    notify();
  },

  async wipe() {
    await db.kv.bulkDelete(["vault.meta", "vault.secrets"]);
    globalThis.localStorage?.removeItem("havruta.account");
    dropDevice(null);
    sessionKey = null;
    sessionRaw = null;
    notify();
  },
};

/** The vault goes on with another data key (joined another device's, or the code was replaced): what is remembered follows. */
async function startAgain(raw: Uint8Array<ArrayBuffer>) { const kept = vault.remembered(); await startSession(raw); if (kept) await vault.remember(true); }

/** For vaultJoin.ts and sync/ only (loaded with the cloud code, not with the first screen). */
export const internals = { key: () => sessionKey, raw: () => sessionRaw, wrapWithSecret, start: startAgain, unwrapWithSecret, upgradeV1, importDataKey };
