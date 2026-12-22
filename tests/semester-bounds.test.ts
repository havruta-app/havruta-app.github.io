import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { classInWeek, db, type ClassSlot, type PlannerItem } from "../src/db/db";
import { MAX_WEEKS, addIso, daysBetween, examStart, resolveBounds, termAt, termDates, termOf } from "../src/schedule/semesterDates";
import { timetableItems } from "../src/schedule/toCalendar";
import { moveImported, trimLegacy, trimTimetable } from "../src/schedule/cleanup";
import { cleanCatalog } from "../src/schedule/catalogSchema";
import { timetableIcs, type PlanCourse } from "../src/schedule/model";
import { buildEvents } from "../src/calendar/gcal";
import { parseIcs } from "../src/calendar/timetable";
import { agendaRows } from "../src/components/Briefing";
import { expandClasses } from "../src/pages/PlannerViews";

const fall = { year: 2026, part: 1 } as const;
const course = (x: Partial<PlanCourse> = {}): PlanCourse => ({ code: "02340218", name: "DS1", examA: "05-02-2027", examB: "01-03-2027", groups: [{ id: "11", lessons: [{ type: "הרצאה", day: 0, start: 630, end: 750 }] }], ...x });
const o = { classes: true, exams: true, examLabel: (w: string) => `Moed ${w}`, now: 1 };
const slot = (x: Partial<ClassSlot>): ClassSlot => ({ id: "tt:02340218:11::0:630", title: "DS1", day: 0, start: "10:30", end: "12:30", kind: "lecture", source: "timetable", updatedAt: new Date(2026, 9, 20).getTime(), ...x });
const exam = (iso: string, x: Partial<PlannerItem> = {}): PlannerItem => ({ id: "tt-e", title: "Moed A", kind: "exam", source: "timetable", due: new Date(`${iso}T00:00:00`).getTime() / 1000, allDay: true, status: "todo", checklist: [], updatedAt: 1, ...x });

