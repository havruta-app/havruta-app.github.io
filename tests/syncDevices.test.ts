// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import type { Event } from "nostr-tools";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as cloud from "../src/cloud";
import type { CloudProvider } from "../src/cloud/types";
import { internals, vault, type VaultMeta } from "../src/crypto/vault";
import { db, setKV } from "../src/db/db";
import { CHECK, describe as say, getMeta, setMeta } from "../src/sync/device";
import { finishCode, leaveDevice, newCode, NotSent, removeDevice, renameDevice, setThisDevice } from "../src/sync/devices";
import { MANIFEST, pathOf, vaultInCloud } from "../src/sync/engine";
import { waitingCount } from "../src/sync/local";
import { saveNote } from "../src/notes/save";
import { emptyManifest, honest, type Manifest } from "../src/sync/manifest";
import { stateOf } from "../src/sync/MyDevices";
import { listen, ping, type Wire } from "../src/sync/nostrPing";
import { startOffice } from "../src/sync/office";
import { booksSoon, flush, halt, REMOVED, resetLeaving, start, syncV2, thisDevice, useWire } from "../src/sync/run";
import { makeKeys, openShard, sealShard } from "../src/sync/seal";
import { device, MemStore, type Clock } from "./syncBench";

let store: MemStore, p: CloudProvider & { forget: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }, sent: Event[], hearers: ((e: Event) => void)[], reload: ReturnType<typeof vi.fn>;
const wire = (): Wire => ({ publish: (e) => { sent.push(e); hearers.forEach((f) => f(e)); }, subscribe: (_f, on) => { hearers.push(on); return () => { hearers = hearers.filter((h) => h !== on); }; } });
const clock = (): Clock => ({ now: Date.now() });
const other = async (id = "other1", name = "לפטופ") => device(store, clock(), id, name, { keys: await makeKeys(internals.raw()!, 1), deps: { wrap: async () => { const m = await db.kv.get("vault.meta"); return m ? { meta: m.value as VaultMeta, at: 1 } : null; } } });
const task = (id: string) => ({ id, title: id, due: 1, checklist: [], status: "todo" as const, updatedAt: Date.now() });
const list = () => store.json<Manifest>(MANIFEST);
const removeFrom = (d: Awaited<ReturnType<typeof other>>, id: string) => d.engine.editManifest((m) => ({ ...m, devices: { ...m.devices, [id]: { ...m.devices[id], revokedAt: Date.now(), revokedBy: d.id } } }));
const gone = async () => !(await indexedDB.databases()).some((d) => d.name === db.name);

const books = vi.hoisted(() => ({ sync: vi.fn(async (): Promise<unknown> => ({})) }));
vi.mock("../src/notes/cloudBooks", async (real) => ({ ...(await real<object>()), syncBooks: books.sync }));
vi.mock("../src/components/fx", () => ({ toast: vi.fn() }));
let old: Map<string, unknown>; // the backup files of older versions
beforeEach(async () => {
  resetLeaving(); old = new Map(); await db.open(); await Promise.all(db.tables.map((t) => t.clear())); vault.lock(); localStorage.clear(); sent = []; hearers = []; useWire(wire()); store = new MemStore();
  p = { id: "dropbox", name: "Mem", available: async () => true, connected: async () => "me", connect: async () => "me", disconnect: vi.fn(async () => {}), forget: vi.fn(async () => {}), silentReady: async () => true, read: async (n: string) => (old.has(n) ? { data: old.get(n), etag: "1" } : null), remove: vi.fn(async (n: string) => old.delete(n)), write: async () => {}, saveText: async () => {}, store: async () => store } as never;
  reload = vi.fn(); vi.spyOn(location, "reload").mockImplementation(reload as never);
  vi.spyOn(cloud.PROVIDERS, "find").mockImplementation((f) => ([p] as CloudProvider[]).filter(f as never)[0]); await setKV("cloud.active", "dropbox"); await vault.create("123456");
}, 20_000);
afterEach(() => { halt(); vi.restoreAllMocks(); });

