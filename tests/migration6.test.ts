import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { HavrutaDB } from "../src/db/db";

describe("schema 6 upgrade", () => {
  it("keeps every post and course from schema 5 and indexes the cross-semester id", async () => {
    const name = "havruta-upgrade-test";
    const old = new Dexie(name);
    old.version(5).stores({
      accounts: "id, institutionId", courses: "id, accountId, courseHash", sections: "id, courseId", assignments: "id, courseId, duedate",
      posts: "id, courseHash, groupId, createdAt, kind", groups: "id, courseHash", outbox: "++id, kind, createdAt", kv: "key",
      deadlines: "id, courseId, due", grades: "id, courseId", classes: "id, courseId, day",
      studyDocs: "id, courseId", studyChunks: "id, docId, courseId", flashcards: "id, courseId, due",
    });
    await old.table("posts").bulkPut([
      { id: "p1", courseHash: "h1", kind: "question", author: "a", body: "x", tags: [], createdAt: 1, upvotes: 2, voters: [] },
      { id: "p2", courseHash: "h1", kind: "past_exam", author: "b", body: "y", tags: [], createdAt: 2, upvotes: 0, voters: [] },
    ]);
    await old.table("courses").put({ id: "c1", accountId: "acc", moodleId: 1, shortname: "234114-2025A", fullname: "x", courseHash: "h1", lastSync: 1 });
    old.close();

    const db = new HavrutaDB(name);
    await db.open();
    expect(db.verno).toBe(11);
    expect(await db.posts.count()).toBe(2);
    expect((await db.posts.get("p1"))?.upvotes).toBe(2);
    expect((await db.courses.get("c1"))?.courseHash).toBe("h1");
    await db.posts.where("courseHash").equals("h1").modify({ courseKey: "k1" });
    expect(await db.posts.where("courseKey").equals("k1").count()).toBe(2);
    db.close();
  });
});

describe("schema 7 upgrade", () => {
  it("adds the planner tables and keeps everything from schema 6", async () => {
    const name = "havruta-upgrade-7";
    const old = new Dexie(name);
    old.version(6).stores({
      accounts: "id, institutionId", courses: "id, accountId, courseHash", sections: "id, courseId", assignments: "id, courseId, duedate",
      posts: "id, courseHash, courseKey, groupId, createdAt, kind", groups: "id, courseHash", outbox: "++id, kind, createdAt", kv: "key",
      deadlines: "id, courseId, due", grades: "id, courseId", classes: "id, courseId, day",
      studyDocs: "id, courseId", studyChunks: "id, docId, courseId", flashcards: "id, courseId, due",
    });
    await old.table("assignments").put({ id: "a1", courseId: "c1", assignId: 1, cmid: 2, name: "HW", intro: "", duedate: 100 });
    await old.table("kv").put({ key: "grades.meta", value: { c1: { credits: 3 } }, updatedAt: 1 });
    old.close();

    const db = new HavrutaDB(name);
    await db.open();
    expect(db.verno).toBe(11);
    expect((await db.assignments.get("a1"))?.name).toBe("HW");
    expect((await db.kv.get("grades.meta"))?.value).toEqual({ c1: { credits: 3 } });
    await db.plannerItems.put({ id: "p1", title: "Lab", due: 200, checklist: [], status: "todo", updatedAt: 1 });
    await db.studyBlocks.put({ id: "b1", start: 1, end: 2, title: "x", updatedAt: 1 });
    expect(await db.plannerItems.where("due").above(100).count()).toBe(1);
    expect(await db.studyBlocks.count()).toBe(1);
    db.close();
  });
});

describe("schema 8 upgrade", () => {
  it("adds the notes table and keeps planner rows from schema 7", async () => {
    const name = "havruta-upgrade-8";
    const old = new Dexie(name);
    old.version(7).stores({
      accounts: "id, institutionId", courses: "id, accountId, courseHash", sections: "id, courseId", assignments: "id, courseId, duedate",
      posts: "id, courseHash, courseKey, groupId, createdAt, kind", groups: "id, courseHash", outbox: "++id, kind, createdAt", kv: "key",
      deadlines: "id, courseId, due", grades: "id, courseId", classes: "id, courseId, day",
      studyDocs: "id, courseId", studyChunks: "id, docId, courseId", flashcards: "id, courseId, due",
      plannerItems: "id, due, courseId", studyBlocks: "id, start", studySessions: "id, start, courseId",
    });
    await old.table("plannerItems").put({ id: "p1", title: "Lab", due: 200, checklist: [], status: "todo", updatedAt: 1 });
    old.close();
    const db = new HavrutaDB(name);
    await db.open();
    expect(db.verno).toBe(11);
    expect((await db.plannerItems.get("p1"))?.title).toBe("Lab");
    await db.notes.put({ id: "n1", courseId: "c1", title: "t", body: "b", tags: [], versions: [], createdAt: 1, updatedAt: 1 });
    expect(await db.notes.where("courseId").equals("c1").count()).toBe(1);
    db.close();
  });
});

describe("schema 9 upgrade", () => {
  it("adds the discussions table and keeps notes, planner items and courses from schema 8", async () => {
    const name = "havruta-upgrade-9";
    const old = new Dexie(name);
    old.version(8).stores({
      accounts: "id, institutionId", courses: "id, accountId, courseHash", sections: "id, courseId", assignments: "id, courseId, duedate",
      posts: "id, courseHash, courseKey, groupId, createdAt, kind", groups: "id, courseHash", outbox: "++id, kind, createdAt", kv: "key",
      deadlines: "id, courseId, due", grades: "id, courseId", classes: "id, courseId, day",
      studyDocs: "id, courseId", studyChunks: "id, docId, courseId", flashcards: "id, courseId, due",
      plannerItems: "id, due, courseId", studyBlocks: "id, start", studySessions: "id, start, courseId", notes: "id, courseId, updatedAt",
    });
    await old.table("notes").put({ id: "n1", courseId: "c1", title: "Week 1", body: "x", tags: [], versions: [], createdAt: 1, updatedAt: 2 });
    await old.table("plannerItems").put({ id: "p1", title: "Old HW", due: 300, checklist: [], status: "todo", updatedAt: 1 });
    old.close();

    const db = new HavrutaDB(name);
    await db.open();
    expect(db.verno).toBe(11);
    expect((await db.notes.get("n1"))?.title).toBe("Week 1");
    expect((await db.plannerItems.get("p1"))?.kind).toBeUndefined(); // old items stay homework
    await db.discussions.put({ id: "c1:1", courseId: "c1", forumId: 1, forumName: "News", kind: "announcement", discussionId: 1, subject: "s", message: "", author: "", created: 1, modified: 1, replies: 0 });
    expect(await db.discussions.where("courseId").equals("c1").count()).toBe(1);
    db.close();
  });
});
