import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, getKV } from "../src/db/db";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";
import { createLocalCourse, deleteLocalCourse, isLocalCourse, newLocalCourse } from "../src/courses/local";
import { importShared } from "../src/share/importItem";
import { listQuizzes } from "../src/study/quizzes";
import { clearPending, keepPending, pendingPayload } from "../src/share/pending";

const store = new Map<string, string>();
(globalThis as any).localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, String(v)), removeItem: (k: string) => store.delete(k) };

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe("personal courses", () => {
  it("creates a course with no Moodle account and a private room id", () => {
    const a = newLocalCourse("  חדו״א 1  ", 1000), b = newLocalCourse("חדו״א 1", 1000);
    expect(a.fullname).toBe("חדו״א 1");
    expect(a.id.startsWith("local:")).toBe(true);
    expect(isLocalCourse(a)).toBe(true);
    expect(a.courseHash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.courseHash).not.toBe(b.courseHash); // two people's "Calculus 1" never share a feed
    expect(() => newLocalCourse("   ")).toThrow("NO_NAME");
  });

  it("deletes the course and what was made in it, and backups agree", async () => {
    const c = await createLocalCourse("אנגלית");
    await importShared({ v: 1, t: "deck", title: "מילים", cards: [{ f: "apple", b: "תפוח" }, { f: "dog", b: "כלב" }] }, c.id, 1000);
    await importShared({ v: 1, t: "quiz", title: "q", qs: [{ q: "2+2?", options: ["3", "4"], answer: 1, explain: "" }] }, c.id);
    const snap = await exportSnapshot(); // a backup taken before the deletion
    const at = Date.now() + 1;
    await deleteLocalCourse(c.id, at);
    expect(await db.courses.get(c.id)).toBeUndefined();
    expect(await db.flashcards.where("courseId").equals(c.id).count()).toBe(0);
    expect(await listQuizzes(c.id)).toEqual([]);
    expect((await getKV<Record<string, number>>("deleted.courses", {}))[c.id]).toBe(at);
    await importSnapshot(snap); // restoring the old backup must not bring it back
    expect(await db.courses.get(c.id)).toBeUndefined();
    expect(await db.flashcards.where("courseId").equals(c.id).count()).toBe(0);
    await expect(deleteLocalCourse("acc1:5")).rejects.toThrow("NOT_LOCAL");
  });
});

describe("saving a shared item", () => {
  it("imports a deck as fresh cards", async () => {
    const r = await importShared({ v: 1, t: "deck", title: "d", cards: [{ f: "a", b: "b" }, { f: "c", b: "d" }] }, "local:1", 1000);
    expect(r).toEqual({ tab: "study", count: 2 });
    const cards = await db.flashcards.toArray();
    expect(cards.map((c) => c.front).sort()).toEqual(["a", "c"]);
    expect(cards.every((c) => c.courseId === "local:1")).toBe(true);
  });

  it("imports a quiz into the saved quizzes", async () => {
    const r = await importShared({ v: 1, t: "quiz", title: "בוחן", qs: [{ q: "x?", options: ["a", "b"], answer: 0, explain: "" }] }, "local:1");
    expect(r).toEqual({ tab: "study", count: 1 });
    const qs = await listQuizzes("local:1");
    expect(qs).toHaveLength(1);
    expect(qs[0].title).toBe("בוחן");
  });

  it("imports a cheat sheet as pinned notes with their units", async () => {
    const r = await importShared({ v: 1, t: "cheatsheet", title: "נוסחאות", cols: 3, pt: 8, dir: "rtl", titles: true, groups: [{ unit: "אינטגרלים", notes: [{ title: "חלקים", body: "$\\int u\\,dv$" }] }, { unit: "", notes: [{ title: "", body: "x" }] }] }, "local:1", 1000);
    expect(r).toEqual({ tab: "notes", count: 2 });
    const notes = await db.notes.toArray();
    expect(notes.every((n) => n.pinToCheatSheet && n.courseId === "local:1")).toBe(true);
    expect(notes.find((n) => n.unit === "אינטגרלים")?.title).toBe("חלקים");
    expect(notes.find((n) => !n.unit)?.title).toBe("נוסחאות 1");
  });
});

describe("pending import", () => {
  it("keeps a link for a day, then forgets it", () => {
    keepPending("zABC", 1000);
    expect(pendingPayload(1000 + 3600_000)).toBe("zABC");
    expect(pendingPayload(1000 + 25 * 3600_000)).toBeNull();
    keepPending("zDEF");
    clearPending();
    expect(pendingPayload()).toBeNull();
  });
});