describe("office mode", () => {
  it("locks after the chosen minutes without a touch, and not before", async () => {
    let now = 1e12; const lock = vi.fn(), stop = startOffice({ now: () => now, lock, every: 5 }), wait = () => new Promise((r) => setTimeout(r, 40));
    now += 60 * 60_000; await wait(); expect(lock).not.toHaveBeenCalled(); // off: never
    now -= 60 * 60_000; await say({ officeMode: true }); now += 9 * 60_000; await wait(); expect(lock).not.toHaveBeenCalled();
    now += 2 * 60_000; await wait(); expect(lock).toHaveBeenCalled(); stop();
  });
  it("locked by hand in one tab: the others lock too, also without office mode", () => {
    const lock = vi.fn(), stop = startOffice({ lock }), say = (key: string, newValue: string) => dispatchEvent(new StorageEvent("storage", { key, newValue, storageArea: localStorage }));
    say("havruta.touched", "1"); expect(lock).not.toHaveBeenCalled(); say("havruta.locked", "1"); expect(lock).toHaveBeenCalledTimes(1); stop(); say("havruta.locked", "2"); expect(lock).toHaveBeenCalledTimes(1);
  });
  it("a touch, here or in another tab, starts the count again", async () => {
    await say({ officeMode: true, lockAfter: 5 }); let now = 1e12; const lock = vi.fn(), stop = startOffice({ now: () => now, lock, every: 5 }), wait = () => new Promise((r) => setTimeout(r, 40));
    now += 4 * 60_000; dispatchEvent(new Event("pointerdown")); await wait(); now += 4 * 60_000; await wait(); expect(lock).not.toHaveBeenCalled();
    localStorage.setItem("havruta.touched", String(now)); now += 4 * 60_000; await wait(); expect(lock).not.toHaveBeenCalled();
    now += 90_000; dispatchEvent(new Event("keydown")); await wait(); expect(lock).toHaveBeenCalled(); stop(); // came back too late: the touch itself doesn't open it
    lock.mockClear(); now += 1e7; await wait(); expect(lock).not.toHaveBeenCalled(); // stopped
  });
  it("only 5, 10 or 15 minutes, and 10 at first", async () => {
    expect((await thisDevice()).lockAfter).toBe(10); await say({ officeMode: true, lockAfter: 15 }); expect(await thisDevice()).toMatchObject({ officeMode: true, lockAfter: 15 });
  });
});

