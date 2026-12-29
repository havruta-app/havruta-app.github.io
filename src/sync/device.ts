/** Who this device is, among the student's devices: an id made here once, a name it can be told by, and whether it is a shared computer. */
import { db } from "../db/db";
import { vault } from "../crypto/vault";
import type { DeviceType } from "./manifest";

export async function getMeta<T>(key: string, none: T): Promise<T> { return ((await db.syncMeta.get(key))?.value as T | undefined) ?? none; }
export const setMeta = async (key: string, value: unknown) => { await db.syncMeta.put({ key, value }); };
/** Someone said this device was removed, and the cloud hasn't answered yet whether it was: until it does, nothing goes up (run.ts). */
export const CHECK = "check";
export async function mayWrite(): Promise<void> {
  if (!(await getMeta(CHECK, 0)) || (await (await import("./run")).verify())) return;
  throw new Error(navigator.onLine ? "NOT_SIGNED_IN" : "offline");
}
/** The v2 folder in Google Drive (cloudStore.ts). */
export const savedFolder = { get: () => getMeta<string | undefined>("folderId", undefined), set: (id: string) => setMeta("folderId", id) };

/** From what the browser says of itself. A laptop is told apart only when it is on battery. */
export function guessType(ua: string, touch: number, mobile?: boolean): DeviceType {
  if (/iPad|Tablet|PlayBook|Silk(?!.*Mobile)/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/.test(ua) && touch > 1)) return "tablet";
  if (mobile || /iPhone|iPod|Mobi|Android/i.test(ua)) return "phone";
  return "desktop";
}
interface Battery { charging: boolean; level: number }
async function onBattery(): Promise<boolean> {
  try { const b = await (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery?.(); return !!b && (!b.charging || b.level < 1); } catch { return false; }
}

export interface Me { id: string; name: string; type: DeviceType; officeMode: boolean; editedAt?: number; /** Minutes without a touch before the office computer locks. */ lockAfter: number }
export const OFFICE_MINUTES = [5, 10, 15] as const;
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => (b % 36).toString(36)).join("");

/** Has this device its id already? Until then `me()` writes one, and a live query may only read. */
export const isKnown = async () => !!(await getMeta("deviceId", "")) && !!(await getMeta("deviceType", ""));

/** `named`: what to call it before the student does. */
export async function me(named: (type: DeviceType, office: boolean) => string): Promise<Me> {
  const [id, name, type, officeMode, editedAt, lockAfter] = await Promise.all([getMeta("deviceId", ""), getMeta("deviceName", ""), getMeta<DeviceType | "">("deviceType", ""), getMeta("officeMode", false), getMeta<number | undefined>("deviceEditedAt", undefined), getMeta("lockAfter", 10)]);
  if (id && type) return { id, name: name || named(type, officeMode), type, officeMode, editedAt, lockAfter };
  const guess = guessType(navigator.userAgent, navigator.maxTouchPoints ?? 0, (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile), t = guess === "desktop" && (await onBattery()) ? "laptop" : guess;
  // One id also when two tabs open for the first time together.
  const kept = await db.transaction("rw", db.syncMeta, async () => {
    const was = (await db.syncMeta.get("deviceId"))?.value as string | undefined; if (was) return was;
    const fresh = newId(); await db.syncMeta.put({ key: "deviceId", value: fresh }); return fresh;
  });
  await setMeta("deviceType", t);
  return { id: kept, name: name || named(t, officeMode), type: t, officeMode, editedAt, lockAfter };
}
/** Changed here, on this device or for it: the time tells which name is the later one. */
export async function describe(o: { name?: string; officeMode?: boolean; type?: DeviceType; lockAfter?: number }, now = Date.now()) {
  await db.transaction("rw", db.syncMeta, db.kv, async () => {
    if (o.name !== undefined) await db.syncMeta.put({ key: "deviceName", value: o.name.trim().slice(0, 60) });
    if (o.officeMode) await db.kv.delete("cloud.gdrive.access"); // cloud/gdrive.ts: a shared computer keeps none after the tab closes
    if (o.officeMode !== undefined) await db.syncMeta.put({ key: "officeMode", value: o.officeMode });
    if (o.type) await db.syncMeta.put({ key: "deviceType", value: o.type });
    if (o.lockAfter) await db.syncMeta.put({ key: "lockAfter", value: o.lockAfter });
    if (o.name !== undefined || o.officeMode !== undefined || o.type) await db.syncMeta.put({ key: "deviceEditedAt", value: now });
  });
  if (o.officeMode) await vault.remember(false); // others use it: the code every time
}
