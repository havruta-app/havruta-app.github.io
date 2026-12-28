import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { Flashcard, HavrutaDB, PlannerItem } from "../src/db/db";
import { logOf, review } from "../src/flashcards/fsrs";
import type { Note } from "../src/notes/notes";
import { MANIFEST, Revoked, Stopped, type SyncEngine } from "../src/sync/engine";
import { liveRecs, putLive } from "../src/sync/local";
import type { Manifest } from "../src/sync/manifest";
import { clashKey } from "../src/sync/merge";
import { device, MemStore, settle, type Clock, type Device } from "./syncBench";

const MIN = 60_000, DAY = 86_400_000;
let store: MemStore, clock: Clock, home: Device, laptop: Device, tablet: Device, phone: Device, office: Device, all: Device[];
const note = (id: string, body: string, at: number, title = "אינפי"): Note => ({ id, courseId: "c", title, body, tags: [], versions: [], createdAt: at, updatedAt: at });
const task = (id: string, title: string, at: number): PlannerItem => ({ id, title, due: 1, checklist: [], status: "todo", updatedAt: at });
const setKV = (d: Device, key: string, value: unknown) => d.db.kv.put({ key, value, updatedAt: d.now() });
const secret = (d: Device, name: string, ct: string) => d.db.transaction("rw", d.db.kv, async () => { const s = { ...((await d.db.kv.get("vault.secrets"))?.value as object) } as Record<string, unknown>; s[name] = { iv: "i", ct }; await d.db.kv.put({ key: "vault.secrets", value: s, updatedAt: d.now() }); });
const secrets = async (db: HavrutaDB) => Object.keys(((await db.kv.get("vault.secrets"))?.value ?? {}) as object).sort();
const same = async (read: (db: HavrutaDB) => Promise<unknown>) => { const first = await read(all[0].db); for (const d of all) expect(await read(d.db), d.id).toEqual(first); return first; };

beforeEach(async () => {
  store = new MemStore(); clock = { now: 1_790_000_000_000 };
  home = await device(store, clock, "homepc", "מחשב בבית");
  laptop = await device(store, clock, "laptop", "לפטופ", { type: "laptop", skew: 40_000 });
  tablet = await device(store, clock, "tablet", "טאבלט", { type: "tablet", skew: -30_000 });
  phone = await device(store, clock, "phone1", "טלפון", { type: "phone", skew: -2 * MIN });
  office = await device(store, clock, "office", "מחשב משרדי", { skew: 9 * MIN, office: true });
  all = [home, laptop, tablet, phone, office];
});

