/**
 * The code and the key behind it, between devices. A new device takes the wrapped key from the cloud and opens it with
 * the code; one that has a code of its own joins the other's; and replacing the code makes a new key, so a device that
 * was removed can't read what is written from then on.
 */
import type { CloudProvider } from "../cloud/types";
import { b64, internals, normaliseRecoveryKey, open, seal, vault, type Sealed, type VaultMeta } from "../crypto/vault";
import { rowsUnder } from "../crypto/vaultJoin";
import { db, getKV } from "../db/db";
import { getMeta } from "./device";
import { pathOf, vaultInCloud, type ShardStore } from "./engine";
import { markOf, type Recs } from "./merge";
import { lockOthers } from "./office";
import { makeKeys, openShard, readHead } from "./seal";
import { VAULT } from "./tables";

const own = (name: string) => /^(admin-|cloud:)/.test(name), EPOCH = "sync:epoch:";
export const cloudVault = async (p: CloudProvider) => (p.store ? vaultInCloud(await p.store()) : null);

/** On a device with no code yet: it will open with the other devices' code. False: no v2 there. */
export async function takeVault(p: CloudProvider): Promise<boolean> {
  const v = await cloudVault(p); if (!v) return false;
  await vault.importBlob({ meta: v.meta, secrets: {} });
  await db.kv.put({ key: "vault.meta", value: v.meta, updatedAt: v.at }); // as old as it is there: nothing to send back
  await db.syncMeta.put({ key: "keyEpoch", value: v.epoch });
  return true;
}

/** This device has a code of its own, or the code was replaced on another: from now on, the one in the cloud. Throws BAD_PIN, and then nothing changed. */
export async function joinVault(p: CloudProvider, pin: string, store?: ShardStore): Promise<boolean> {
  const s = store ?? (await p.store!()), v = await vaultInCloud(s); if (!v) return false;
  const old = internals.key(); if (!old) throw new Error("LOCKED");
  if (!v.meta.wrapped) return false;
  const raw = await internals.unwrapWithSecret(pin, { salt: v.meta.salt, iterations: v.meta.iterations, wrapped: v.meta.wrapped }); if (!raw) throw new Error("BAD_PIN");
  return enter(old, raw, v, (await s.get(pathOf(VAULT)))!.bytes);
}
/** From the key this device has to the one in the cloud, with the vault's shard as it is there. */
async function enter(old: CryptoKey, raw: Uint8Array<ArrayBuffer>, v: { meta: VaultMeta; epoch: number; at: number }, bytes: Uint8Array<ArrayBuffer>): Promise<true> {
  const key = await internals.importDataKey(raw), keys = await makeKeys(raw, v.epoch);
  const { body } = await openShard<{ recs: Recs }>((e) => (e === v.epoch ? keys.shard : undefined), bytes, VAULT);
  const mine = await getKV<Record<string, Sealed>>("vault.secrets", {}), clocks = new Map((await db.syncRows.where("d").equals(VAULT).toArray()).map((c) => [c.id, c])), next: Record<string, Sealed> = {};
  for (const [name, x] of Object.entries(mine)) {
    const plain = await open(old, x), again = () => seal(key, plain), r = body.recs[`secret:${name}`], c = clocks.get(`secret:${name}`), id = `secret:${name}`;
    if (own(name)) { next[name] = await again(); continue; }
    const theirs = r?.v ? await open(key, r.v as Sealed).catch(() => null) : null, clean = !!c && !c.dirty && c.base === c.hlc;
    if (r && !r.v && clean) { clocks.delete(id); continue; } // deleted there, and not touched here since
    if (theirs === null) { next[name] = await again(); continue; }
    if (theirs === plain || clean) { next[name] = r.v as Sealed; clocks.set(id, { d: VAULT, id, hlc: r.hlc, base: r.hlc, hash: markOf(r.v), dirty: 0 }); continue; }
    // A Moodle key that works here is the fresher one, and so is what was changed here since the two last agreed. Otherwise theirs stays, and ours is kept beside it.
    if (c?.base || name.startsWith("moodle:")) { next[name] = await again(); continue; }
    next[name] = r.v as Sealed; next[`before:${name}`] = await again(); clocks.set(id, { d: VAULT, id, hlc: r.hlc, base: r.hlc, hash: markOf(r.v), dirty: 0 });
  }
  await swap(key, old, next, v.meta, v.at, v.epoch, [...clocks.values()]);
  await db.syncMeta.delete(NEW_CODE); await db.kv.delete("cloud.foreign"); await internals.start(raw); // cloud/index.ts, FOREIGN: before the vault opens, so the sync starts at once
  return true;
}

/* ---------- The code was replaced on another device ---------- */

