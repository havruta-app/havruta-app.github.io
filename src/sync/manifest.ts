/** The small open file that says which devices there are and which shard is at which version. No course, note or grade is in it. Pure. */
export type DeviceType = "desktop" | "laptop" | "tablet" | "phone";
export interface DeviceRow {
  name: string; type: DeviceType; officeMode: boolean; lastSeenAt: number; lastSyncAt: number;
  /** The time of the newest thing by another device that this one has taken in, by the writer's clock, so clocks that disagree don't matter. */ saw?: number;
  /** When the name or the office mode was last changed, from any device. */ editedAt?: number;
  revokedAt?: number; revokedBy?: string;
  /** Disconnected by its owner, on the device itself. */ leftAt?: number;
}
export interface ShardRow { rev: number; hash: string; updatedAt: number; updatedBy: string; epoch?: number }
export interface Manifest { version: 2; keyEpoch: number; devices: Record<string, DeviceRow>; shards: Record<string, ShardRow> }

export const DAY = 86_400_000, KEEP_DELETED = 30 * DAY;
export const emptyManifest = (keyEpoch = 1): Manifest => ({ version: 2, keyEpoch, devices: {}, shards: {} });
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const TYPES: DeviceType[] = ["desktop", "laptop", "tablet", "phone"];
const NAMES = /^[\w./-]{1,120}$/;

/** What could be read of it, or null when it is not a manifest. Throws BACKUP_NEWER for one from a newer version. */
export function readManifest(text: string): Manifest | null {
  let x: unknown; try { x = JSON.parse(text); } catch { return null; }
  if (!isObj(x) || !isObj(x.devices) || !isObj(x.shards)) return null;
  if (num(x.version) > 2) throw new Error("BACKUP_NEWER");
  if (x.version !== 2) return null;
  const m = emptyManifest(Math.max(1, num(x.keyEpoch)));
  for (const [id, d] of Object.entries(x.devices)) if (isObj(d) && /^\w{4,40}$/.test(id)) m.devices[id] = {
    name: String(d.name ?? "").slice(0, 60), type: TYPES.includes(d.type as DeviceType) ? d.type as DeviceType : "desktop", officeMode: d.officeMode === true, lastSeenAt: num(d.lastSeenAt), lastSyncAt: num(d.lastSyncAt),
    ...(d.saw ? { saw: num(d.saw) } : {}), ...(d.editedAt ? { editedAt: num(d.editedAt) } : {}), ...(d.revokedAt ? { revokedAt: num(d.revokedAt), revokedBy: String(d.revokedBy ?? "") } : {}), ...(d.leftAt ? { leftAt: num(d.leftAt) } : {}),
  };
  for (const [k, s] of Object.entries(x.shards)) if (isObj(s) && NAMES.test(k) && !k.includes("..") && Number.isInteger(s.rev)) m.shards[k] = { rev: s.rev as number, hash: String(s.hash ?? ""), updatedAt: num(s.updatedAt), updatedBy: String(s.updatedBy ?? ""), ...(s.epoch ? { epoch: num(s.epoch) } : {}) };
  return m;
}

function joinDevice(a: DeviceRow, b: DeviceRow): DeviceRow {
  const said = (b.editedAt ?? 0) > (a.editedAt ?? 0) ? b : a, revoked = a.revokedAt ? a : b.revokedAt ? b : null, leftAt = Math.max(a.leftAt ?? 0, b.leftAt ?? 0);
  return { name: said.name, type: said.type, officeMode: said.officeMode, lastSeenAt: Math.max(a.lastSeenAt, b.lastSeenAt), lastSyncAt: Math.max(a.lastSyncAt, b.lastSyncAt), ...(a.saw || b.saw ? { saw: Math.max(a.saw ?? 0, b.saw ?? 0) } : {}), ...(said.editedAt ? { editedAt: said.editedAt } : {}),
    ...(revoked ? { revokedAt: revoked.revokedAt, revokedBy: revoked.revokedBy } : {}), ...(leftAt ? { leftAt } : {}) };
}
/** Two versions of it: a removed device stays removed, and each shard is at its later version. */
export function mergeManifest(a: Manifest, b: Manifest): Manifest {
  const out: Manifest = { version: 2, keyEpoch: Math.max(a.keyEpoch, b.keyEpoch), devices: { ...a.devices }, shards: { ...a.shards } };
  for (const [id, d] of Object.entries(b.devices)) out.devices[id] = out.devices[id] ? joinDevice(out.devices[id], d) : d;
  for (const [k, s] of Object.entries(b.shards)) { const c = out.shards[k]; if (!c || s.rev > c.rev || (s.rev === c.rev && s.updatedAt > c.updatedAt)) out.shards[k] = s; }
  return out;
}
/**
 * Leaves out a removal signed by a device that was itself removed before it: such a device has no say about the others. `was`: the list
 * as this device last saw it, which a changed date can't fool.
 */
export function honest(m: Manifest, was?: Manifest | null): Manifest {
  const out: Manifest = { ...m, devices: { ...m.devices } };
  const gone = (id: string) => was?.devices[id]?.revokedAt, since = (id: string) => gone(id) ?? (gone(m.devices[id]?.revokedBy ?? "") ? undefined : m.devices[id]?.revokedAt);
  for (const [id, d] of Object.entries(m.devices)) {
    if (!d.revokedAt || gone(id)) continue; const by = d.revokedBy ?? "", at = since(by);
    if (gone(by) || (at && at < d.revokedAt)) { const { revokedAt: _a, revokedBy: _b, ...rest } = d; out.devices[id] = rest; }
  }
  return out;
}
/** The newest thing the others wrote, for device `id`. What goes on right now (a timer, a page) doesn't count. */
export const newestFor = (m: Manifest, id: string) => Object.entries(m.shards).reduce((n, [k, s]) => (k === "live_context" || s.updatedBy === id ? n : Math.max(n, s.updatedAt)), 0);
/** Something new is on its way for this long before a device counts as behind. */
export const ON_ITS_WAY = 90_000;
/** Has device `id` not taken in what the others wrote? */
export function behind(m: Manifest, id: string, now: number): boolean {
  const d = m.devices[id], at = newestFor(m, id); return !!d && at > (d.saw ?? d.lastSyncAt) && now - at > ON_ITS_WAY;
}
export const activeDevices = (m: Manifest) => Object.entries(m.devices).filter(([, d]) => !d.revokedAt && !d.leftAt);
/** A mark of deletion is dropped once every device has synced after it (with room for clocks that disagree), or after 30 days. */
export function everyoneKnows(m: Manifest, deletedAt: number, now: number): boolean {
  return now - deletedAt > KEEP_DELETED || activeDevices(m).every(([, d]) => d.lastSyncAt > deletedAt + 10 * 60_000);
}
