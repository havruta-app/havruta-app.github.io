// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import "../src/i18n";
import { calStyle, calendarLook } from "../src/calendar/look";
import { timetableItems } from "../src/schedule/toCalendar";
import { planTones, setCourseTones, toneOf } from "../src/components/ui/palette";
import { db, type ClassSlot, type Course, type PlannerItem } from "../src/db/db";
import { MonthView, dayRows } from "../src/pages/PlannerViews";
import type { DueItem } from "../src/reminders";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ds = { id: "a:1", accountId: "a", moodleId: 1, fullname: "Data Structures", shortname: "DS", courseHash: "hash-ds" } as Course;
const calc = { id: "a:2", accountId: "a", moodleId: 2, fullname: "Calculus", shortname: "C", courseHash: "hash-calc" } as Course;
const slot = (p: Partial<ClassSlot>): ClassSlot => ({ id: "c", title: "Data Structures", day: 2, start: "10:30", end: "12:30", kind: "lecture", source: "manual", updatedAt: 1, courseId: "a:1", ...p });
const due = (p: Partial<DueItem>): DueItem => ({ id: "d", courseId: "a:1", courseName: "Data Structures", name: "HW 1", due: 0, kind: "assign", url: "#/course/a", ...p });
const plan = { code: "02340218", name: "Algorithms", credits: 3, groups: [{ id: "11", lessons: [{ day: 0, start: 600, end: 720, type: "הרצאה" }, { day: 1, start: 600, end: 660, type: "תרגול" }] }], examA: "2027-02-01", examB: "" };

beforeAll(() => setCourseTones([ds, calc]));

describe("calendar colors", () => {
  it("everything of one course has that course's color, whatever it is", () => {
    const look = calendarLook([ds, calc]), tone = toneOf("hash-ds");
    for (const kind of ["lecture", "tutorial", "lab", "other"] as const) expect(look.ofClass(slot({ kind })).tone).toBe(tone);
    expect(look.ofDue(due({})).tone).toBe(tone);
    expect(look.ofDue(due({ personal: { id: "p", kind: "task", done: false } })).tone).toBe(tone);
    expect(look.ofStudy({ courseId: "a:1" }).tone).toBe(tone);
    expect(toneOf("hash-calc")).not.toBe(tone);
  });
  it("items with no course have a color of their own kind, never grey", () => {
    const look = calendarLook([ds]), of = (kind: "homework" | "task" | "meeting" | "exam") => look.ofDue(due({ courseId: "", courseName: "", personal: { id: "p", kind, done: false } })).tone;
    expect(new Set([of("homework"), of("task"), of("meeting"), of("exam")]).size).toBe(4);
    expect([of("homework"), of("task"), of("meeting"), of("exam")]).not.toContain("slate");
  });
  it("lecture, tutorial, lab, deadline and exam each have a shape", () => {
    const s = (type: Parameters<typeof calStyle>[0]["type"]) => { const x = calStyle({ type, tone: "sky" }); return `${x.borderInlineStart}|${x.background}|${x.border}|${x.boxShadow}`; };
    expect(new Set([s("lecture"), s("tutorial"), s("lab"), s("deadline"), s("exam"), s("study")]).size).toBe(6);
  });
  it("lectures, tutorials and exams imported from the timetable match it", () => {
    const set = timetableItems([plan as never], { "02340218": "11" }, { startIso: "2026-10-25", endIso: "2027-01-25", classes: true, exams: true, examLabel: (w) => w });
    expect(set.classes.map((c) => c.kind)).toEqual(["lecture", "tutorial"]);
    const look = calendarLook([ds], set.classes), want = planTones(["02340218"]).get("02340218");
    expect(set.classes.map((c) => look.ofClass(c).tone)).toEqual([want, want]);
    for (const x of set.exams) expect(look.ofDue(due({ id: `plan:${x.id}`, courseId: "", courseName: "", personal: { id: x.id, kind: "exam", done: false } })).tone).toBe(want);
  });
  it("a class shows only in its teaching weeks", () => {
    const look = calendarLook([ds]), c = slot({ from: "2026-10-25", until: "2027-01-25" }), at = (iso: string) => dayRows(new Date(`${iso}T00:00:00`), { due: [], blocks: [], classes: [c] }, look, (x) => x.title, "en").length;
    expect(at("2026-12-22")).toBe(1); expect(at("2027-03-02")).toBe(0);
  });
});

describe("month view", () => {
  it("draws every item in its color, and the same color in the day sheet", async () => {
    const at = (h: number) => new Date(2026, 11, 22, h).getTime() / 1000; // a Tuesday
    await db.courses.bulkPut([ds, calc]);
    await db.classes.bulkPut([slot({ id: "c1" }), slot({ id: "c2", kind: "tutorial", start: "16:30", end: "17:30", courseId: "a:2", title: "Calculus" })]);
    await db.assignments.put({ id: "a:1:9", courseId: "a:1", moodleId: 9, name: "HW AVL", duedate: at(23) } as never);
    const item = (p: Partial<PlannerItem>): PlannerItem => ({ id: "x", title: "x", due: at(9), checklist: [], status: "todo", updatedAt: 1, ...p });
    await db.plannerItems.bulkPut([item({ id: "t1", title: "Print sheet", kind: "task" }), item({ id: "e1", title: "Quiz", kind: "exam", courseId: "a:2", due: at(18) }), item({ id: "m1", title: "Office hours", kind: "meeting", due: at(13) })]);
    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host), none = () => {};
    await act(async () => { root.render(<MonthView sees={() => true} month={new Date(2026, 11, 1)} onPickDay={none} onOpenItem={none} onOpenWeek={none} onMoodleDrop={none} />); });
    const cell = () => document.querySelector('[data-day="2026-11-22"]')!;
    for (let i = 0; i < 40 && cell().querySelectorAll("[data-type]").length < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
    const chips = [...cell().querySelectorAll<HTMLElement>("[data-type]")].map((e) => [e.dataset.type, e.dataset.tone]);
    expect(chips).toEqual([["exam", toneOf("hash-calc")], ["task", "teal"], ["meeting", "sky"], ["deadline", toneOf("hash-ds")]]);
    for (const e of cell().querySelectorAll<HTMLElement>("[data-type]")) expect(e.getAttribute("style")).toContain("--course-accent");
    const more = [...cell().querySelectorAll("button")].find((b) => b.textContent?.includes("+2"))!;
    await act(async () => more.click());
    const rows = [...document.querySelectorAll<HTMLElement>('[role="dialog"] li[data-tone]')].map((e) => e.dataset.tone);
    expect(rows).toEqual([toneOf("hash-calc"), "teal", "sky", toneOf("hash-ds"), toneOf("hash-ds"), toneOf("hash-calc")]);
    await act(async () => root.unmount());
  });
});