describe("leaving this computer", () => {
  it("sends what waits, takes itself off the list, and leaves nothing", async () => {
    await syncV2(p); const me = (await thisDevice()).id; await db.plannerItems.put(task("late")); localStorage.setItem("x", "1"); sessionStorage.setItem("y", "1");
    await leaveDevice({ flush: true });
    expect(list().devices[me].leftAt).toBeGreaterThan(0); expect(p.forget).toHaveBeenCalled(); expect(p.disconnect).not.toHaveBeenCalled(); expect(vault.isUnlocked()).toBe(false);
    expect(await gone()).toBe(true); expect(localStorage.length).toBe(0); expect(sessionStorage.length).toBe(0); expect(reload).toHaveBeenCalled();
    await db.open(); const raw = store.files.size; expect(raw).toBeGreaterThan(1); await vault.create("123456"); // the cloud keeps everything
  }, 20_000);
  it("the late change is really there for another device", async () => {
    await syncV2(p); const d = await other(); await d.sync(); await db.plannerItems.put(task("late")); await leaveDevice({ flush: true }); await db.open();
    await d.sync(); expect(await d.db.plannerItems.get("late")).toBeTruthy();
  }, 20_000);
  it("without sending: the change goes with it, and the cloud isn't touched but for the list", async () => {
    await syncV2(p); await db.plannerItems.put(task("late")); store.drain(); await leaveDevice({ flush: false });
    expect(store.puts.filter((x) => x !== MANIFEST)).toEqual([]); expect(await gone()).toBe(true);
  }, 20_000);
  it("can't send: says so and deletes nothing", async () => {
    await syncV2(p); await db.plannerItems.put(task("late")); store.put = async () => { throw new TypeError("Failed to fetch"); };
    await expect(leaveDevice({ flush: true })).rejects.toBeInstanceOf(NotSent); expect(await db.plannerItems.get("late")).toBeTruthy(); expect(reload).not.toHaveBeenCalled(); expect(vault.isUnlocked()).toBe(true);
  }, 20_000);
  it("signed out of the cloud: it can't be sent, so nothing is deleted without asking", async () => { p.connected = async () => null; await db.plannerItems.put(task("late")); await expect(leaveDevice({ flush: true })).rejects.toBeInstanceOf(NotSent); expect(await db.plannerItems.get("late")).toBeTruthy(); });
  it("keys that stay on this device by choice don't count as waiting", async () => {
    await setKV("settings.syncVault", false); await vault.set("ai", "k"); await syncV2(p); expect(await waitingCount(db)).toBe(0); await leaveDevice({ flush: true }); expect(await gone()).toBe(true);
  }, 20_000);
  it("the clocks of the sync (syncRows) go with everything else", async () => {
    await db.plannerItems.put(task("a")); await syncV2(p); expect(await db.syncRows.count()).toBeGreaterThan(0); await leaveDevice({ flush: true }); expect(await gone()).toBe(true);
    await db.open(); expect(await Promise.all([db.syncRows, db.syncOutbox, db.plannerItems].map((t) => t.count()))).toEqual([0, 0, 0]);
  }, 20_000);
  it("the notebooks go once, after a copy already on its way ends; if they can't, nothing is deleted", async () => {
    const said: string[] = []; let end = () => {}, bad = false;
    Object.assign(p, { books: () => ({}) }); await setKV("settings.syncBooks", true); await syncV2(p); start();
    books.sync.mockImplementation(async () => { said.push("start"); if (bad) throw new Error("Dropbox 503"); if (said.length === 1) await new Promise<void>((r) => { end = r; }); said.push("end"); return {}; });
    booksSoon(); await vi.waitFor(() => expect(said).toEqual(["start"]), 8000);
    const out = leaveDevice({ flush: true }); await new Promise((r) => setTimeout(r, 100)); expect(said).toEqual(["start"]); end(); await out; expect(said.join()).toMatch(/^(start,end,?)+$/); expect(await gone()).toBe(true);
    resetLeaving(); reload.mockClear(); await db.open(); await setKV("cloud.active", "dropbox"); await setKV("settings.syncBooks", true); await vault.create("123456"); bad = true;
    await expect(leaveDevice({ flush: true })).rejects.toBeInstanceOf(NotSent); expect(reload).not.toHaveBeenCalled(); expect(await gone()).toBe(false); books.sync.mockImplementation(async () => ({}));
  }, 30_000);
  it("no cloud at all: just the wipe", async () => { await db.kv.delete("cloud.active"); await leaveDevice({ flush: true }); expect(await gone()).toBe(true); expect(reload).toHaveBeenCalled(); });
});

