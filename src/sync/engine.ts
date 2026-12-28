/**
 * The sync itself. The cloud holds the truth as shards that change one at a time; a device reads the small manifest,
 * brings the shards that changed, joins them here (local.ts) and writes back only a shard it adds something to. A write
 * says which version it was made from: when another device wrote meanwhile it is read, joined and tried again.
 */
import type { HavrutaDB } from "../db/db";
import type { VaultMeta } from "../crypto/vault";
import { CloudConflict } from "../cloud/types";
import { agreed, dirtyShards, mergeShard, stampAll, stampNotes, stampShard, type MergeOpts } from "./local";
import { activeDevices, emptyManifest, everyoneKnows, honest, KEEP_DELETED, mergeManifest, newestFor, readManifest, type DeviceRow, type Manifest, type ShardRow } from "./manifest";
import type { Recs } from "./merge";
import { openShard, readHead, sealShard, ShardCorrupt, ShardNewer, WrongKey, type Head, type KeyOf, type Keys } from "./seal";
import { FILES, isNoteShard, NOTES, ORDER, VAULT } from "./tables";

type Bytes = Uint8Array<ArrayBuffer>;
export interface Got { bytes: Bytes; /** The provider's own version of the file. */ tag: string }
/** Files under Havruta/Sync/v2 in the student's cloud (cloudStore.ts). `tag`: null = must not be there yet, text = must still be that version. */
export interface ShardStore {
  get(path: string): Promise<Got | null>;
  put(path: string, bytes: Bytes, tag: string | null): Promise<string>;
  /** Written once and never changed. */ putOnce(path: string, bytes: Bytes): Promise<void>;
  remove(path: string): Promise<void>;
}
/** Stopped from here: the vault was locked, or a removal is being checked. */
export class Stopped extends Error { constructor() { super("STOPPED"); } }
/** The manifest says this device was removed. */
export class Revoked extends Error { constructor(public by = "") { super("REVOKED"); } }

export const MANIFEST = "manifest.json";
export const pathOf = (shard: string) => `shards/${shard}.enc`;
export interface Known { rev: number; hash: string; at: number }
interface Body { recs: Recs; /** Marks of deletion up to this moment may have been swept. */ swept?: number }
export interface Result { pulled: string[]; pushed: string[]; clashes: number; /** Damaged in the cloud and left out for now. */ bad: string[]; manifest: Manifest; /** The list of devices changed: one joined or was renamed, or this one says what it has taken in. */ list?: "new" | "saw" }

export interface EngineDeps {
  db: HavrutaDB; store: ShardStore; keys: Keys; /** Keys from before the code was replaced. */ oldKey?: (epoch: number) => Promise<CryptoKey | undefined>;
  /** The student gave up what other devices sealed with another code: it is put aside, and written again from here. */ replace?: boolean;
  /** false: the student keeps the vault's secrets out of the cloud. */ secrets?: boolean;
  id: string; device: () => { name: string; type: DeviceRow["type"]; officeMode: boolean; editedAt?: number };
  /** The vault's wrapped key, for a device that joins with the code. */ wrap: () => Promise<{ meta: VaultMeta; at: number } | null>;
  copyTitle: (title: string, device: string) => string;
  now?: () => number; wait?: (ms: number) => Promise<void>;
  /** The student's files, kept beside the shards (blobs.ts). */ files?: { stamp(): Promise<void>; merge(remote: Recs | null, o: MergeOpts): Promise<{ out: Recs; push: boolean }>; agreed(out: Recs): Promise<void> };
}
const RETRIES = 6, GRACE = 60_000, SEEN_EVERY = 10 * 60_000;

export class SyncEngine {
  private stopped = false;
  private saying: (k: string) => Promise<void> = async () => {};
  manifest: Manifest = emptyManifest();
  constructor(private d: EngineDeps) {}
  private now = () => (this.d.now ?? Date.now)();
  private wait = (ms: number) => (this.d.wait ?? ((n) => new Promise<void>((r) => setTimeout(r, n))))(ms);
  /** From here on nothing is written to the cloud. */
  stop() { this.stopped = true; }
  resume() { this.stopped = false; }
  private guard() { if (this.stopped) throw new Stopped(); }
  private keyOf: KeyOf = (epoch) => (epoch === this.d.keys.epoch ? this.d.keys.shard : this.d.oldKey?.(epoch));
  private async meta<T>(key: string, none: T): Promise<T> { return ((await this.d.db.syncMeta.get(key))?.value as T | undefined) ?? none; }
  private async set(key: string, value: unknown) { await this.d.db.syncMeta.put({ key, value }); }
  nameOf = (id: string) => (id === this.d.id ? this.d.device().name : this.manifest.devices[id]?.name || "?");

