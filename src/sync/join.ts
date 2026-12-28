/**
 * The code and the key behind it, between devices. A new device takes the wrapped key from the cloud and opens it with
 * the code; one that has a code of its own joins the other's; and replacing the code makes a new key, so a device that
 * was removed can't read what is written from then on.
 */
import type { CloudProvider } from "../cloud/types";
import { b64, internals, open, seal, vault, type Sealed, type VaultMeta } from "../crypto/vault";
import { rowsUnder } from "../crypto/vaultJoin";
import { db, getKV } from "../db/db";
import { getMeta } from "./device";
import { pathOf, vaultInCloud, type ShardStore } from "./engine";
import { markOf, type Recs } from "./merge";
import { lockOthers } from "./office";
import { makeKeys, openShard } from "./seal";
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
  const key = await internals.importDataKey(raw), keys = await makeKeys(raw, v.epoch);
  const { body } = await openShard<{ recs: Recs }>((e) => (e === v.epoch ? keys.shard : undefined), (await s.get(pathOf(VAULT)))!.bytes, VAULT);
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
  await swap(key, old, next, v.meta, v.at, v.epoch, [...clocks.values()]); await internals.start(raw);
  return true;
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