describe("removing a device from far away", () => {
  it("marks it, tells it, and it can't write any more", async () => {
    await syncV2(p); const d = await other(); await d.sync(); await d.db.plannerItems.put(task("stale")); await syncV2(p);
    await removeDevice("other1", wire()); const me = (await thisDevice()).id; expect(list().devices.other1).toMatchObject({ revokedBy: me }); expect(sent.length).toBeGreaterThan(0); expect(sent.map((e) => e.content).join()).not.toContain("other1");
    store.drain(); await expect(d.sync()).rejects.toThrow("REVOKED"); expect(store.puts).toEqual([]); expect((await db.plannerItems.toArray()).some((x) => x.id === "stale")).toBe(false);
    await expect(removeDevice(me)).rejects.toThrow("THIS_DEVICE");
  }, 20_000);
  it("the removed device stops, wipes itself and says why, the moment it hears", async () => {
    localStorage.setItem("havruta.lang", "he");
    await syncV2(p); start(); await vi.waitFor(() => expect(hearers.length).toBeGreaterThan(0)); const me = (await thisDevice()).id, d = await other(); await d.sync();
    await d.engine.editManifest((m) => ({ ...m, devices: { ...m.devices, [me]: { ...m.devices[me], revokedAt: Date.now(), revokedBy: "other1" } } })); await db.plannerItems.put(task("late")); store.drain();
    await ping(wire(), await makeKeys(internals.raw()!, 1), { type: "revoke", deviceId: "other1", targetDeviceId: me, ts: Date.now() });
    await vi.waitFor(() => expect(reload).toHaveBeenCalled(), 8000);
    expect(store.puts).toEqual([]); expect(await gone()).toBe(true); expect(vault.isUnlocked()).toBe(false); expect(localStorage.getItem("havruta.removed")).toBe("1"); expect(localStorage.getItem("havruta.lang")).toBe("he"); /* the notice is in the language they worked in */ expect(p.forget).toHaveBeenCalled();
  }, 20_000);
  it("closed in the middle of the wipe: finishes when it opens again", async () => {
    await syncV2(p); halt(); await setMeta(REMOVED, "other1"); start(); await vi.waitFor(() => expect(reload).toHaveBeenCalled(), 8000); expect(await gone()).toBe(true);
  }, 20_000);
  it("the new code locks the removed copy out of what comes later, and asks the others once", async () => {
    await vault.set("ai", "first"); await db.plannerItems.put(task("a")); await syncV2(p); const oldRaw = internals.raw()!, d = await other(); await d.sync();
    await removeDevice("other1", wire()); await newCode("777777"); await finishCode(); expect(list().keyEpoch).toBe(2); await vault.set("ai", "second"); await cloud.syncNow(p);
    const old = (await makeKeys(oldRaw, 2)).shard, now = (await makeKeys(internals.raw()!, 2)).shard, shards = [...store.files].filter(([path]) => path.startsWith("shards/")); expect(shards.length).toBeGreaterThan(1);
    for (const [path, f] of shards) { await openShard(() => now, f.bytes, path.slice(7, -4)); await expect(openShard(() => old, f.bytes, path.slice(7, -4))).rejects.toThrow(); }
    vault.lock(); await expect(vault.unlock("123456")).rejects.toThrow("BAD_PIN"); await vault.unlock("777777"); expect(await vault.get("ai")).toBe("second");
  }, 30_000);
});