describe("where the dates come from", () => {
  it("knows the usual Israeli semesters, never longer than 16 weeks", () => {
    expect(termDates(fall)).toEqual({ startIso: "2026-10-18", endIso: "2027-01-22" });
    expect(termDates({ year: 2025, part: 1 }).startIso).toBe("2025-10-26"); expect(termDates({ year: 2024, part: 1 }).startIso).toBe("2024-11-03"); // late holidays
    for (let year = 2023; year < 2036; year++) for (const part of [1, 2, 3] as const) {
      const d = termDates({ year, part }), weeks = daysBetween(d.startIso, d.endIso) / 7;
      expect(new Date(`${d.startIso}T12:00`).getDay()).toBe(0); expect(weeks).toBeLessThanOrEqual(MAX_WEEKS); expect(weeks).toBeGreaterThan(part === 3 ? 7 : 13);
    }
    expect([new Date(2026, 11, 22), new Date(2027, 1, 10), new Date(2027, 7, 1), new Date(2027, 8, 25)].map(termAt)).toEqual([fall, { year: 2026, part: 2 }, { year: 2026, part: 3 }, { year: 2027, part: 1 }]);
  });
  it("reads every catalog's semester ids", () => {
    expect([["technion", "2026_200"], ["tau", "2027a"], ["bgu", "2027-1"], ["haifa", "2026.1"], ["huji", "2027.1"]].map(([s, id]) => termOf(s, id))).toEqual(Array(5).fill(fall));
    expect(termOf("technion", "2026_201")).toEqual({ year: 2026, part: 2 }); expect(termOf("manual", "")).toBeNull();
  });
  it("waterfall: student, catalog, exam cap, default", () => {
    const catalog = { start: "2026-10-18", end: "2027-01-18" }, user = { start: "2026-11-01", end: "2027-01-10" };
    expect(resolveBounds({ term: fall, user, catalog, exams: ["2027-01-05"] })).toEqual({ startIso: "2026-11-01", endIso: "2027-01-10", by: "user" });
    expect(resolveBounds({ term: fall, catalog, exams: ["2027-02-01"] })).toEqual({ startIso: "2026-10-18", endIso: "2027-01-18", by: "catalog" });
    expect(resolveBounds({ term: fall, exams: ["2027-01-20"] })).toEqual({ startIso: "2026-10-18", endIso: "2027-01-19", by: "exams" });
    expect(resolveBounds({ term: fall })).toEqual({ startIso: "2026-10-18", endIso: "2027-01-22", by: "default" });
    expect(resolveBounds({ term: fall, user: { start: "2027-01-01", end: "2026-01-01" } }).by).toBe("default");
  });
  it("Technion dates include the exams: classes end the day before Moed A, or after a usual semester", () => {
    const catalog = { start: "2026-10-28", end: "2027-03-23" }, exams = ["26-11-2026", "26-01-2027", "28-01-2027", ...Array(60).fill("29-01-2027"), ...Array(200).fill("10-02-2027")];
    expect(resolveBounds({ term: fall, catalog, exams })).toEqual({ startIso: "2026-10-28", endIso: "2027-01-28", by: "exams" });
    expect(resolveBounds({ term: fall, catalog })).toEqual({ startIso: "2026-10-28", endIso: "2027-02-01", by: "default" });
    expect(examStart(["26-11-2026"], "2026-10-28")).toBeNull(); // mid-semester
  });
  it("catalog files may carry semester and course dates", () => {
    const [a, b] = cleanCatalog({ semesterStartDate: "2026-10-25", semesterEndDate: "2027-01-20", courses: [course(), course({ code: "2222222", startDate: "2026-12-01", endDate: "bad" })] });
    expect([a.startDate, a.endDate, b.startDate, b.endDate]).toEqual(["2026-10-25", "2027-01-20", "2026-12-01", "2027-01-20"]);
    const set = timetableItems([course({ startDate: "2026-12-01", endDate: "2027-01-05" })], { "02340218": "11" }, { ...o, startIso: "2026-10-18", endIso: "2027-01-22", by: "catalog" });
    expect([set.classes[0].from, set.classes[0].until]).toEqual(["2026-12-01", "2027-01-05"]);
    expect(timetableItems([course({ startDate: "2026-12-01" })], { "02340218": "11" }, { ...o, startIso: "2026-10-18", endIso: "2027-01-22", by: "user" }).classes[0].from).toBe("2026-10-18");
  });
});