  /** Notes what changed here since last time, with or without a network. */
  async stamp(domains?: string[]) {
    const at = this.now();
    if (this.d.files && (!domains || domains.includes(FILES))) await this.d.files.stamp();
    if (!domains) return stampAll(this.d.db, this.d.id, at);
    for (const k of domains) if (k === NOTES) await stampNotes(this.d.db, this.d.id, at); else if (k !== FILES && k !== "live_context") await stampShard(this.d.db, k, this.d.id, at);
  }

  /** The manifest as it is now. Throws Revoked when this device was removed. */
  async look(): Promise<{ manifest: Manifest; tag: string } | null> {
    const got = await this.d.store.get(MANIFEST);
    if (!got) return null;
    let m = readManifest(new TextDecoder().decode(got.bytes));
    if (!m) {
      // Another device may be writing it. Still unreadable a minute later: made again from what this device remembers.
      const since = await this.meta<{ tag: string; at: number } | null>("badManifest", null);
      if (since?.tag !== got.tag) { await this.set("badManifest", { tag: got.tag, at: this.now() }); throw new ShardCorrupt(); }
      if (this.now() - since.at < GRACE) throw new ShardCorrupt();
      m = readManifest(JSON.stringify(await this.meta("manifest", null))) ?? emptyManifest(this.d.keys.epoch);
    }
    m = honest(m, await this.meta<Manifest | null>("manifest", null)); this.manifest = m; await this.set("manifest", m);
    const mine = m.devices[this.d.id];
    if (mine?.revokedAt) { this.stop(); throw new Revoked(mine.revokedBy); } // from here on every write fails too
    return { manifest: m, tag: got.tag };
  }

  /** Reads, changes and writes the manifest, again when another device was faster. */
  async editManifest(change: (m: Manifest) => Manifest): Promise<Manifest> {
    for (let i = 0; ; i++) {
      const at = await this.look();
      const next = change(at?.manifest ?? emptyManifest(this.d.keys.epoch));
      this.guard();
      try { await this.d.store.put(MANIFEST, new TextEncoder().encode(JSON.stringify(next)), at?.tag ?? null); this.manifest = next; await this.set("manifest", next); return next; }
      catch (e) { if (!(e instanceof CloudConflict) || i >= RETRIES) throw e; await this.pause(i); }
    }
  }
  private pause = (i: number) => this.wait(Math.round((0.5 + Math.random()) * 250 * 2 ** Math.min(i, 4)));

  private me(m: Manifest, saw = 0): DeviceRow {
    const d = this.d.device(), was = m.devices[this.d.id], at = this.now(), said = was && (was.editedAt ?? 0) > (d.editedAt ?? 0) ? was : d;
    return { name: said.name, type: d.type, officeMode: said.officeMode, lastSeenAt: at, lastSyncAt: at, ...(saw || was?.saw ? { saw: Math.max(saw, was?.saw ?? 0) } : {}), ...(said.editedAt ? { editedAt: said.editedAt } : {}) };
  }