describe("a message that says this device was removed", () => {
  const forged = async (me: string) => ping(wire(), await makeKeys(internals.raw()!, 1), { type: "revoke", deviceId: "other1", targetDeviceId: me, ts: Date.now() });
  const begin = async () => { await db.plannerItems.put(task("mine")); await syncV2(p); start(); await vi.waitFor(() => expect(hearers.length).toBeGreaterThan(0)); return (await thisDevice()).id; };
  it("not so in the cloud: nothing is deleted or locked, and the sync goes on", async () => {
    const me = await begin(); await db.plannerItems.put(task("next")); await forged(me); await vi.waitFor(async () => expect(await db.syncMeta.get(CHECK)).toMatchObject({ value: 0 })); await flush(); await vi.waitFor(async () => expect(await waitingCount(db)).toBe(0), 8000);
    expect(reload).not.toHaveBeenCalled(); expect(vault.isUnlocked()).toBe(true); expect(await db.plannerItems.get("mine")).toBeTruthy();
  }, 20_000);
  it.each(["no access", "an error"])("the cloud can't be asked (%s): locked, nothing goes up, nothing is deleted, until it answers", async (how) => {
    const me = await begin(), get = store.get.bind(store); store.drain(); if (how === "no access") p.silentReady = async () => false; else store.get = async () => { throw new Error("Dropbox 503"); };
    await forged(me); await vi.waitFor(() => expect(vault.isUnlocked()).toBe(false), 8000); expect(reload).not.toHaveBeenCalled(); expect(await db.plannerItems.get("mine")).toBeTruthy(); expect(await getMeta(REMOVED, null)).toBeNull();
    // Opened again with the code, still no answer: it can be used, stays open, and still sends nothing.
    await vault.unlock("123456"); await db.plannerItems.put(task("late")); start(); await flush(); await expect(cloud.saveToCloud("a", "b")).rejects.toThrow(); await forged(me); await new Promise((r) => setTimeout(r, 100)); expect(vault.isUnlocked()).toBe(true); expect(store.puts).toEqual([]); expect(await getMeta(CHECK, 0)).toBeGreaterThan(0);
    p.silentReady = async () => true; store.get = get; await syncV2(p); expect(await getMeta(CHECK, 0)).toBe(0); expect(store.puts).toContain("shards/tasks.enc"); expect(reload).not.toHaveBeenCalled();
  }, 30_000);
  it("a note written then is kept here and not sent; it goes up once the cloud answers", async () => {
    const me = await begin(); expect(me).toBeTruthy(); p.silentReady = async () => false; const get = store.get.bind(store); store.get = async () => { throw new TypeError("Failed to fetch"); }; vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await db.notes.put({ id: "n1", courseId: "general", title: "t", body: "before", tags: [], versions: [], createdAt: 1, updatedAt: 1 } as never); await forged(me); await vi.waitFor(() => expect(vault.isUnlocked()).toBe(false), 8000); await vault.unlock("123456"); start(); store.drain();
    await saveNote("n1", { title: "t", body: "offline", base: "before", baseTitle: "t" }); await flush(); expect((await db.notes.get("n1"))!.body).toBe("offline"); expect(store.puts).toEqual([]); expect(reload).not.toHaveBeenCalled(); expect(await getMeta(CHECK, 0)).toBeGreaterThan(0);
    p.silentReady = async () => true; store.get = get; vi.spyOn(navigator, "onLine", "get").mockReturnValue(true); await syncV2(p); expect(store.puts).toContain("shards/notes/n1.enc"); expect((await db.notes.get("n1"))!.body).toBe("offline");
  }, 30_000);
  it("the answer comes later and says it was removed: wiped then, and nothing went up before", async () => {
    const me = await begin(), d = await other(); await d.sync(); await removeFrom(d, me); p.silentReady = async () => false; await db.plannerItems.put(task("late")); store.drain();
    await forged(me); await vi.waitFor(() => expect(vault.isUnlocked()).toBe(false), 8000); expect(await gone()).toBe(false);
    p.silentReady = async () => true; await vault.unlock("123456"); start(); await vi.waitFor(() => expect(reload).toHaveBeenCalled(), 8000); expect(store.puts).toEqual([]); expect(await gone()).toBe(true);
  }, 30_000);
  it("a device that was removed can't remove others: not through the app, and not by writing the list itself", async () => {
    await syncV2(p); const d = await other(), me = (await thisDevice()).id, t = Date.now(); await d.sync(); await removeDevice("other1", wire()); store.drain();
    await expect(removeFrom(d, me)).rejects.toThrow("REVOKED"); expect(store.puts).toEqual([]);
    const m = list(); m.devices[me] = { ...m.devices[me], revokedAt: t - 9e6, revokedBy: "other1" }; const f = store.files.get(MANIFEST)!; await store.put(MANIFEST, new TextEncoder().encode(JSON.stringify(m)), String(f.n)); // with a date from before its own removal
    await db.plannerItems.put(task("fine")); await syncV2(p); expect(reload).not.toHaveBeenCalled(); expect(await getMeta(REMOVED, null)).toBeNull(); expect(list().devices[me].revokedAt).toBeUndefined(); expect(list().devices.other1.revokedAt).toBeTruthy();
    // And from a device that was removed itself, but hasn't heard: it goes too, instead of removing.
    await d.engine.editManifest((x) => x).catch(() => {}); m.devices[me] = { ...list().devices[me], revokedAt: Date.now(), revokedBy: "third" }; await store.put(MANIFEST, new TextEncoder().encode(JSON.stringify(m)), String(store.files.get(MANIFEST)!.n)); await expect(removeDevice("other1", wire())).rejects.toThrow("REVOKED"); await vi.waitFor(() => expect(reload).toHaveBeenCalled(), 8000);
  }, 30_000);
  it("a removal by a device that was itself removed later still stands", () => {
    const row = { name: "a", type: "laptop" as const, officeMode: false, lastSeenAt: 1, lastSyncAt: 1 }, m = { ...emptyManifest(), devices: { a: { ...row, revokedAt: 9, revokedBy: "c" }, b: { ...row, revokedAt: 5, revokedBy: "a" }, c: row } };
    expect(honest(m, null).devices.b.revokedAt).toBe(5); expect(honest(m, { ...m, devices: { a: row, b: row, c: row } }).devices.b.revokedAt).toBe(5);
    expect(honest({ ...m, devices: { ...m.devices, c: { ...row, revokedAt: 10, revokedBy: "a" } } }, null).devices.c.revokedAt).toBeUndefined();
  });
});

