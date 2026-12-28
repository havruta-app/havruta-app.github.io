/**
 * What the cloud holds is sealed (AES-GCM-256). The keys are made from the vault's own key (HKDF), one for the shards and
 * others for the live messages, and belong to an epoch: after a device was removed and the code replaced, the vault has a
 * new key that the removed device never had. A shard is `HVR2`, a line of open JSON (which shard, version, who and when)
 * and the sealed bytes; the open line is part of what the seal protects.
 */
import { gunzipSync, gzipSync, strFromU8, strToU8 } from "fflate";
import type { VaultMeta } from "../crypto/vault";

export interface Head {
  v: 2; shard: string; epoch: number; rev: number; by: string; at: number;
  /** SHA-256 of the sealed bytes: a file that was cut on the way is told apart from one sealed with another key. */ sum: string;
  /** Vault shard only: the vault's key, wrapped with the student's code (as in the vault itself). */ wrap?: VaultMeta; wrapAt?: number;
}
export class ShardCorrupt extends Error { constructor() { super("SHARD_CORRUPT"); } }
/** Sealed with a key this device doesn't have. */
export class WrongKey extends Error { constructor(public epoch = 0) { super("WRONG_KEY"); } }
export class ShardNewer extends Error { constructor() { super("BACKUP_NEWER"); } }

/** The key of an epoch, or none. */
export type KeyOf = (epoch: number) => CryptoKey | undefined | Promise<CryptoKey | undefined>;
export interface Keys { epoch: number; shard: CryptoKey; ping: CryptoKey; /** Signs the live messages; its public half is the channel. */ pingSk: Uint8Array }
type Bytes = Uint8Array<ArrayBuffer>;
const MAGIC = "HVR2\n";
export const hex = (b: ArrayBuffer | Uint8Array) => [...(b instanceof Uint8Array ? b : new Uint8Array(b))].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (b: Bytes) => hex(await crypto.subtle.digest("SHA-256", b));

export async function makeKeys(raw: Bytes, epoch: number): Promise<Keys> {
  const base = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey", "deriveBits"]);
  const how = (what: string) => ({ name: "HKDF", hash: "SHA-256", salt: strToU8("havruta-sync-v2") as Bytes, info: strToU8(`${what}|${epoch}`) as Bytes });
  const aes = (what: string) => crypto.subtle.deriveKey(how(what), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const [shard, ping, sk] = await Promise.all([aes("shard"), aes("ping"), crypto.subtle.deriveBits(how("ping-id"), base, 256)]);
  return { epoch, shard, ping, pingSk: new Uint8Array(sk) };
}

const extra = (h: Pick<Head, "shard" | "epoch" | "rev" | "wrap" | "wrapAt">) => strToU8(`havruta|2|${h.shard}|${h.epoch}|${h.rev}|${h.wrap ? JSON.stringify([h.wrap, h.wrapAt]) : ""}`) as Bytes;
const concat = (...l: Uint8Array[]): Bytes => { const out = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { out.set(x, at); at += x.length; } return out; };

export async function sealShard(keys: Keys, head: Omit<Head, "v" | "epoch" | "sum">, body: unknown): Promise<{ bytes: Bytes; head: Head }> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), h = { ...head, epoch: keys.epoch };
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: extra(h) }, keys.shard, gzipSync(strToU8(JSON.stringify(body))) as Bytes));
  const sealed = concat(iv, ct), full: Head = { v: 2, ...h, sum: await sha256(sealed) };
  return { bytes: concat(strToU8(MAGIC + JSON.stringify(full) + "\n"), sealed), head: full };
}
/** The open line only. Throws ShardCorrupt or ShardNewer. */
export function readHead(bytes: Uint8Array): { head: Head; at: number } {
  const from = MAGIC.length, end = bytes.indexOf(10, from);
  if (end < 0 || strFromU8(bytes.subarray(0, from)) !== MAGIC) throw new ShardCorrupt();
  let head: Head; try { head = JSON.parse(strFromU8(bytes.subarray(from, end))) as Head; } catch { throw new ShardCorrupt(); }
  if (typeof head?.v === "number" && head.v > 2) throw new ShardNewer();
  if (head?.v !== 2 || typeof head.shard !== "string" || !Number.isInteger(head.epoch) || !Number.isInteger(head.rev) || typeof head.sum !== "string") throw new ShardCorrupt();
  return { head, at: end + 1 };
}
export async function openShard<T>(keyOf: KeyOf, bytes: Bytes, name: string): Promise<{ head: Head; body: T }> {
  const { head, at } = readHead(bytes), sealed = bytes.slice(at), key = await keyOf(head.epoch);
  if (head.shard !== name || sealed.length < 28 || (await sha256(sealed)) !== head.sum) throw new ShardCorrupt();
  if (!key) throw new WrongKey(head.epoch);
  let open: ArrayBuffer;
  try { open = await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(0, 12), additionalData: extra(head) }, key, sealed.slice(12)); } catch { throw new WrongKey(head.epoch); }
  try { return { head, body: JSON.parse(strFromU8(gunzipSync(new Uint8Array(open)))) as T }; } catch { throw new ShardCorrupt(); }
}

/** A file, sealed under its own hash. Never changes, so there is nothing to merge. */
export async function sealBlob(keys: Keys, sha: string, data: Bytes): Promise<Bytes> { return (await sealRaw(keys, `blob/${sha}`, data)); }
async function sealRaw(keys: Keys, name: string, data: Bytes): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), h = { shard: name, epoch: keys.epoch, rev: 1 };
  const sealed = concat(iv, new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: extra(h) }, keys.shard, data)));
  return concat(strToU8(MAGIC + JSON.stringify({ v: 2, ...h, by: "", at: 0, sum: await sha256(sealed) } satisfies Head) + "\n"), sealed);
}
export async function openBlob(keyOf: KeyOf, sha: string, bytes: Bytes): Promise<Bytes> {
  const { head, at } = readHead(bytes), key = await keyOf(head.epoch), sealed = bytes.slice(at);
  if (!key) throw new WrongKey(head.epoch);
  const data = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(0, 12), additionalData: extra(head) }, key, sealed.slice(12)).catch(() => { throw new ShardCorrupt(); }));
  if ((await sha256(data)) !== sha) throw new ShardCorrupt();
  return data;
}

/** A short live message. Always the same length, so its size says nothing. */
export async function sealPing(keys: Keys, msg: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), text = strToU8(JSON.stringify(msg).padEnd(400, " "));
  return btoa(String.fromCharCode(...concat(iv, new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, keys.ping, text as Bytes)))));
}
export async function openPing<T>(keys: Keys, text: string): Promise<T | null> {
  try {
    const b = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    return JSON.parse(strFromU8(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12) }, keys.ping, b.slice(12))))) as T;
  } catch { return null; }
}
