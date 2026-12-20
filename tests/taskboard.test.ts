import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { PlannerItem } from "../src/db/db";
import { db } from "../src/db/db";
import { allTags, groupBoard, onBoard, parseTags, setStatus, stepColumn } from "../src/planner/board";

const NOW = Date.UTC(2026, 11, 20, 12);
const item = (over: Partial<PlannerItem>): PlannerItem => ({ id: crypto.randomUUID(), title: "x", due: NOW / 1000 + 86400, checklist: [], status: "todo", updatedAt: NOW, ...over });

describe("task board", () => {
  it("parses tags", () => {
    expect(parseTags("#Lab, exam  prep ,lab,, ")).toEqual(["lab", "exam prep"]);
    expect(parseTags("a,b,c,d,e,f,g")).toHaveLength(6);
    expect(parseTags("x".repeat(40))[0]).toHaveLength(24);
  });

  it("keeps meetings, exams and deleted items off the board", () => {
    expect(onBoard(item({ kind: "meeting" }))).toBe(false);
    expect(onBoard(item({ kind: "exam" }))).toBe(false);
    expect(onBoard(item({ deleted: true }))).toBe(false);
    expect(onBoard(item({}))).toBe(true); // old items without kind count as homework
    expect(onBoard(item({ kind: "task" }))).toBe(true);
  });

  it("groups by status, sorts, filters and drops old done cards", () => {
    const a = item({ title: "late one", due: NOW / 1000 - 3600 });
    const b = item({ title: "soon", due: NOW / 1000 + 60, tags: ["lab"], courseId: "c1" });
    const c = item({ title: "review me", status: "review" });
    const d = item({ title: "done new", status: "done", updatedAt: NOW - 86400_000 });
    const e = item({ title: "done old", status: "done", updatedAt: NOW - 30 * 86400_000 });
    const f = item({ title: "doing", status: "doing" });
    const cols = groupBoard([b, a, c, d, e, f], {}, NOW);
    expect(cols.todo.map((x) => x.title)).toEqual(["late one", "soon"]);
    expect(cols.doing).toHaveLength(1);
    expect(cols.review.map((x) => x.title)).toEqual(["review me"]);
    expect(cols.done.map((x) => x.title)).toEqual(["done new"]);
    expect(groupBoard([a, b], { tag: "lab" }, NOW).todo).toEqual([b]);
    expect(groupBoard([a, b], { courseId: "c1" }, NOW).todo).toEqual([b]);
    expect(groupBoard([a, b], { q: "LATE" }, NOW).todo).toEqual([a]);
    expect(groupBoard([a, b], { q: "la" }, NOW).todo).toHaveLength(2); // title or tag
  });

  it("lists tags by use", () => {
    expect(allTags([item({ tags: ["b", "a"] }), item({ tags: ["a"] }), item({ tags: ["z"], deleted: true })])).toEqual(["a", "b"]);
  });

  it("steps between columns", () => {
    expect(stepColumn("todo", -1)).toBeNull();
    expect(stepColumn("todo", 1)).toBe("doing");
    expect(stepColumn("review", 1)).toBe("done");
    expect(stepColumn("done", 1)).toBeNull();
  });

  it("moves a card and undoes the move", async () => {
    const p = item({ title: "move me" });
    await db.plannerItems.put(p);
    const undo = await setStatus(p.id, "review");
    expect((await db.plannerItems.get(p.id))?.status).toBe("review");
    expect(await setStatus(p.id, "review")).toBeNull();
    await undo!();
    const back = await db.plannerItems.get(p.id);
    expect(back?.status).toBe("todo");
    expect(back?.updatedAt).toBe(NOW);
  });
});