/** The cloud's vault as it was then, sealed: kept, so the new code works on the lock screen, where there is no access to the cloud. */
export const NEW_CODE = "newCode";
interface Held { bytes: Uint8Array<ArrayBuffer>; epoch: number }
/** True: kept now for the first time. Only for this very vault, not for one that was made elsewhere. */
export async function keepNewCode(s: ShardStore): Promise<boolean> {
  const got = await s.get(pathOf(VAULT)), mine = await getKV<VaultMeta | null>("vault.meta", null), at = await getMeta("keyEpoch", 1); if (!got || !mine) return false;
  const { head } = readHead(got.bytes); if (!head.wrap || head.epoch <= at || head.wrap.id !== (mine.id ?? mine.salt)) return false;
  const was = await getMeta<Held | null>(NEW_CODE, null); await db.syncMeta.put({ key: NEW_CODE, value: { bytes: got.bytes, epoch: head.epoch } satisfies Held }); return was?.epoch !== head.epoch;
}
/** null: no code was replaced. Otherwise, whether the new one has a recovery key. */
export async function newCodeWaits(): Promise<{ recovery: boolean } | null> { const h = await getMeta<Held | null>(NEW_CODE, null); return h && h.epoch > (await getMeta("keyEpoch", 1)) ? { recovery: !!readHead(h.bytes).head.wrap?.recovery } : null; }
/** Opens a locked device with the code that was chosen on another (or its recovery key, and then `pin` is a newer code). Throws BAD_PIN or BAD_RECOVERY, and then nothing changed. */
export async function openWithNew(pin: string, recoveryKey?: string): Promise<void> {
  const h = await getMeta<Held | null>(NEW_CODE, null), { head } = h ? readHead(h.bytes) : { head: null }, meta = head?.wrap; if (!h || !head || !meta?.wrapped) throw new Error("BAD_PIN");
  if (recoveryKey !== undefined && pin.length < 6) throw new Error("PIN_TOO_SHORT");
  const raw = recoveryKey === undefined ? await internals.unwrapWithSecret(pin, { salt: meta.salt, iterations: meta.iterations, wrapped: meta.wrapped }) : meta.recovery ? await internals.unwrapWithSecret(normaliseRecoveryKey(recoveryKey), meta.recovery) : null;
  if (!raw) throw new Error(recoveryKey === undefined ? "BAD_PIN" : "BAD_RECOVERY");
  // The new vault holds the key before it, which is the one that opens what is on this device.
  const keys = await makeKeys(raw, head.epoch), { body } = await openShard<{ recs: Recs }>((e) => (e === head.epoch ? keys.shard : undefined), h.bytes, VAULT);
  const old = body.recs[`secret:${EPOCH}${await getMeta("keyEpoch", 1)}`]?.v as Sealed | undefined; if (!old) throw new Error("NEEDS_OLD");
  const before = await internals.importDataKey(b64.decode(await open(await internals.importDataKey(raw), old)));
  for (const x of Object.values(await getKV<Record<string, Sealed>>("vault.secrets", {}))) await open(before, x).catch(() => { throw new Error("NEEDS_OLD"); });
  await enter(before, raw, { meta, epoch: head.epoch, at: head.wrapAt ?? head.at }, h.bytes);
  if (recoveryKey !== undefined) await vault.recover(recoveryKey, pin);
}

/** A new code with a new key behind it. The next sync seals every shard again with it; the key before is kept inside the vault, for what isn't yet. */
export async function replaceCode(pin: string, now = Date.now()): Promise<number> {
  if (pin.length < 6) throw new Error("PIN_TOO_SHORT");
  const old = internals.key(), oldRaw = internals.raw(), meta = await getKV<VaultMeta | null>("vault.meta", null); if (!old || !oldRaw || !meta) throw new Error("LOCKED");
  const raw = crypto.getRandomValues(new Uint8Array(32)), key = await internals.importDataKey(raw), w = await internals.wrapWithSecret(pin, raw), was = await getMeta("keyEpoch", 1);
  const epoch = Math.max(was, (await getMeta<{ keyEpoch?: number } | null>("manifest", null))?.keyEpoch ?? 1) + 1, next: Record<string, Sealed> = {};
  for (const [name, x] of Object.entries(await getKV<Record<string, Sealed>>("vault.secrets", {}))) next[name] = await seal(key, await open(old, x));
  next[EPOCH + was] = await seal(key, b64.encode(oldRaw));
  // The recovery key opened the old key; the student makes a new one.
  await swap(key, old, next, { v: 2, id: meta.id ?? meta.salt, salt: w.salt, iterations: w.iterations, wrapped: w.wrapped }, now, epoch);
  await internals.start(raw); return epoch;
}

async function swap(key: CryptoKey, old: CryptoKey, secrets: Record<string, Sealed>, meta: VaultMeta, at: number, epoch: number, clocks?: import("../db/db").SyncRow[]) {
  lockOthers(); const rows = await rowsUnder(old, key);
  await db.transaction("rw", db.kv, db.syncMeta, db.syncRows, async () => {
    await db.kv.bulkPut([...rows, { key: "vault.secrets", value: secrets, updatedAt: at }, { key: "vault.meta", value: meta, updatedAt: at }]);
    await db.syncMeta.put({ key: "keyEpoch", value: epoch });
    if (clocks) { await db.syncRows.where("d").equals(VAULT).delete(); await db.syncRows.bulkPut(clocks); }
  });
}
/** The key of an epoch before a replacement, from inside the vault. */
export async function oldKey(epoch: number): Promise<CryptoKey | undefined> {
  const b = await vault.get(EPOCH + epoch).catch(() => null); return b ? (await makeKeys(b64.decode(b), epoch)).shard : undefined;
}
