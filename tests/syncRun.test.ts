// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import type { Event } from "nostr-tools";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as cloud from "../src/cloud";
import type { CloudFile, CloudProvider } from "../src/cloud/types";
import { internals, vault, type VaultMeta } from "../src/crypto/vault";
import { db, getKV, setKV } from "../src/db/db";
import { exportSnapshot } from "../src/db/snapshot";
import { getMeta } from "../src/sync/device";
import { MANIFEST } from "../src/sync/engine";
import { joinVault, replaceCode } from "../src/sync/join";
import type { Manifest } from "../src/sync/manifest";
import type { Wire } from "../src/sync/nostrPing";
import { flush, halt, mark, REMOVED, resetLeaving, start, syncV2, useWire } from "../src/sync/run";
import { makeKeys } from "../src/sync/seal";
import { device, MemStore, type Clock } from "./syncBench";

/** A provider in memory: the old backup files and the new store, as every real one has. */
function memCloud(id: "dropbox" = "dropbox") {
  const files = new Map<string, unknown>(), store = new MemStore(), writes: string[] = [];
  const p = { id, name: "Mem", available: async () => true, connected: async () => "me", connect: async () => "me", disconnect: async () => {}, silentReady: async () => true,
    async read<T>(n: string): Promise<CloudFile<T> | null> { return files.has(n) ? { data: structuredClone(files.get(n)) as T, etag: "1" } : null; }, async write(n: string, d: unknown) { writes.push(n); files.set(n, structuredClone(d)); }, async saveText() {}, store: async () => store } satisfies CloudProvider;
  return { p, store, files, writes };
}
vi.mock("../src/db/wipe", () => ({ wipeDevice: vi.fn(async () => {}) })); // tests/syncDevices.test.ts wipes for real
let c: ReturnType<typeof memCloud>, sent: Event[], hearers: ((e: Event) => void)[];
const wire = (): Wire => ({ publish: (e) => { sent.push(e); hearers.forEach((f) => f(e)); }, subscribe: (_f, on) => { hearers.push(on); return () => { hearers = hearers.filter((h) => h !== on); }; } });
const clock = (): Clock => ({ now: Date.now() });
const other = async (epoch = 1) => device(c.store, clock(), "other1", "לפטופ", { keys: await makeKeys(internals.raw()!, epoch), deps: { wrap: async () => { const m = await db.kv.get("vault.meta"); return m ? { meta: m.value as VaultMeta, at: 1 } : null; } } });
const task = (id: string, updatedAt = Date.now()) => ({ id, title: id, due: 1, checklist: [], status: "todo" as const, updatedAt });

beforeEach(async () => {
  halt(); resetLeaving(); await Promise.all(db.tables.map((t) => t.clear())); vault.lock(); sent = []; hearers = []; useWire(wire()); c = memCloud();
  vi.spyOn(cloud.PROVIDERS, "find").mockImplementation((f) => ([c.p] as CloudProvider[]).filter(f as never)[0]); await setKV("cloud.active", "dropbox"); await vault.create("123456");
}, 20_000);
afterEach(() => { halt(); vi.restoreAllMocks(); });

describe("from the backup file of older versions", () => {
  it("everything in it comes along, the shards are made, and the old files stay as they were", async () => {
    await db.plannerItems.put(task("a")); await vault.set("moodle:x", "tok"); await setKV("grades.scheme.c", { exam: 100 });
    c.files.set(cloud.BACKUP, await exportSnapshot()); c.files.set(cloud.VAULT, await vault.exportBlob()); const before = structuredClone([...c.files]);
    await db.plannerItems.clear(); await vault.remove("moodle:x"); await db.kv.delete("grades.scheme.c");
    const r = await cloud.syncNow(c.p); expect(r.foreign).toBe(false);
    expect(await db.plannerItems.get("a")).toBeTruthy(); expect(await vault.get("moodle:x")).toBe("tok"); expect(await getKV("grades.scheme.c", null)).toEqual({ exam: 100 });
    expect([...c.files]).toEqual(before); expect(c.writes).toEqual([]);
    expect(Object.keys(c.store.json<Manifest>(MANIFEST).shards)).toEqual(expect.arrayContaining(["vault", "tasks", "grades"]));
    const d = await other(); await d.sync(); expect(await d.db.plannerItems.get("a")).toBeTruthy();
    // Once only: a task deleted later doesn't come back from the old file.
    await db.plannerItems.delete("a"); await cloud.syncNow(c.p); expect(await db.plannerItems.get("a")).toBeUndefined();
  }, 20_000);
  it("made with another code: asked for first, and nothing is written", async () => {
    const mine = await db.kv.bulkGet(["vault.meta", "vault.secrets"]); await vault.wipe(); await vault.create("654321"); await vault.set("ai", "k"); c.files.set(cloud.VAULT, await vault.exportBlob()); await vault.wipe(); await db.kv.bulkPut(mine as never); await vault.unlock("123456");
    expect((await cloud.syncNow(c.p)).foreign).toBe(true); expect(c.store.files.size).toBe(0);
    await expect(cloud.adoptVault(c.p, "000000")).rejects.toThrow("BAD_PIN"); await cloud.adoptVault(c.p, "654321"); expect(await vault.get("ai")).toBe("k"); expect(c.store.files.has(MANIFEST)).toBe(true);
  }, 30_000);
});

