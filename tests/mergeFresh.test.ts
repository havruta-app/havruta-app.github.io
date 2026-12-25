import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, type Account, type Course } from "../src/db/db";
import { exportSnapshot, importSnapshot, mergeAccount } from "../src/db/snapshot";

const store = new Map<string, string>();
(globalThis as any).localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, String(v)), removeItem: (k: string) => store.delete(k) };
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

const acc = (o: Partial<Account> = {}): Account => ({ id: "h:1", institutionId: "h", siteUrl: "https://m.example", userId: 1, fullname: "x", tokenRef: "moodle:h:1", createdAt: 1000, status: "ok", lastSyncOk: 50, ...o });
const course = (lastSync: number, o: Partial<Course> = {}): Course => ({ id: "h:1:7", accountId: "h:1", moodleId: 7, shortname: "s", fullname: "c", courseHash: "h", role: "student", lastSync, ...o });
const task = (o: object = {}) => ({ id: "h:1:7:3", courseId: "h:1:7", assignId: 3, cmid: 3, name: "HW", intro: "", duedate: 100, ...o });

describe("a backup from another device", () => {
  it("does not mark a working connection as ended", () => {
    expect(mergeAccount(acc(), acc({ status: "expired", createdAt: 2000 }))).toMatchObject({ status: "ok", lastSyncOk: 50, createdAt: 2000 });
  });
  it("a new device does not look as if it had read Moodle: assignments are not taken for done", async () => {
    await db.accounts.put(acc({ partial: ["grades"] })); await db.courses.put(course(Date.now()));
    const due = Math.floor(Date.now() / 1000) + 86400;
    await db.assignments.put(task({ duedate: due }));
    const snap = await exportSnapshot();
    await Promise.all(db.tables.map((t) => t.clear()));
    await importSnapshot(snap);
    expect((await db.accounts.get("h:1"))!.lastSyncOk).toBeUndefined();
    const { upcoming } = await import("../src/reminders");
    expect((await upcoming(3)).map((x) => x.name)).toEqual(["HW"]);
  });
  it("brings the key's place to a device that had none, and the later read of an extension site", () => {
    expect(mergeAccount(acc({ tokenRef: "", authMode: "extension-session" }), acc()).tokenRef).toBe("moodle:h:1");
    const site = { tokenRef: "", authMode: "extension-session" as const };
    expect(mergeAccount(acc({ ...site, lastSyncOk: 50 }), acc({ ...site, lastSyncOk: 90 })).lastSyncOk).toBe(90);
    expect(mergeAccount(acc({ ...site, lastSyncOk: 90 }), acc({ ...site, lastSyncOk: 50 })).lastSyncOk).toBe(90);
  });
  const roundTrip = async (theirs: number, mine: number) => {
    await db.accounts.put(acc()); await db.courses.put(course(theirs, { degreeId: "d2", degreeAt: 9 }));
    await db.assignments.bulkPut([task({ duedate: 100 }), task({ id: "h:1:7:4", assignId: 4 })]);
    const old = await exportSnapshot();
    await db.assignments.clear(); await db.assignments.put(task({ duedate: 200, submissionStatus: "submitted" }));
    await db.courses.put(course(mine, { fullname: "new name" }));
    await importSnapshot(old);
    return { c: await db.courses.get("h:1:7"), a: await db.assignments.get("h:1:7:3"), n: await db.assignments.count() };
  };
  it("older than what is here: nothing goes back, and the chosen degree still arrives", async () => {
    const { c, a, n } = await roundTrip(1000, 2000);
    expect(c).toMatchObject({ fullname: "new name", lastSync: 2000, degreeId: "d2" });
    expect(a).toMatchObject({ duedate: 200, submissionStatus: "submitted" });
    expect(n).toBe(1); // it is no longer in Moodle: the list here was read later
  });
  it("but what the last read here missed is filled in", async () => {
    await db.accounts.put(acc({ partial: ["assignments"] })); await db.courses.put(course(1000));
    await db.assignments.bulkPut([task(), task({ id: "h:1:7:4", assignId: 4 })]);
    const old = await exportSnapshot();
    await db.assignments.delete("h:1:7:4"); await db.courses.put(course(2000));
    await importSnapshot(old);
    expect(await db.assignments.count()).toBe(2);
  });
  it("newer than what is here: it is taken", async () => {
    const { c, a } = await roundTrip(3000, 2000);
    expect(c).toMatchObject({ fullname: "c", lastSync: 3000 });
    expect(a!.duedate).toBe(100);
  });
});
