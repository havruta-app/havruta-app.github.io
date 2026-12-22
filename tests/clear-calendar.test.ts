import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db, getKV } from "../src/db/db";
import { HIDE_MOODLE, calendarCounts, clearCalendar, undoClear } from "../src/calendar/clear";

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.classes.bulkPut([{ id: "c1", updatedAt: 1 }, { id: "gone", updatedAt: 1, deleted: true }] as never);
  await db.studyBlocks.put({ id: "b1", start: 1, end: 2, title: "x", updatedAt: 1 });
  await db.plannerItems.put({ id: "p1", title: "x", due: 1, checklist: [], status: "todo", updatedAt: 1 });
  await db.assignments.put({ id: "a:1:1", courseId: "a:1", assignId: 1, name: "hw", duedate: 5 } as never);
});
it("clears everything as deletions that sync, leaves Moodle data, and undoes only what it removed", async () => {
  expect(await clearCalendar(["classes", "blocks", "items"], true)).toBe(3);
  expect(await calendarCounts()).toEqual({ classes: 0, blocks: 0, items: 0 });
  expect((await db.classes.get("c1"))!.updatedAt).toBeGreaterThan(1);
  expect(await db.assignments.count()).toBe(1);
  expect(await getKV(HIDE_MOODLE, false)).toBe(true);
  expect(await undoClear()).toBe(3);
  expect(await calendarCounts()).toEqual({ classes: 1, blocks: 1, items: 1 });
  expect((await db.classes.get("gone"))!.deleted).toBe(true);
  expect(await getKV(HIDE_MOODLE, true)).toBe(false);
});
it("clears only what was chosen", async () => {
  await clearCalendar(["blocks"], false);
  expect(await calendarCounts()).toEqual({ classes: 1, blocks: 0, items: 1 });
});