describe("a new device", () => {
  it("opens with the code of the others and gets everything", async () => {
    await vault.set("moodle:x", "tok"); await db.plannerItems.put(task("a")); await cloud.syncNow(c.p); expect(await cloud.hasVault(c.p)).toBe(true);
    halt(); await Promise.all(db.tables.map((t) => t.clear())); vault.lock(); await setKV("cloud.active", "dropbox");
    expect(await cloud.restoreVault(c.p)).toBe(true); await expect(vault.unlock("000000")).rejects.toThrow("BAD_PIN"); await vault.unlock("123456"); c.store.drain(); await cloud.finishRestore();
    expect(await vault.get("moodle:x")).toBe("tok"); expect(await db.plannerItems.get("a")).toBeTruthy(); expect(c.store.puts.filter((p) => p !== MANIFEST)).toEqual([]);
    expect(Object.keys(c.store.json<Manifest>(MANIFEST).devices)).toHaveLength(2);
  }, 30_000);
  it("with a code of its own joins the others' code, and keeps what each had", async () => {
    await vault.set("moodle:x", "old"); await vault.set("ai", "theirs"); await cloud.syncNow(c.p);
    halt(); await Promise.all(db.tables.map((t) => t.clear())); vault.lock(); await setKV("cloud.active", "dropbox"); await vault.create("999999"); await vault.set("moodle:x", "fresh"); await vault.set("ai", "mine"); await db.plannerItems.put(task("b"));
    const files = c.store.files.size; expect((await cloud.syncNow(c.p)).foreign).toBe(true); expect(c.store.files.size).toBe(files);
    await expect(cloud.adoptVault(c.p, "000000")).rejects.toThrow("BAD_PIN"); await cloud.adoptVault(c.p, "123456");
    expect(await vault.get("moodle:x")).toBe("fresh"); expect(await vault.get("ai")).toBe("theirs"); expect(await vault.get("before:ai")).toBe("mine"); expect(await getKV(cloud.FOREIGN, null)).toBeNull();
    vault.lock(); await vault.unlock("123456");
  }, 40_000);
});

describe("sending changes as they come", () => {
  it("sends once after a change, and nothing when nothing changed", async () => {
    await syncV2(c.p); c.store.drain(); halt();
    await mark(["tasks", "vault", "notes/"]); await flush(); expect(c.store.puts).toEqual([]); expect(await db.syncOutbox.count()).toBe(0);
    await db.plannerItems.put(task("a")); await mark(["tasks"]); await mark(["tasks"]); expect(await db.syncOutbox.count()).toBe(1);
    await flush(); expect(c.store.drain()).toEqual(["shards/tasks.enc", MANIFEST]); expect(await db.syncOutbox.count()).toBe(0);
    await flush(); expect(c.store.drain()).toEqual([]);
  }, 20_000);
  it("notices by itself, a few seconds after the last of several changes", async () => {
    await syncV2(c.p); halt(); start(); await vi.waitFor(async () => expect(await db.syncOutbox.count()).toBe(0)); await new Promise((r) => setTimeout(r, 300)); c.store.drain();
    for (let i = 0; i < 5; i++) { await db.plannerItems.put(task(`t${i}`)); await new Promise((r) => setTimeout(r, 100)); }
    expect(c.store.puts).toEqual([]);
    await vi.waitFor(() => expect(c.store.puts.filter((p) => p === "shards/tasks.enc")).toHaveLength(1), { timeout: 8000 }); await new Promise((r) => setTimeout(r, 300)); expect(c.store.puts.filter((p) => p === "shards/tasks.enc")).toHaveLength(1);
  }, 20_000);
  it("keeps what couldn't be sent, with the reason, and says so", async () => {
    await syncV2(c.p); halt(); await db.plannerItems.put(task("a")); await mark(["tasks"]); c.store.before = () => { throw new Error("Dropbox 503"); }; const quiet = vi.spyOn(console, "warn").mockImplementation(() => {});
    await flush(); const row = (await db.syncOutbox.toArray()).find((r) => r.domain === "tasks"); expect(row).toMatchObject({ domain: "tasks", retryCount: 1, lastError: "Dropbox 503" }); expect(await getMeta("status", null)).toMatchObject({ state: "error" }); expect(quiet).toHaveBeenCalled();
    c.store.before = undefined; await flush(); expect(await db.syncOutbox.count()).toBe(0); expect(c.store.puts).toContain("shards/tasks.enc");
  }, 20_000);
  it("locked: nothing leaves", async () => { await syncV2(c.p); c.store.drain(); vault.lock(); await db.plannerItems.put(task("a")); await flush(); await expect(syncV2(c.p)).rejects.toThrow("LOCKED"); expect(c.store.puts).toEqual([]); }, 20_000);
});

