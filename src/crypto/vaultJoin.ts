/** One student, several devices, one cloud: recognising a vault, and joining two that were made with different codes. */
import { db, getKV } from "../db/db";
import { editSecrets, internals, isDeviceOnlySecret, open, seal, type Sealed, type VaultBlob, type VaultMeta } from "./vault";

const isSealed = (v: unknown): v is Sealed => !!v && typeof v === "object" && Object.keys(v).length === 2 && typeof (v as Sealed).iv === "string" && typeof (v as Sealed).ct === "string";

/** Is this blob another copy of the vault open here (and not one made on another device with its own code)? An empty one belongs to anybody. */
export async function owns(blob: VaultBlob): Promise<boolean> {
  const meta = await getKV<VaultMeta | null>("vault.meta", null);
  if (!meta) return false;
  if ((blob.meta.id ?? blob.meta.salt) === (meta.id ?? meta.salt)) return true;
  const all = Object.values(blob.secrets ?? {});
  if (!all.length) return true;
  const key = internals.key();
  return key ? open(key, all[0]).then(() => true, () => false) : false;
}

/** Secrets of the same vault that another device added: taken only where there is none here. Returns the names taken. */
export async function takeMissing(blob: VaultBlob, names: string[]): Promise<string[]> {
  const key = internals.key();
  if (!key) return [];
  const mine = await getKV<Record<string, Sealed>>("vault.secrets", {}), found: Record<string, Sealed> = {};
  for (const n of names) {
    const s = blob.secrets?.[n];
    if (!s || mine[n] || isDeviceOnlySecret(n)) continue;
    if (await open(key, s).then(() => true, () => false)) found[n] = s;
  }
  const taken: string[] = [];
  if (Object.keys(found).length) await editSecrets((s) => { taken.length = 0; for (const [n, v] of Object.entries(found)) if (!s[n]) { s[n] = v; taken.push(n); } });
  return taken;
}

/** Records sealed with the vault's key outside the vault (the reserve-duty file), sealed again with the next one. */
export async function rowsUnder(old: CryptoKey, key: CryptoKey) {
  const rows = (await db.kv.toArray()).filter((r) => isSealed(r.value) && !r.key.startsWith("vault."));
  return Promise.all(rows.map(async (r) => ({ ...r, value: await open(old, r.value as Sealed).then((x) => seal(key, x), () => r.value) })));
}

/**
 * Join the vault of another device: open it with that device's code, and move what this one holds into it. Both then
 * open with that code and can share one backup. Nothing changes when the code is wrong (BAD_PIN).
 */
export async function adopt(blob: VaultBlob, pin: string) {
  const old = internals.key();
  if (!old) throw new Error("LOCKED");
  let raw: Uint8Array<ArrayBuffer> | null, next = blob;
  if (blob.meta.wrapped) raw = await internals.unwrapWithSecret(pin, { salt: blob.meta.salt, iterations: blob.meta.iterations, wrapped: blob.meta.wrapped });
  else { const up = await internals.upgradeV1(pin, blob); raw = up.raw; next = up.blob; }
  if (!raw) throw new Error("BAD_PIN");
  const key = await internals.importDataKey(raw), mine = await getKV<Record<string, Sealed>>("vault.secrets", {});
  const secrets = Object.fromEntries(Object.entries(next.secrets).filter(([k]) => !isDeviceOnlySecret(k)));
  for (const [name, s] of Object.entries(mine)) {
    const moved = await seal(key, await open(old, s));
    // A Moodle key that works here is the fresher one. For anything else the other device's stays, and ours is kept beside it.
    if (!secrets[name] || name.startsWith("moodle:")) secrets[name] = moved; else secrets[`before:${name}`] = moved;
  }
  const again = await rowsUnder(old, key);
  await db.transaction("rw", db.kv, async () => {
    await db.kv.bulkPut([...again, { key: "vault.secrets", value: secrets, updatedAt: Date.now() }, { key: "vault.meta", value: next.meta, updatedAt: Date.now() }]);
  });
  await internals.start(raw);
}
