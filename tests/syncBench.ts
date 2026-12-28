import { CloudConflict } from "../src/cloud/types";
import { HavrutaDB } from "../src/db/db";
import type { DeviceType } from "../src/sync/manifest";
import { SyncEngine, type EngineDeps, type Got, type ShardStore } from "../src/sync/engine";
import { makeKeys, type Keys } from "../src/sync/seal";

/** A cloud folder in memory, with versions, as strict as Dropbox: a write from an old version is refused. */
export class MemStore implements ShardStore {
  files = new Map<string, { bytes: Uint8Array<ArrayBuffer>; n: number }>(); private n = 0;
  puts: string[] = []; gets: string[] = [];
  /** Runs before a write lands, to let another device in. */ before?: (path: string) => Promise<void> | void;
  async get(path: string): Promise<Got | null> { this.gets.push(path); const f = this.files.get(path); return f ? { bytes: f.bytes.slice(), tag: String(f.n) } : null; }
  async put(path: string, bytes: Uint8Array<ArrayBuffer>, tag: string | null) {
    await this.before?.(path);
    const f = this.files.get(path);
    if (tag === null ? f : String(f?.n) !== tag) throw new CloudConflict();
    this.puts.push(path); this.files.set(path, { bytes: bytes.slice(), n: ++this.n }); return String(this.n);
  }
  async putOnce(path: string, bytes: Uint8Array<ArrayBuffer>) { if (!this.files.has(path)) { this.puts.push(path); this.files.set(path, { bytes: bytes.slice(), n: ++this.n }); } }
  async remove(path: string) { this.files.delete(path); }
  json<T>(path: string) { return JSON.parse(new TextDecoder().decode(this.files.get(path)!.bytes)) as T; }
  drain() { const p = this.puts; this.puts = []; this.gets = []; return p; }
}

export const RAW = new Uint8Array(32).fill(7);
export interface Clock { now: number }
export interface Device { id: string; db: HavrutaDB; engine: SyncEngine; now: () => number; /** Offline: only notes what changed. */ stamp(): Promise<void>; sync(only?: string[]): ReturnType<SyncEngine["sync"]> }
let count = 0;
export async function device(store: ShardStore, clock: Clock, id: string, name: string, o: { type?: DeviceType; skew?: number; office?: boolean; keys?: Keys; deps?: Partial<EngineDeps> } = {}): Promise<Device> {
  const db = new HavrutaDB(`sync-test-${id}-${count++}`); await db.open();
  const now = () => clock.now + (o.skew ?? 0);
  const engine = new SyncEngine({ db, store, keys: o.keys ?? (await makeKeys(RAW, 1)), id, now, wait: async () => {}, wrap: async () => null,
    device: () => ({ name, type: o.type ?? "desktop", officeMode: !!o.office }), copyTitle: (t, d) => `${t} (עותק מתנגש — ${d})`, ...o.deps });
  return { id, db, engine, now, stamp: () => engine.stamp(), sync: (only) => engine.sync({ only }) };
}
/** Every device syncs, a few rounds, as they do when all are open. */
export async function settle(l: Device[], rounds = 3) { for (let i = 0; i < rounds; i++) for (const d of l) await d.sync(); }
