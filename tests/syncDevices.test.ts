// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import type { Event } from "nostr-tools";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as cloud from "../src/cloud";
import type { CloudProvider } from "../src/cloud/types";
import { internals, vault, type VaultMeta } from "../src/crypto/vault";
import { db, setKV } from "../src/db/db";
import { describe as say, getMeta, setMeta } from "../src/sync/device";
import { changeCode, leaveDevice, NotSent, removeDevice, renameDevice, setThisDevice } from "../src/sync/devices";
import { MANIFEST } from "../src/sync/engine";
import { waitingCount } from "../src/sync/local";
import { emptyManifest, type Manifest } from "../src/sync/manifest";
import { stateOf } from "../src/sync/MyDevices";
import { ping, type Wire } from "../src/sync/nostrPing";
import { startOffice } from "../src/sync/office";
import { halt, REMOVED, resetLeaving, start, syncV2, thisDevice, useWire } from "../src/sync/run";
import { makeKeys } from "../src/sync/seal";
import { device, MemStore, type Clock } from "./syncBench";

let store: MemStore, p: CloudProvider & { forget: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }, sent: Event[], hearers: ((e: Event) => void)[], reload: ReturnType<typeof vi.fn>;
const wire = (): Wire => ({ publish: (e) => { sent.push(e); hearers.forEach((f) => f(e)); }, subscribe: (_f, on) => { hearers.push(on); return () => { hearers = hearers.filter((h) => h !== on); }; } });
const clock = (): Clock => ({ now: Date.now() });
const other = async (id = "other1", name = "לפטופ") => device(store, clock(), id, name, { keys: await makeKeys(internals.raw()!, 1), deps: { wrap: async () => { const m = await db.kv.get("vault.meta"); return m ? { meta: m.value as VaultMeta, at: 1 } : null; } } });
const task = (id: string) => ({ id, title: id, due: 1, checklist: [], status: "todo" as const, updatedAt: Date.now() });
const list = () => store.json<Manifest>(MANIFEST);
const gone = async () => !(await indexedDB.databases()).some((d) => d.name === db.name);

beforeEach(async () => {
  resetLeaving(); await db.open(); await Promise.all(db.tables.map((t) => t.clear())); vault.lock(); localStorage.clear(); sent = []; hearers = []; useWire(wire()); store = new MemStore();
  p = { id: "dropbox", name: "Mem", available: async () => true, connected: async () => "me", connect: async () => "me", disconnect: vi.fn(async () => {}), forget: vi.fn(async () => {}), silentReady: async () => true, read: async () => null, write: async () => {}, saveText: async () => {}, store: async () => store } as never;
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
    await syncV2(p); start(); await vi.waitFor(() => expect(hearers.length).toBeGreaterThan(0)); const me = (await thisDevice()).id, d = await other(); await d.sync();
    await d.engine.editManifest((m) => ({ ...m, devices: { ...m.devices, [me]: { ...m.devices[me], revokedAt: Date.now(), revokedBy: "other1" } } })); await db.plannerItems.put(task("late")); store.drain();
    await ping(wire(), await makeKeys(internals.raw()!, 1), { type: "revoke", deviceId: "other1", targetDeviceId: me, ts: Date.now() });
    await vi.waitFor(() => expect(reload).toHaveBeenCalled(), 8000);
    expect(store.puts).toEqual([]); expect(await gone()).toBe(true); expect(vault.isUnlocked()).toBe(false); expect(localStorage.getItem("havruta.removed")).toBe("1"); expect(p.forget).toHaveBeenCalled();
  }, 20_000);
  it("closed in the middle of the wipe: finishes when it opens again", async () => {
    await syncV2(p); halt(); await setMeta(REMOVED, "other1"); start(); await vi.waitFor(() => expect(reload).toHaveBeenCalled(), 8000); expect(await gone()).toBe(true);
  }, 20_000);
  it("the new code locks the removed copy out of what comes later, and asks the others once", async () => {
    await vault.set("ai", "first"); await db.plannerItems.put(task("a")); await syncV2(p); const oldRaw = internals.raw()!, d = await other(); await d.sync();
    await removeDevice("other1", wire()); await changeCode("777777"); expect(list().keyEpoch).toBe(2); await vault.set("ai", "second"); await cloud.syncNow(p);
    const { openShard } = await import("../src/sync/seal"), old = (await makeKeys(oldRaw, 2)).shard, now = (await makeKeys(internals.raw()!, 2)).shard, shards = [...store.files].filter(([path]) => path.startsWith("shards/")); expect(shards.length).toBeGreaterThan(1);
    for (const [path, f] of shards) { await openShard(() => now, f.bytes, path.slice(7, -4)); await expect(openShard(() => old, f.bytes, path.slice(7, -4))).rejects.toThrow(); }
    vault.lock(); await expect(vault.unlock("123456")).rejects.toThrow("BAD_PIN"); await vault.unlock("777777"); expect(await vault.get("ai")).toBe("second");
  }, 30_000);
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
    expect(stateOf({ ...m, shards: { tasks: { ...m.shards.tasks, updatedAt: now } } }, "a", now)).toBe("waiting"); expect(stateOf(m, "a", now, { online: true, pending: 2 })).toBe("waiting"); expect(stateOf(m, "a", now, { online: false, pending: 0 })).toBe("offline");
  });
});