  /** `only`: bring just these shards, after a live message. `changed`: where to look for changes made here; without it, everywhere. `tell`: say in the list what this device has taken in, also when it wrote nothing. */
  async sync(o: { only?: string[]; changed?: string[]; tell?: boolean } = {}): Promise<Result> {
    this.guard(); await this.stamp(o.changed);
    const { db } = this.d, r: Result = { pulled: [], pushed: [], clashes: 0, bad: [], manifest: this.manifest };
    const seen = await this.look(), before = seen?.manifest ?? emptyManifest(this.d.keys.epoch);
    if (before.keyEpoch > this.d.keys.epoch && !this.d.replace) throw new WrongKey(before.keyEpoch);
    const known = await this.meta<Record<string, Known>>("known", {}), dirty = new Set(await dirtyShards(db));
    // Written but perhaps never announced (the page closed in between), or gone from the list: looked at again.
    for (const k of [...(await this.meta<string[]>("say", [])), ...Object.keys(known).filter((x) => !before.shards[x])]) dirty.add(k);
    const news = Object.keys(before.shards).filter((k) => { const s = before.shards[k], h = known[k]; return !h || h.rev !== s.rev || h.hash !== s.hash || (s.epoch ?? 1) < this.d.keys.epoch; });
    const vaultMoved = dirty.has(VAULT) || news.includes(VAULT) || !before.shards[VAULT] || (await this.waits(VAULT)) || (await this.wrapMoved());
    if (vaultMoved) dirty.add(VAULT);
    const todo = [...new Set([...ORDER, ...news, ...dirty])].filter((k) => (news.includes(k) || dirty.has(k)) && (k !== FILES || this.d.files) && (!o.only || o.only.includes(k) || dirty.has(k)));
    const wrote: Record<string, ShardRow> = {}, read: Record<string, Known> = {}, one = async (k: string) => {
      const x = await this.shard(k, before.shards[k], known[k]?.at ?? 0, r);
      if (x) { read[k] = { rev: x.row.rev, hash: x.row.hash, at: this.now() }; if (x.ours || !before.shards[k] || before.shards[k].rev < x.row.rev) wrote[k] = x.row; }
    };
    const say = new Set(await this.meta<string[]>("say", [])); this.saying = async (k) => { if (!say.has(k)) { say.add(k); await this.set("say", [...say]); } };
    try {
      for (const k of todo.filter((x) => !isNoteShard(x))) await one(k);
      const notes = todo.filter(isNoteShard); // each is a file of its own: a few at a time
      await Promise.all(Array.from({ length: Math.min(4, notes.length) }, async () => { for (let k = notes.shift(); k; k = notes.shift()) await one(k); }));
    } finally {
      // What was written is announced also when a later shard failed.
      const mine = before.devices[this.d.id], d = this.d.device(), moved = !mine || mine.leftAt || mine.lastSyncAt < this.now() - SEEN_EVERY || (d.editedAt ?? 0) > (mine.editedAt ?? 0);
      const have = { ...known, ...read }, all = Object.entries(before.shards).every(([k, s]) => (k === FILES && !this.d.files) || k === "live_context" || (have[k]?.rev ?? 0) >= s.rev), saw = all ? newestFor(before, this.d.id) : 0, news1 = !!o.tell && !!mine && saw > (mine.saw ?? mine.lastSyncAt);
      if (!this.stopped && (!mine || mine.leftAt || (d.editedAt ?? 0) > (mine.editedAt ?? 0))) r.list = "new"; else if (!this.stopped && news1) r.list = "saw";
      if (!this.stopped && (Object.keys(wrote).length || moved || news1 || before.keyEpoch < this.d.keys.epoch)) {
        await this.editManifest((m) => { const next = mergeManifest(m, { version: 2, keyEpoch: this.d.keys.epoch, devices: {}, shards: wrote }); next.devices[this.d.id] = this.me(next, saw); return next; });
      }
      // Only now: a device that stopped in the middle says again what it wrote.
      await this.set("known", { ...known, ...read }); if (!this.stopped) await this.set("say", []);
    }
    r.manifest = this.manifest; return r;
  }
  /** After the code was replaced: opens every shard in the cloud with the new key, and seals again what a sync here doesn't touch (the list of files, when they are off on this device). Throws when one can't be, so nothing older is thrown away on its account. */
  async sealAll(): Promise<void> {
    const { keys, store } = this.d, m = (await this.look())?.manifest; if (!m || m.keyEpoch !== keys.epoch || !m.shards[VAULT]) throw new WrongKey(m?.keyEpoch ?? 0);
    const left = Object.keys(m.shards), rows: Record<string, ShardRow> = {}, one = async (k: string) => {
      for (let i = 0; ; i++) {
        this.guard(); const got = await store.get(pathOf(k)); if (!got) throw new ShardCorrupt();
        const { head, body } = await openShard<Body>(this.keyOf, got.bytes, k); if (head.epoch === keys.epoch) { if ((m.shards[k].epoch ?? 1) < keys.epoch) rows[k] = { rev: head.rev, hash: head.sum, updatedAt: head.at, updatedBy: head.by, epoch: head.epoch }; return; }
        if (k === VAULT) throw new WrongKey(head.epoch);
        const next = await sealShard(keys, { shard: k, rev: Math.max(head.rev, m.shards[k].rev) + 1, by: this.d.id, at: this.now() }, body); this.guard();
        try { await store.put(pathOf(k), next.bytes, got.tag); } catch (e) { if (!(e instanceof CloudConflict) || i >= RETRIES) throw e; await this.pause(i); continue; }
        rows[k] = { rev: next.head.rev, hash: next.head.sum, updatedAt: next.head.at, updatedBy: this.d.id, epoch: keys.epoch }; return;
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, left.length) }, async () => { for (let k = left.shift(); k; k = left.shift()) await one(k); }));
    if (Object.keys(rows).length) await this.editManifest((x) => mergeManifest(x, { version: 2, keyEpoch: keys.epoch, devices: {}, shards: rows }));
  }
  get halted() { return this.stopped; }
  private waits = async (k: string) => (await this.d.db.syncRows.where("d").equals(k).filter((x) => x.dirty === 1).count()) > 0 || !(await this.d.db.syncMeta.get(`init.${k}`));
  private wrapMoved = async () => { const w = await this.d.wrap(); return !!w && w.at > (await this.meta("wrapAt", 0)); };

  private async shard(k: string, listed: ShardRow | undefined, syncedAt: number, r: Result): Promise<{ row: ShardRow; ours: boolean } | null> {
    const { db, store } = this.d, m = this.manifest;
    for (let i = 0; ; i++) {
      this.guard();
      const got = await store.get(pathOf(k)); let head: Head | null = null, body: Body | null = null;
      if (got) try {
        const x = await openShard<Body>(this.keyOf, got.bytes, k); head = x.head; body = x.body;
        if (!body?.recs || typeof body.recs !== "object") throw new ShardCorrupt();
      } catch (e) {
        if (e instanceof ShardNewer) throw e;
        if (e instanceof WrongKey && !this.d.replace && (k === VAULT || e.epoch >= this.d.keys.epoch)) throw e;
        if (!(await this.damaged(k, got, r, e instanceof WrongKey && !!this.d.replace))) return null;
        head = null; body = null;
      }
      const at = this.now(), back = m.devices[this.d.id], away = body?.swept && syncedAt && syncedAt < at - KEEP_DELETED + 86_400_000 && back ? { swept: body.swept } : undefined;
      const opts: MergeOpts = { me: { id: this.d.id, name: this.d.device().name }, now: at, nameOf: this.nameOf, copyTitle: this.d.copyTitle, away, sweep: (x) => !!x.deletedAt && everyoneKnows(m, x.deletedAt, at) };
      const j = k === VAULT && this.d.secrets === false ? { out: body?.recs ?? {}, push: false, took: 0, clashes: 0, swept: 0 } : k === FILES ? { took: 0, clashes: 0, swept: 0, ...(await this.d.files!.merge(body?.recs ?? null, opts)) } : await mergeShard(db, k, body?.recs ?? null, opts);
      r.clashes += j.clashes; if (j.took && !r.pulled.includes(k)) r.pulled.push(k);
      const wrap = k === VAULT ? await this.d.wrap() : null, wrapped = !!wrap && (!head?.wrap || wrap.at > (head.wrapAt ?? 0));
      const push = j.push || wrapped || (!!head && head.epoch < this.d.keys.epoch);
      if (!push) {
        if (!head) return null; // nothing here and nothing there
        if (wrap) await this.set("wrapAt", wrap.at);
        await this.fine(k); return { row: { rev: head.rev, hash: head.sum, updatedAt: head.at, updatedBy: head.by, epoch: head.epoch }, ours: false };
      }
      const swept = Math.max(body?.swept ?? 0, j.swept);
      const sealed = await sealShard(this.d.keys, { shard: k, rev: Math.max(head?.rev ?? 0, listed?.rev ?? 0) + 1, by: this.d.id, at, ...(k === VAULT ? (wrapped ? { wrap: wrap!.meta, wrapAt: wrap!.at } : { wrap: head?.wrap, wrapAt: head?.wrapAt }) : {}) }, { recs: j.out, ...(swept ? { swept } : {}) } satisfies Body);
      await this.saying(k); this.guard();
      try { await store.put(pathOf(k), sealed.bytes, got?.tag ?? null); } catch (e) { if (!(e instanceof CloudConflict) || i >= RETRIES) throw e; await this.pause(i); continue; }
      if (k === FILES) await this.d.files!.agreed(j.out); else await agreed(db, k, j.out);
      if (wrap) await this.set("wrapAt", wrap.at);
      await this.fine(k); r.pushed.push(k);
      return { row: { rev: sealed.head.rev, hash: sealed.head.sum, updatedAt: at, updatedBy: this.d.id, epoch: sealed.head.epoch }, ours: true };
    }
  }
  private fine = async (k: string) => { if (await this.d.db.syncMeta.get(`bad.${k}`)) await this.d.db.syncMeta.delete(`bad.${k}`); };
  /** A shard that can't be read is left out, so the others go on. A minute later, still the same: it is put aside in the cloud and written again from here. True: go on without it. */
  private async damaged(k: string, got: Got, r: Result, now = false): Promise<boolean> {
    const was = await this.meta<{ tag: string; at: number } | null>(`bad.${k}`, null);
    if (now || (was?.tag === got.tag && this.now() - was.at >= GRACE)) { this.guard(); await this.d.store.putOnce(`quarantine/${k.replace(/\//g, "_")}-${this.now()}.enc`, got.bytes).catch(() => { /* no room for it: the good copy matters more */ }); return true; }
    if (was?.tag !== got.tag) await this.set(`bad.${k}`, { tag: got.tag, at: this.now() });
    r.bad.push(k); return false;
  }
}

/** The vault's wrapped key as it is in the cloud, for a device that has only the code. Null: no vault there. */
export async function vaultInCloud(store: ShardStore): Promise<{ meta: VaultMeta; epoch: number; at: number } | null> {
  const got = await store.get(pathOf(VAULT)); if (!got) return null;
  const { head } = readHead(got.bytes); return head.wrap ? { meta: head.wrap, epoch: head.epoch, at: head.wrapAt ?? head.at } : null;
}
export { activeDevices };