describe("another device", () => {
  it("says it wrote, and the change is here a moment later", async () => {
    await syncV2(c.p); const d = await other(); await d.sync(); await d.db.plannerItems.put(task("from-laptop")); const r = await d.sync();
    const { announce } = await import("../src/sync/nostrPing"); await announce(wire(), await makeKeys(internals.raw()!, 1), d.id, r);
    await vi.waitFor(async () => expect(await db.plannerItems.get("from-laptop")).toBeTruthy(), { timeout: 3000 }); expect(sent.length).toBeGreaterThan(0);
  }, 20_000);
  it("removed this one: a live message is checked with the cloud, and then nothing goes out", async () => {
    await syncV2(c.p); const d = await other(), id = await getMeta("deviceId", ""), keys = await makeKeys(internals.raw()!, 1), { ping } = await import("../src/sync/nostrPing"); await d.sync();
    await ping(wire(), keys, { type: "revoke", deviceId: d.id, targetDeviceId: id, ts: 1 }); await new Promise((r) => setTimeout(r, 200)); expect(await getMeta(REMOVED, null)).toBeNull(); // not so in the manifest: a false alarm
    await d.engine.editManifest((m) => ({ ...m, devices: { ...m.devices, [id]: { ...m.devices[id], revokedAt: 1, revokedBy: d.id } } })); await ping(wire(), keys, { type: "revoke", deviceId: d.id, targetDeviceId: id, ts: 2 });
    await vi.waitFor(async () => expect(await getMeta(REMOVED, null)).toBe(d.id)); c.store.drain(); await db.plannerItems.put(task("late")); await expect(syncV2(c.p)).rejects.toThrow("REVOKED"); expect(c.store.puts).toEqual([]);
  }, 20_000);
});

it("a new code seals everything again with a new key, and the others need it", async () => {
  await db.plannerItems.put(task("a")); await vault.set("ai", "k"); await syncV2(c.p); const raw = internals.raw()!, old = await other(); await old.sync(); await old.db.plannerItems.put(task("late")); 
  await replaceCode("777777"); await syncV2(c.p);
  const m = c.store.json<Manifest>(MANIFEST); expect(m.keyEpoch).toBe(2); for (const [k, s] of Object.entries(m.shards)) expect(s.epoch, k).toBe(2);
  c.store.drain(); await expect(old.sync()).rejects.toThrow("WRONG_KEY"); expect(c.store.puts).toEqual([]); // the old key reads and writes nothing
  expect(internals.raw()).not.toEqual(raw); vault.lock(); await expect(vault.unlock("123456")).rejects.toThrow("BAD_PIN"); await vault.unlock("777777"); expect(await vault.get("ai")).toBe("k");
  // This device again as one that still has the old code: it joins with the new one, and its keys aren't doubled.
  const snap = await db.kv.bulkGet(["vault.meta", "vault.secrets"]); expect(snap).toHaveLength(2);
  expect(await joinVault(c.p, "777777")).toBe(true); expect((await vault.list()).some((n) => n.startsWith("before:"))).toBe(false); c.store.drain(); await syncV2(c.p); expect(c.store.puts.filter((p) => p !== MANIFEST)).toEqual([]);
}, 40_000);