describe("nothing before the start or after the end", () => {
  const b = resolveBounds({ term: fall }), set = timetableItems([course()], { "02340218": "11" }, { ...o, ...b });
  it("day, week, month and home agenda; exams stay on their dates", () => {
    const all = expandClasses(set.classes, new Date(2026, 7, 1).getTime(), 800).map((x) => x.start);
    expect(all).toHaveLength(14); expect(Math.min(...all)).toBe(new Date(2026, 9, 18, 10, 30).getTime()); expect(Math.max(...all)).toBe(new Date(2027, 0, 17, 10, 30).getTime());
    const agenda = (d: Date) => agendaRows(d, set.classes, [], new Map(), () => false, "en", (k) => k).length;
    expect([new Date(2026, 9, 11), new Date(2026, 9, 18), new Date(2027, 0, 24), new Date(2027, 9, 17)].map(agenda)).toEqual([0, 1, 0, 0]);
    expect(set.exams.map((e) => new Date(e.due * 1000).toDateString())).toEqual([new Date(2027, 1, 5).toDateString(), new Date(2027, 2, 1).toDateString()]);
  });
  it("a timetable row with no last day still stops", () => {
    expect(classInWeek(slot({ from: "2026-10-18" }), new Date(2026, 11, 6))).toBe(true); expect(classInWeek(slot({ from: "2026-10-18" }), new Date(2027, 2, 7))).toBe(false); expect(classInWeek(slot({}), new Date(2028, 2, 5))).toBe(false);
  });
  it("every weekly rule for phones and Google has an UNTIL", () => {
    const ics = timetableIcs([course(), course({ code: "2222222", endDate: "2026-10-17" })], { "02340218": "11", "2222222": "11" }, b);
    expect(ics.match(/RRULE:FREQ=WEEKLY[^\r]*/g)).toEqual(Array(ics.split("BEGIN:VEVENT").length - 1).fill("RRULE:FREQ=WEEKLY;UNTIL=20270122T235959Z"));
    const ev = buildEvents([set.classes[0], slot({ id: "typed", source: "manual" })], [], { tz: "Asia/Jerusalem", site: "https://x/", now: new Date(2026, 10, 3), deadlinePrefix: "" });
    expect(ev.map((e) => e.body.recurrence)).toEqual(Array(2).fill(["RRULE:FREQ=WEEKLY;UNTIL=20270122T235959Z"]));
  });
  it("an imported .ics keeps its dates", () => {
    const back = parseIcs(timetableIcs([course()], { "02340218": "11" }, b)); expect([back[0].from, back[0].until]).toEqual(["2026-10-18", "2027-01-22"]);
    const e = (d: string, rule = "") => `BEGIN:VEVENT\nSUMMARY:X\nDTSTART:${d}T100000\nDTEND:${d}T110000\n${rule}END:VEVENT\n`;
    const dates = (s: string) => parseIcs(s).map((x) => [x.from, x.until]);
    expect(dates(e("20261025") + e("20261101") + e("20261213"))).toEqual([["2026-10-25", "2026-12-13"]]);
    expect(dates(e("20261025"))).toEqual([["2026-10-25", "2027-01-22"]]); // one sample week
    expect(dates(e("20261025", "RRULE:FREQ=WEEKLY\n"))).toEqual([["2026-10-25", "2027-01-22"]]);
    expect(dates(e("20261025", "RRULE:FREQ=WEEKLY;COUNT=3\n"))).toEqual([["2026-10-25", "2026-11-14"]]);
  });
});

describe("rows from older versions", () => {
  beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });
  it("are shortened once; typed classes, tasks and exams aren't touched", async () => {
    const typed = slot({ id: "cls:1", source: "manual" }), task: PlannerItem = { ...exam("2027-06-01"), id: "p", kind: "task", source: undefined };
    await db.classes.bulkPut([slot({}), slot({ id: "tt:a:1::1:600", from: "2026-10-28", until: "2027-03-23" }), slot({ id: "tt:b:1::1:600", from: "2026-10-18", until: "2027-01-18" }), typed]);
    await db.plannerItems.bulkPut([exam("2027-01-29"), task]);
    expect(await trimTimetable()).toBe(2);
    const by = new Map((await db.classes.toArray()).map((c) => [c.id, c]));
    expect([...by.values()].filter((c) => c.source === "timetable").map((c) => [c.from, c.until]).sort()).toEqual([["2026-10-18", "2027-01-18"], ["2026-10-18", "2027-01-22"], ["2026-10-28", "2027-01-28"]]);
    expect(by.get("cls:1")).toEqual(typed); expect(await db.plannerItems.get("p")).toEqual(task); expect((await db.plannerItems.get("tt-e"))!.due).toBe(exam("2027-01-29").due);
    expect(await trimTimetable()).toBe(0);
  });
  it("long dates the student chose stay", () => { expect(trimLegacy([slot({ from: "2026-10-18", until: "2027-06-30", bound: "user" })], [])).toEqual([]); });
  it("changing the dates moves the same rows", async () => {
    await db.classes.bulkPut([slot({ from: "2026-10-18", until: "2027-01-22" }), slot({ id: "tt:other:1::1:600", from: "2026-10-18", until: "2027-01-22" })]);
    expect(await moveImported(["02340218"], { startIso: "2026-10-25", endIso: "2027-01-15", by: "user" })).toBe(1);
    expect(await db.classes.count()).toBe(2); expect(await db.classes.get("tt:02340218:11::0:630")).toMatchObject({ from: "2026-10-25", until: "2027-01-15", bound: "user" });
    expect(addIso("2026-12-31", 1)).toBe("2027-01-01");
  });
});
