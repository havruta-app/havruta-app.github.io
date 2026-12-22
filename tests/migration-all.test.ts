import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { HavrutaDB } from "../src/db/db";

/** A device that last opened Havruta on schema v1 must keep everything when it gets the newest app. */
describe("upgrade from the first schema to today's", () => {
  it("keeps accounts, courses, assignments, posts, groups, the outbox and settings", async () => {
    const name = "havruta-upgrade-v1";
    const old = new Dexie(name);
    old.version(1).stores({
      accounts: "id, institutionId", courses: "id, accountId, courseHash", sections: "id, courseId", assignments: "id, courseId, duedate",
      posts: "id, courseHash, groupId, createdAt, kind", groups: "id, courseHash", outbox: "++id, kind, createdAt", kv: "key",
    });
    await old.table("accounts").put({ id: "acc", institutionId: "il-technion", siteUrl: "https://m", userId: 1, tokenRef: "tok.acc" });
    await old.table("courses").bulkPut([1, 2, 3].map((n) => ({ id: `acc:${n}`, accountId: "acc", moodleId: n, shortname: `c${n}`, fullname: `קורס ${n}`, courseHash: `h${n}` })));
    await old.table("assignments").put({ id: "a1", courseId: "acc:1", name: "תרגיל 1", duedate: 1_800_000_000 });
    await old.table("posts").put({ id: "p1", courseHash: "h1", kind: "question", body: "שאלה", createdAt: 5 });
    await old.table("groups").put({ id: "g1", courseHash: "h1", name: "קבוצה" });
    await old.table("outbox").add({ kind: "post", createdAt: 9, payload: { x: 1 } });
    await old.table("kv").put({ key: "settings.theme", value: "dark" });
    old.close();

    const db = new HavrutaDB(name);
    await db.open();
    expect(db.verno).toBe(11);
    expect(await db.courses.count()).toBe(3);
    expect((await db.courses.get("acc:2"))?.fullname).toBe("קורס 2");
    expect(await db.assignments.where("duedate").above(0).count()).toBe(1);
    expect(await db.posts.where("courseHash").equals("h1").count()).toBe(1);
    expect(await db.groups.count()).toBe(1);
    expect(await db.outbox.count()).toBe(1);
    expect((await db.kv.get("settings.theme"))?.value).toBe("dark");
    // Tables added later exist and work.
    for (const t of ["deadlines", "grades", "classes", "flashcards", "plannerItems", "notes", "discussions", "myFiles"] as const) expect(await db[t].count()).toBe(0);
    await db.plannerItems.put({ id: "x", title: "t", due: 1, status: "todo", updatedAt: 1 } as never);
    expect(await db.plannerItems.where("due").equals(1).count()).toBe(1);
    db.close();
    await Dexie.delete(name);
  });
});