describe("the backup of older versions, when the code is replaced", () => {
  const seed = async () => { await db.plannerItems.put(task("a")); await syncV2(p); old.set(cloud.BACKUP, { old: 1 }); old.set(cloud.VAULT, await vault.exportBlob()); };
  it("deleted once everything in the cloud opens with the new key, and the new recovery key opens the vault", async () => {
    await seed(); const before = await vault.createRecoveryKey(), key = await newCode("777777"); expect(old.size).toBe(2);
    p.remove.mockImplementation(async (n: string) => { const now = (await makeKeys(internals.raw()!, 2)).shard; for (const k of Object.keys(list().shards)) await openShard(() => now, store.files.get(pathOf(k))!.bytes, k); return old.delete(n); }); // checked at the moment of deleting
    expect(await finishCode({ dropOld: true })).toBe("deleted"); expect(old.size).toBe(0); expect(await finishCode({ dropOld: true })).toBe("none");
    vault.lock(); await expect(vault.recover(before, "888888")).rejects.toThrow("BAD_RECOVERY"); await vault.recover(key, "888888"); expect(vault.isUnlocked()).toBe(true);
    const { meta } = (await vaultInCloud(store))!; expect(meta.recovery).toBeTruthy(); // a device that joins has it too
  }, 40_000);
  it("the others, which still listen with the old key, are told once the cloud is ready", async () => {
    await seed(); const heard: string[] = [], old1 = await makeKeys(internals.raw()!, 1); listen(wire(), old1, "other1", (m) => { heard.push(`${m.shard} ${list().keyEpoch}`); }); await newCode("777777"); expect(heard).toEqual([]);
    await finishCode({}, wire()); await vi.waitFor(() => expect(heard).toEqual(["manifest 2"])); await finishCode({}, wire()); expect(heard).toHaveLength(1);
  }, 40_000);
  it("not ticked: it stays", async () => { await seed(); await newCode("777777"); expect(await finishCode()).toBe("kept"); expect(old.size).toBe(2); expect(p.remove).not.toHaveBeenCalled(); }, 30_000);
  it("something couldn't be sealed again: it stays, and trying again finishes", async () => {
    await seed(); await newCode("777777"); const put = store.put.bind(store); store.put = async (path, ...x) => { if (path === "shards/tasks.enc") throw new Error("Dropbox 503"); return put(path, ...x); };
    await expect(finishCode({ dropOld: true })).rejects.toThrow("503"); expect(old.size).toBe(2); store.put = put; expect(await finishCode({ dropOld: true })).toBe("deleted"); expect(list().keyEpoch).toBe(2);
  }, 40_000);
  it("a shard this device doesn't sync (the files, off here) is sealed again too; a damaged one keeps the old backup", async () => {
    await seed(); const keys = await makeKeys(internals.raw()!, 1), put = async (k: string, bytes: Uint8Array<ArrayBuffer>, hash = "x") => { await store.put(pathOf(k), bytes, store.files.has(pathOf(k)) ? String(store.files.get(pathOf(k))!.n) : null); const m = list(); m.shards[k] = { rev: 1, hash, updatedAt: 1, updatedBy: "other1", epoch: 1 }; await store.put(MANIFEST, new TextEncoder().encode(JSON.stringify(m)), String(store.files.get(MANIFEST)!.n)); };
    const f = await sealShard(keys, { shard: "files", rev: 1, by: "other1", at: 1 }, { recs: { "file:abcd": { hlc: "1-0-other1", v: { name: "x" } } } }); await put("files", f.bytes, f.head.sum);
    await newCode("777777"); expect(await finishCode({ dropOld: true })).toBe("deleted"); const now = (await makeKeys(internals.raw()!, 2)).shard, x = await openShard<{ recs: object }>(() => now, store.files.get(pathOf("files"))!.bytes, "files"); expect(Object.keys(x.body.recs)).toEqual(["file:abcd"]); expect(list().shards.files.epoch).toBe(2);
    await seed(); await newCode("999999"); store.files.get(pathOf("files"))!.bytes = new Uint8Array([1, 2, 3]); await expect(finishCode({ dropOld: true })).rejects.toThrow(); expect(old.size).toBe(2);
  }, 60_000);
});

