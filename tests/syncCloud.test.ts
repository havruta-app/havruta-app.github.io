import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { PlannerItem } from "../src/db/db";
import { MANIFEST } from "../src/sync/engine";
import type { Manifest } from "../src/sync/manifest";
import { announce, listen, ping, PING_KIND, type Ping, type Wire } from "../src/sync/nostrPing";
import { makeKeys } from "../src/sync/seal";
import type { Event } from "nostr-tools";
import { device, MemStore, RAW, settle, type Clock, type Device } from "./syncBench";

let store: MemStore, clock: Clock, a: Device, b: Device;
const task = (id: string, title: string, at: number): PlannerItem => ({ id, title, due: 1, checklist: [], status: "todo", updatedAt: at });
const ids = async (d: Device) => (await d.db.plannerItems.toCollection().primaryKeys()).sort();
beforeEach(async () => { store = new MemStore(); clock = { now: 1_790_000_000_000 }; a = await device(store, clock, "aaaa", "א"); b = await device(store, clock, "bbbb", "ב"); });

describe("writing at the same time", () => {
  it("a shard another device wrote in between is read, joined and written again", async () => {
    await a.db.plannerItems.put(task("a", "א", clock.now)); await settle([a, b]);
    await a.db.plannerItems.put(task("x", "x", clock.now)); await b.db.plannerItems.put(task("y", "y", clock.now));
    let once = true; store.before = async (p) => { if (p === "shards/tasks.enc" && once) { once = false; await b.sync(); } };
    await a.sync(); store.before = undefined; await b.sync();
    expect(await ids(a)).toEqual(["a", "x", "y"]); expect(await ids(b)).toEqual(["a", "x", "y"]);
  });
  it("a write that was covered comes back by itself", async () => {
    await a.db.plannerItems.put(task("a", "א", clock.now)); await settle([a, b]); const old = store.files.get("shards/tasks.enc")!;
    await a.db.plannerItems.put(task("x", "x", clock.now)); await a.sync(); store.files.set("shards/tasks.enc", { ...old, n: 999 }); // as if another device wrote from an old copy
    await b.db.plannerItems.put(task("y", "y", clock.now)); await b.sync(); await settle([a, b], 2);
    expect(await ids(b)).toEqual(["a", "x", "y"]); expect(await ids(a)).toEqual(["a", "x", "y"]);
  });
  it("a page that closed after writing a shard and before the manifest announces it next time", async () => {
    await settle([a, b]); await a.db.plannerItems.put(task("a", "א", clock.now));
    store.before = (p) => { if (p === MANIFEST) throw new Error("closed"); }; await expect(a.sync()).rejects.toThrow("closed"); store.before = undefined;
    await a.sync(); await b.sync(); expect(await ids(b)).toEqual(["a"]);
  });
  it("a manifest that was deleted is made again, with everything in it", async () => {
    await a.db.plannerItems.put(task("a", "א", clock.now)); await a.db.notes.put({ id: "n1", courseId: "c", title: "t", body: "b", tags: [], versions: [], createdAt: 1, updatedAt: 1 }); await settle([a]); store.files.delete(MANIFEST);
    await a.sync(); expect(Object.keys(store.json<Manifest>(MANIFEST).shards)).toEqual(expect.arrayContaining(["tasks", "notes/n1"]));
  });
});

describe("a damaged shard", () => {
  it("is left out with a warning while the rest goes on, then put aside and written again", async () => {
    await a.db.plannerItems.put(task("a", "א", clock.now)); await settle([a, b]);
    const f = store.files.get("shards/tasks.enc")!, cut = f.bytes.slice(0, f.bytes.length - 9); store.files.set("shards/tasks.enc", { bytes: cut, n: 500 });
    await a.db.plannerItems.put(task("x", "x", clock.now)); await a.db.classes.put({ id: "k", title: "ה", day: 0, start: "1", end: "2", kind: "lab", source: "manual", updatedAt: clock.now });
    const r = await a.sync(); expect(r.bad).toEqual(["tasks"]); expect(r.pushed).toContain("timetable"); expect(store.files.get("shards/tasks.enc")!.bytes).toEqual(cut);
    clock.now += 2 * 60_000; expect((await a.sync()).bad).toEqual([]);
    const aside = [...store.files.keys()].filter((k) => k.startsWith("quarantine/")); expect(aside).toHaveLength(1); expect(store.files.get(aside[0])!.bytes).toEqual(cut);
    await b.sync(); expect(await ids(b)).toEqual(["a", "x"]);
  });
});

describe("live messages", () => {
  const relay = (): Wire & { sent: Event[] } => { const l = new Set<(e: Event) => void>(), sent: Event[] = []; return { sent, publish: (e) => { sent.push(e); l.forEach((f) => { f(e); f(e); }); }, subscribe: (f, on) => { const g = (e: Event) => { if (f.kinds.includes(e.kind) && f.authors.includes(e.pubkey)) on(e); }; l.add(g); return () => l.delete(g); } }; };
  it("reach the student's other devices once, sealed, and nobody else's", async () => {
    const w = relay(), k = await makeKeys(RAW, 1), other = await makeKeys(new Uint8Array(32).fill(1), 1), got: Ping[] = [], own: Ping[] = [], strange: Ping[] = [];
    const stop = listen(w, k, "bbbb", (p) => got.push(p)); listen(w, k, "aaaa", (p) => own.push(p)); listen(w, other, "cccc", (p) => strange.push(p));
    await ping(w, k, { type: "shard", shard: "notes/n1", rev: 4, deviceId: "aaaa", ts: 5, title: "סוד" } as Ping); await new Promise((r) => setTimeout(r, 20));
    expect(got).toEqual([{ type: "shard", shard: "notes/n1", rev: 4, deviceId: "aaaa", ts: 5 }]); expect(own).toEqual([]); expect(strange).toEqual([]);
    expect(w.sent[0].kind).toBe(PING_KIND); expect(PING_KIND).toBeGreaterThanOrEqual(20000); expect(PING_KIND).toBeLessThan(30000); expect(w.sent[0].tags).toEqual([]); expect(JSON.stringify(w.sent[0])).not.toMatch(/notes|aaaa|shard/);
    stop(); await ping(w, k, { type: "revoke", deviceId: "aaaa", ts: 6 }); await new Promise((r) => setTimeout(r, 20)); expect(got).toHaveLength(1);
  });
  it("bring only the shard that changed", async () => {
    const w = relay(), k = await makeKeys(RAW, 1); await settle([a, b]); let pulled: Promise<unknown> | undefined; listen(w, k, "bbbb", (p) => { pulled = b.sync([p.shard!]); });
    await a.db.plannerItems.put(task("a", "א", clock.now)); store.drain(); const r = await a.sync(); store.drain(); await announce(w, k, "aaaa", r);
    await new Promise((x) => setTimeout(x, 20)); await pulled; expect(await ids(b)).toEqual(["a"]);
  });
  it("a network that blocks the relays changes nothing", async () => {
    const dead: Wire = { publish: () => { throw new Error("blocked"); }, subscribe: () => () => {} }, k = await makeKeys(RAW, 1);
    await a.db.plannerItems.put(task("a", "א", clock.now)); await announce(dead, k, "aaaa", await a.sync()); await b.sync(); expect(await ids(b)).toEqual(["a"]);
  });
});
