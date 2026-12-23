import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { addTombstone, db, dropOrphanCourses, type Account, type Course } from "../src/db/db";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";

const store = new Map<string, string>();
(globalThis as any).localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, String(v)), removeItem: (k: string) => store.delete(k) };
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

const acc = (id: string, createdAt = 1000) => ({ id, institutionId: "il-haifa", siteUrl: "https://mw26.haifa.ac.il", userId: 1, fullname: "x", tokenRef: `tok.${id}`, createdAt } as unknown as Account);
const course = (accountId: string, n: number, lastSync = 1000): Course =>
  ({ id: `${accountId}:${n}`, accountId, moodleId: n, shortname: "s", fullname: `c${n}`, courseHash: "h".repeat(64), role: "student", lastSync });

describe("a disconnected institution", () => {
  it("does not come back from an older backup", async () => {
    await db.accounts.bulkPut([acc("haifa"), acc("tech")]);
    await db.courses.bulkPut([course("haifa", 1), course("tech", 2)]);
    await db.sections.put({ id: "haifa:1:s", courseId: "haifa:1" } as never);
    const snap = await exportSnapshot();
    await db.accounts.delete("haifa"); await db.courses.delete("haifa:1"); await db.sections.clear();
    await addTombstone("accounts", "haifa", 5000);
    await importSnapshot(snap);
    expect(await db.accounts.get("haifa")).toBeUndefined();
    expect(await db.courses.get("haifa:1")).toBeUndefined();
    expect(await db.sections.count()).toBe(0);
    expect(await db.courses.get("tech:2")).toBeDefined();
  });

  it("removes courses left without their institution, never personal ones", async () => {
    await db.accounts.put(acc("tech"));
    await db.courses.bulkPut([course("haifa", 1), course("tech", 2), course("local", 3)]);
    await db.assignments.put({ id: "haifa:1:9", courseId: "haifa:1", assignId: 9, name: "a" } as never);
    expect(await dropOrphanCourses()).toBe(1);
    expect((await db.courses.toArray()).map((c) => c.id).sort()).toEqual(["local:3", "tech:2"]);
    expect(await db.assignments.count()).toBe(0);
  });
});