describe("names", () => {
  it("another device takes the name it was given, and mine reaches the others", async () => {
    await syncV2(p); const d = await other(); await d.sync(); await renameDevice("other1", "  המחשב של אבא "); expect(list().devices.other1.name).toBe("המחשב של אבא");
    await setThisDevice({ name: "בית", officeMode: true }); const me = (await thisDevice()).id; expect(list().devices[me]).toMatchObject({ name: "בית", officeMode: true });
    await setThisDevice({ lockAfter: 5 }); await syncV2(p); expect((await getMeta<Manifest>("manifest", emptyManifest())).devices.other1.name).toBe("המחשב של אבא");
  }, 20_000);
  it("before the first sync the name stays here, and the list isn't started without it", async () => { await setThisDevice({ name: "בית" }); expect(store.files.size).toBe(0); expect((await thisDevice()).name).toBe("בית"); });
  it("what the list says about each", () => {
    const now = 1e12, row = { name: "a", type: "laptop" as const, officeMode: false, lastSeenAt: now, lastSyncAt: now - 10 };
    const m: Manifest = { version: 2, keyEpoch: 1, devices: { a: row, b: { ...row, lastSeenAt: now - 8 * 86_400_000 }, c: { ...row, revokedAt: 1 } }, shards: { tasks: { rev: 1, hash: "", updatedAt: now - 20, updatedBy: "b" } } };
    expect(["a", "b", "c"].map((id) => stateOf(m, id, now))).toEqual(["synced", "offline", "revoked"]);
    const at = (updatedAt: number, o: Partial<typeof row> & { saw?: number } = {}, shard = "tasks") => stateOf({ ...m, devices: { a: { ...row, lastSyncAt: now - 3_600_000, ...o } }, shards: { [shard]: { ...m.shards.tasks, updatedAt } } }, "a", now);
    expect(at(now - 200_000)).toBe("waiting"); // new for a while, and it hasn't said that it has it
    expect(at(now - 200_000, { saw: now - 200_000 })).toBe("synced"); // it took it in, without writing anything itself
    expect(at(now - 5000)).toBe("synced"); // on its way this very moment
    expect(at(now - 200_000, {}, "live_context")).toBe("synced"); // a timer or a page is no news
    expect(at(now - 200_000, { saw: now - 900_000 })).toBe("waiting");
    expect(stateOf(m, "a", now, { online: true, pending: 2 })).toBe("waiting"); expect(stateOf(m, "a", now, { online: false, pending: 0 })).toBe("offline");
  });
});