describe("five devices at once", () => {
  it("ends with the same thing everywhere, and then writes nothing more", async () => {
    await home.db.plannerItems.bulkPut([task("a", "א", home.now()), task("b", "ב", home.now())]);
    await laptop.db.notes.put(note("n1", "מהלפטופ", laptop.now()));
    await phone.db.classes.put({ id: "k", title: "הרצאה", day: 0, start: "10:00", end: "12:00", kind: "lecture", source: "manual", updatedAt: phone.now() });
    await setKV(office, "grades.what", { x: 1 });
    await settle(all);
    await same((db) => db.plannerItems.orderBy("id").toArray()); await same((db) => db.classes.toArray()); await same((db) => db.notes.toArray());
    expect(((await phone.db.kv.get("grades.what"))?.value)).toEqual({ x: 1 });
    expect(Object.keys(store.json<Manifest>(MANIFEST).devices)).toHaveLength(5);
    store.drain(); clock.now += MIN; await settle(all, 1);
    expect(store.drain()).toEqual([]);
  });

  it("a deleted task doesn't come back from a device that was off", async () => {
    await home.db.plannerItems.bulkPut([task("a", "א", home.now()), task("b", "ב", home.now())]);
    await settle(all);
    clock.now += DAY; await home.db.plannerItems.delete("a"); await home.sync();
    clock.now += DAY; await phone.db.plannerItems.put(task("c", "חדש", phone.now()));
    await settle([phone, laptop, tablet, office, home], 2);
    expect(await same(async (db) => (await db.plannerItems.toCollection().primaryKeys()).sort())).toEqual(["b", "c"]);
  });

  it("the wrong clock of the office computer doesn't win over a later change", async () => {
    await home.db.plannerItems.put(task("a", "א", home.now())); await settle(all);
    clock.now += MIN; await office.db.plannerItems.put(task("a", "במשרד", office.now())); await office.sync();
    clock.now += MIN; await phone.sync(); await phone.db.plannerItems.put(task("a", "בטלפון, אחרי שראה", phone.now())); await phone.sync();
    await settle(all);
    expect(await same(async (db) => (await db.plannerItems.get("a"))?.title)).toBe("בטלפון, אחרי שראה");
  });

  it("marks of deletion go once everyone has synced, or after 30 days", async () => {
    await home.db.plannerItems.bulkPut([task("a", "א", home.now()), task("b", "ב", home.now())]); await settle(all);
    clock.now += DAY; await home.db.plannerItems.delete("a"); await home.sync();
    const marks = async () => (await home.db.syncRows.where("d").equals("tasks").toArray()).filter((r) => r.deletedAt).length;
    expect(await marks()).toBe(1);
    clock.now += 60 * MIN; await home.db.plannerItems.put(task("b", "ב2", home.now())); await home.sync();
    expect(await marks()).toBe(1); // the others haven't been here since
    await settle(all, 1); clock.now += 60 * MIN; await home.db.plannerItems.put(task("b", "ב3", home.now())); await home.sync();
    expect(await marks()).toBe(0);
    await settle(all, 2);
    expect(await same(async (db) => db.plannerItems.toCollection().primaryKeys())).toEqual(["b"]);
  });

  it("a device that was away two months doesn't bring back what was deleted and swept", async () => {
    await home.db.plannerItems.bulkPut([task("a", "א", home.now()), task("b", "ב", home.now())]); await settle(all);
    clock.now += DAY; await home.db.plannerItems.delete("a"); await home.sync();
    clock.now += 60 * DAY; await home.db.plannerItems.put(task("b", "ב2", home.now())); await home.sync();
    await tablet.db.plannerItems.put(task("t", "נכתב בטאבלט", tablet.now())); await tablet.sync(); await home.sync();
    for (const d of [tablet, home]) expect((await d.db.plannerItems.toCollection().primaryKeys()).sort()).toEqual(["b", "t"]);
  });

  it("two secrets saved on two devices at the same moment are both kept, and the cloud's own keys stay home", async () => {
    await Promise.all([secret(home, "token.a", "1"), secret(laptop, "ai.key", "2"), secret(phone, "cloud:dropbox", "3"), secret(phone, "admin-key", "4")]);
    await Promise.all([home.sync(), laptop.sync(), phone.sync()]); await settle(all, 2);
    expect(await secrets(tablet.db)).toEqual(["ai.key", "token.a"]);
    expect(await secrets(phone.db)).toEqual(["admin-key", "ai.key", "cloud:dropbox", "token.a"]);
    clock.now += MIN; await laptop.db.kv.put({ key: "vault.secrets", value: { "token.a": { iv: "i", ct: "1" } }, updatedAt: 1 }); await settle([laptop, ...all], 2);
    expect(await secrets(tablet.db)).toEqual(["token.a"]);
  });

  it("answers to flashcards on the phone and the laptop are all counted", async () => {
    const at = clock.now, card = { id: "f", courseId: "c", front: "ש", back: "ת", ease: 2.5, interval: 0, reps: 0, due: at, createdAt: at, updatedAt: at } as unknown as Flashcard;
    await home.db.flashcards.put(card); await settle(all);
    const answer = async (d: Device, g: "good" | "again" | "easy") => { const c = (await d.db.flashcards.get("f"))!; await d.db.reviewLogs.put(logOf(c, g, 1, d.now())); await d.db.flashcards.put(review(c, g, d.now())); await d.stamp(); };
    clock.now += DAY; await answer(phone, "good"); clock.now += 5 * MIN; await answer(laptop, "easy");
    clock.now += 3 * DAY; await answer(phone, "good"); clock.now += 5 * MIN; await answer(laptop, "again");
    await settle(all);
    expect(await same((db) => db.reviewLogs.count())).toBe(4);
    const c = await same((db) => db.flashcards.get("f")) as Flashcard;
    const logs = (await home.db.reviewLogs.toArray()).sort((a, b) => a.at - b.at); let want = card;
    for (const l of logs) want = review(want, (["again", "hard", "good", "easy"] as const)[l.rating - 1], l.at);
    expect({ reps: c.reps, due: c.due, fsrs: c.fsrs }).toEqual({ reps: want.reps, due: want.due, fsrs: want.fsrs });
  });

  it("a note written on two devices keeps every word, in one linked copy", async () => {
    await home.db.notes.put(note("n", "פתיחה", home.now())); await home.db.notes.put(note("m", "אחר", home.now())); await settle(all);
    clock.now += DAY; await laptop.db.notes.put(note("n", "פתיחה\nמהלפטופ", laptop.now())); await laptop.stamp();
    clock.now += 3 * MIN; await tablet.db.notes.put(note("n", "פתיחה\nמהטאבלט", tablet.now())); await tablet.stamp();
    await phone.db.notes.put(note("m", "אחר ועוד", phone.now()));
    await settle(all);
    const l = await same((db) => db.notes.orderBy("id").toArray()) as Note[];
    expect(l).toHaveLength(3); // each device made the same copy
    const copy = l.find((n) => n.conflictOf)!, kept = l.find((n) => n.id === "n")!;
    expect([kept.body, copy.body].sort()).toEqual(["פתיחה\nמהטאבלט", "פתיחה\nמהלפטופ"].sort());
    expect(copy).toMatchObject({ conflictOf: "n", conflictDeviceName: "לפטופ", title: "אינפי (עותק מתנגש — לפטופ)" }); expect(copy.conflictDetectedAt).toBeGreaterThan(0);
    expect(l.find((n) => n.id === "m")!.body).toBe("אחר ועוד");
  });

  it("renaming here and writing there is not a conflict; deleting there doesn't take what was written here", async () => {
    await home.db.notes.bulkPut([note("n", "גוף", home.now()), note("d", "גוף", home.now())]); await settle(all);
    clock.now += DAY; await laptop.db.notes.put(note("n", "גוף", laptop.now(), "שם חדש")); await laptop.db.notes.put({ ...note("d", "", laptop.now()), deleted: true }); await laptop.stamp();
    clock.now += -MIN; await phone.db.notes.put(note("n", "גוף ועוד", phone.now())); await phone.db.notes.put(note("d", "גוף חשוב", phone.now())); await phone.stamp();
    await settle(all);
    const l = await same((db) => db.notes.orderBy("id").toArray()) as Note[];
    expect(l.map((n) => [n.id, n.title, n.body, !!n.deleted])).toEqual([["d", "אינפי", "גוף חשוב", false], ["n", "שם חדש", "גוף ועוד", false]]);
  });

  it("weights of a course set on two devices: one stays, the other is kept to choose from", async () => {
    await setKV(home, "grades.scheme.c", { exam: 100 }); await settle(all);
    clock.now += DAY; await setKV(laptop, "grades.scheme.c", { exam: 80, hw: 20 }); await laptop.stamp();
    clock.now += MIN; await setKV(phone, "grades.scheme.c", { exam: 70, hw: 30 }); await phone.stamp(); await settle(all);
    const kept = await same(async (db) => (await db.kv.get("grades.scheme.c"))?.value) as { exam: number }, other = await same(async (db) => ((await db.kv.get(clashKey("grades.scheme.c")))?.value as { value: { exam: number } }).value.exam);
    expect([kept.exam, other].sort()).toEqual([70, 80]);
  });

  it("the timer and the page of a PDF follow the latest device", async () => {
    await putLive(home.db, "timer", { status: "running", endsAt: clock.now + 25 * MIN }, "homepc", home.now()); await putLive(home.db, "pdf:x", { page: 3 }, "homepc", home.now()); await settle(all);
    clock.now += MIN; await putLive(phone.db, "timer", { status: "paused", remainingMs: 24 * MIN }, "phone1", phone.now()); await putLive(laptop.db, "pdf:x", { page: 9 }, "laptop", laptop.now()); await putLive(tablet.db, "pdf:y", { page: 1 }, "tablet", tablet.now());
    await settle(all);
    const l = await same(liveRecs) as Record<string, { v: unknown }>;
    expect(l.timer.v).toEqual({ status: "paused", remainingMs: 24 * MIN }); expect(l["pdf:x"].v).toEqual({ page: 9 }); expect(l["pdf:y"].v).toEqual({ page: 1 });
  });

  it("a device that was removed writes nothing, also in the middle of a sync", async () => {
    await home.db.plannerItems.put(task("a", "א", home.now())); await settle(all);
    const revoke = (e: SyncEngine) => e.editManifest((m) => ({ ...m, devices: { ...m.devices, office: { ...m.devices.office, revokedAt: clock.now, revokedBy: "homepc" } } }));
    clock.now += DAY; await revoke(home.engine);
    await office.db.plannerItems.put(task("a", "ישן ולא מורשה", office.now())); store.drain();
    await expect(office.sync()).rejects.toBeInstanceOf(Revoked); await expect(office.engine.editManifest((m) => m)).rejects.toBeInstanceOf(Revoked); await expect(office.sync()).rejects.toBeTruthy();
    expect(store.drain()).toEqual([]);
    // Stopped by a live message after it read the manifest and before it wrote.
    await phone.db.plannerItems.put(task("a", "מהטלפון", phone.now())); const get = store.get.bind(store);
    store.get = async (p) => { if (p.startsWith("shards/")) phone.engine.stop(); return get(p); };
    await expect(phone.sync()).rejects.toBeInstanceOf(Stopped); store.get = get;
    expect(store.drain()).toEqual([]);
    await settle([home, laptop], 1); expect((await laptop.db.plannerItems.get("a"))?.title).toBe("א");
    // A device that writes the manifest from an old copy doesn't bring the removed one back.
    await laptop.engine.editManifest((m) => m); expect(store.json<Manifest>(MANIFEST).devices.office.revokedAt).toBeTruthy();
  });

  it("all five writing the same shard at the same moment: nothing is lost", async () => {
    for (const d of all) await d.db.plannerItems.put(task(`t-${d.id}`, d.id, d.now()));
    await Promise.all(all.map((d) => d.sync())); await settle(all, 1);
    expect(await same((db) => db.plannerItems.count())).toBe(5);
  });
});
