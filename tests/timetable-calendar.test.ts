import { describe, expect, it } from "vitest";
import type { PlanCourse } from "../src/schedule/model";
import { guessSemester, planRemove, planSync, summarize, timetableItems } from "../src/schedule/toCalendar";
import { classInWeek, type ClassSlot, type PlannerItem } from "../src/db/db";

const courses: PlanCourse[] = [
  { code: "02340218", name: "DS1", examA: "05-02-2027", examB: "2027-03-01", groups: [
    { id: "11", lessons: [{ type: "הרצאה", day: 0, start: 10 * 60 + 30, end: 12 * 60 + 30, where: "Taub 2", who: "Dr. Cohen" }, { type: "תרגול", day: 2, start: 14 * 60, end: 15 * 60 }] },
    { id: "12", lessons: [{ type: "הרצאה", day: 0, start: 10 * 60 + 30, end: 12 * 60 + 30 }, { type: "תרגול", day: 3, start: 9 * 60, end: 10 * 60 }] },
  ] },
  { code: "01040022", name: "Calc", groups: [{ id: "10", lessons: [{ type: "Lab", day: 1, start: 8 * 60, end: 10 * 60 }] }] },
];
const opts = { startIso: "2026-10-25", endIso: "2027-01-22", classes: true, exams: true, examLabel: (w: "A" | "B") => `Moed ${w}`, now: 1 };

describe("timetable → calendar", () => {
  it("makes weekly class rows within the semester and all-day exams", () => {
    const set = timetableItems(courses, { "02340218": "11", "01040022": "10" }, opts);
    expect(set.classes.map((c) => [c.title, c.day, c.start, c.end, c.kind])).toEqual([
      ["DS1 · הרצאה", 0, "10:30", "12:30", "lecture"], ["DS1 · תרגול", 2, "14:00", "15:00", "tutorial"], ["Calc · Lab", 1, "08:00", "10:00", "lab"]]);
    expect(set.classes[0].location).toBe("Taub 2");
    expect(set.classes.every((c) => c.source === "timetable" && c.from === "2026-10-25" && c.until === "2027-01-22")).toBe(true);
    expect(set.exams.map((e) => [e.title, e.allDay, e.kind])).toEqual([["Moed A · DS1", true, "exam"], ["Moed B · DS1", true, "exam"]]);
    expect(summarize(set, opts)).toEqual({ classes: 3, exams: 2, weeks: 13 });
    expect(classInWeek(set.classes[0], new Date(2026, 10, 1))).toBe(true);
    expect(classInWeek(set.classes[0], new Date(2027, 1, 7))).toBe(false);
    expect(classInWeek({}, new Date(2030, 0, 1))).toBe(true); // a typed class has no dates: always shown
  });

  it("re-importing after switching a group replaces only the last import, without duplicates", () => {
    const first = timetableItems(courses, { "02340218": "11", "01040022": "10" }, opts);
    const mine: ClassSlot = { id: "cls:1", title: "Gym", day: 4, start: "18:00", end: "19:00", kind: "other", source: "manual", updatedAt: 1 };
    const personal: PlannerItem = { id: "p1", title: "Office hours", kind: "meeting", due: 5, status: "todo", checklist: [], updatedAt: 1 };
    const classes = new Map<string, ClassSlot>([...first.classes.map((c) => [c.id, c] as const), [mine.id, mine]]);
    const exams = new Map<string, PlannerItem>([...first.exams.map((e) => [e.id, e] as const), [personal.id, personal]]);
    exams.set(first.exams[0].id, { ...first.exams[0], status: "done" });

    const next = timetableItems(courses, { "02340218": "12", "01040022": "10" }, opts);
    const w = planSync({ classes: [...classes.values()], exams: [...exams.values()] }, next, 2);
    for (const c of w.classes) classes.set(c.id, c);
    for (const e of w.exams) exams.set(e.id, e);

    const live = [...classes.values()].filter((c) => !c.deleted);
    expect(live.filter((c) => c.title === "DS1 · הרצאה")).toHaveLength(1);
    expect(live.filter((c) => c.title === "DS1 · תרגול").map((c) => c.day)).toEqual([3]);
    expect(classes.get(mine.id)).toEqual(mine);
    expect(exams.get("p1")).toEqual(personal);
    expect(exams.get(first.exams[0].id)!.status).toBe("done");
    expect(live).toHaveLength(next.classes.length + 1);
  });

  it("imports only exams, and remove clears just the import", () => {
    const only = timetableItems(courses, { "02340218": "11" }, { ...opts, classes: false });
    expect(only.classes).toHaveLength(0);
    const typed: ClassSlot = { id: "cls:2", title: "x", day: 1, start: "08:00", end: "09:00", kind: "other", source: "ics", updatedAt: 1 };
    const all = timetableItems(courses, { "02340218": "11" }, opts);
    const gone = planRemove({ classes: [...all.classes, typed], exams: all.exams }, 5);
    expect(gone.classes.map((c) => c.id).sort()).toEqual(all.classes.map((c) => c.id).sort());
    expect([...gone.classes, ...gone.exams].every((g) => g.deleted && g.updatedAt === 5)).toBe(true);
  });

  it("guesses Israeli semester dates", () => {
    expect(guessSemester(new Date(2026, 10, 3))).toEqual({ startIso: "2026-10-25", endIso: "2027-01-25" });
    expect(guessSemester(new Date(2027, 0, 10)).startIso).toBe("2026-10-25");
    expect(guessSemester(new Date(2027, 3, 1))).toEqual({ startIso: "2027-03-15", endIso: "2027-06-28" });
  });
});
