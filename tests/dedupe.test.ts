/** The same work under another name, and several steps in one click (names replaced). */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { applyAll, sortOut } from "../src/calendar/applyEvent";
import { extractCandidates, type SourceMsg } from "../src/calendar/extract";
import { alike, extractEntitySignature as sig, sameWork, signaturesIn } from "../src/algorithms/entitySignature";
import { classOn, db, type PlannerItem } from "../src/db/db";
import { getOverrides } from "../src/reminders";

const NOW = new Date("2026-12-27T10:00"), sec = (d: string) => +new Date(d) / 1000; // a Sunday
let n = 0;
const msg = (text: string, sent = "2026-12-27T09:00", subject = "עדכון"): SourceMsg => ({ id: `m${n++}`, courseId: "c", subject, text, created: sec(sent) });
const look = (text: string | SourceMsg, sent?: string, subject?: string, dismissed: string[] = []) => sortOut(extractCandidates([typeof text === "string" ? msg(text, sent, subject) : text], { now: NOW, dismissed: new Set(dismissed) }), NOW);
const hw = (id: string, name: string, due: string, extra = {}) => ({ id, courseId: "c", assignId: 1, name, duedate: sec(due), ...extra }) as never;
const mine = (p: Partial<PlannerItem> & { due: number }): PlannerItem => ({ id: "p", kind: "homework", title: "x", courseId: "c", checklist: [], status: "todo", updatedAt: +NOW, ...p });
const lecture = { id: "lec", courseId: "c", title: "מערכות לומדות", day: 1, start: "10:30", end: "12:30", kind: "lecture" as const, source: "manual" as const, updatedAt: 1 };
beforeEach(async () => { for (const t of db.tables) await t.clear(); });

describe("one name for the same work", () => {
  it.each([
    ["hw:4", ["HW4", "HW 4", "hw#4", "Homework 4", "Ex 4", "Ex.4", "Assignment 4", "Problem Set 4", "תרגיל בית 4", "תרגיל 4", 'ת"ב 4', "ת״ב 4", "תב 4", "מטלה 4", "מטלה מס' 4", 'ש"ב 4', "גיליון 4", "הגשת תרגיל בית 4 – מיון", "לתרגיל בית 4 עד 7/1", "HW 04"]],
    ["wet:2", ["Wet 2", "תרגיל רטוב 2", "רטוב 2", "תרגיל בית רטוב 2", "HW2 wet", "HW2 - Wet", "Wet HW 2", "Programming assignment 2", "תרגיל תכנות 2"]],
    ["dry:2", ["Dry 2", "תרגיל יבש 2", "יבש 2", "HW 2 (dry)"]],
    ["lab:3", ["Lab 3", "מעבדה 3", 'דו"ח מעבדה 3', "דוח מעבדה 3", "Lab report 3"]],
    ["quiz:1", ["Quiz 1", "בוחן 1", "בוחן מס' 1"]], ["midterm", ["Midterm", "בוחן אמצע", "מבחן אמצע", "אמצע סמסטר"]],
    ["exam:a", ["Moed A", "מועד א", "מועד א׳", "Final", "Final exam", "מבחן סופי"]], ["exam:b", ["מועד ב׳", "Moed B"]], ["midterm:b", ["בוחן אמצע מועד ב"]],
  ])("%s", (want, all) => { for (const x of all) expect([x, sig(x)]).toEqual([x, want]); });
  it("is not found where there is none", () => {
    for (const x of ["תרגיל 4.2", "הגשה עד 7.1", "תרגול 4", "הרצאה 4", "מועד הגשה", "Final project", "final grade", "Programming 1", "פרק 3", "להגיש עד 12:30", "שבוע 4", "matlab 3", "index 4"]) expect([x, sig(x)]).toEqual([x, null]);
  });
  it("wet and dry parts are never each other, and a plain number may be either", () => {
    expect([sameWork("hw:2", "wet:2"), sameWork("wet:2", "dry:2"), sameWork("hw:2", "hw:3"), sameWork("hw:3", "lab:3")]).toEqual([true, false, false, false]);
    expect(signaturesIn("HW3 ותרגיל בית 4, HW3")).toEqual(["hw:3", "hw:4"]);
    expect([alike("להעלות את הפרויקט הסופי עד מחר", "הגשת פרויקט סופי"), alike("להעלות את הדוח", "הגשת פרויקט סופי"), alike("הגשה מחר", "הגשה")]).toEqual([true, false, false]);
  });
});

describe("already in the calendar", () => {
  it("תרגיל בית 4 is Moodle's HW4", async () => {
    await db.assignments.bulkPut([hw("a4", "HW4", "2026-12-28T23:59"), hw("a5", "HW5", "2027-01-11T23:59")]);
    const r = await look("הגשה של מערכות לומדות תרגיל בית 4 עד למחר");
    expect(r.active).toEqual([]); expect(r.have.map((x) => [x.name, x.date, x.time])).toEqual([["HW4", "2026-12-28", "23:59"]]);
  });
  it("and the one the student typed, with or without its course", async () => {
    for (const courseId of ["c", undefined]) {
      await db.plannerItems.put(mine({ title: "הגשת תרגיל בית 7", courseId, due: sec("2027-01-07T23:59"), allDay: true }));
      const r = await look("תרגיל בית 7 באותות אקראיים פתוח עד יום חמישי 7/1/2027"); expect(r.active).toEqual([]); expect(r.have.map((x) => [x.name, x.date])).toEqual([["הגשת תרגיל בית 7", "2027-01-07"]]);
    }
  });
  it("another date changes that very item", async () => {
    await db.assignments.put(hw("a4", "HW4", "2026-12-28T23:59"));
    const { active: [c], have } = await look("תרגיל בית 4 להגשה עד 30.12 בשעה 12:00"); expect(have).toEqual([]);
    expect([c.intent, c.target, c.title, c.was, c.date, c.start]).toEqual(["extend", "a4", "HW4", "2026-12-28 23:59", "2026-12-30", "12:00"]);
    const r = await applyAll([{ c, notes: "" }]); expect((await getOverrides()).a4.customDue).toBe(sec("2026-12-30T12:00")); expect(await db.plannerItems.count()).toBe(0);
    expect((await look("תרגיל בית 4 להגשה עד 30.12 בשעה 12:00")).have).toHaveLength(1); await r.undo(); expect(await getOverrides()).toEqual({});
  });
  it("the dry part does not hide the wet one, nor exercise 4 exercise 5 of the same day", async () => {
    await db.assignments.bulkPut([hw("d", "HW2 - Dry", "2026-12-31T23:59"), hw("a4", "HW4", "2026-12-31T23:59")]);
    expect((await look("יש להגיש את תרגיל רטוב 2 עד 31.12")).active.map((x) => x.intent)).toEqual(["new"]);
    expect((await look("יש להגיש את תרגיל בית 5 עד 31.12")).active.map((x) => x.intent)).toEqual(["new"]);
    expect((await look("יש להגיש את תרגיל בית 2 עד 31.12")).have.map((x) => x.name)).toEqual(["HW2 - Dry"]);
    const both = await sortOut(extractCandidates([msg("יש להגיש את תרגיל בית 4 עד 31.12"), msg("יש להגיש את תרגיל בית 5 עד 31.12")], { now: NOW }), NOW); expect([both.active.length, both.have.map((x) => x.name)]).toEqual([1, ["HW4"]]);
  });
  it("only some of the work in one sentence is known: it is still offered", async () => {
    await db.assignments.put(hw("a3", "HW3", "2026-12-31T23:59")); expect((await look("יש להגיש את תרגיל 3 ואת תרגיל 4 עד 31.12")).active).toHaveLength(1);
  });
  it("another course's HW4 is another thing", async () => {
    await db.assignments.put(hw("a4", "HW4", "2026-12-28T23:59", { courseId: "other" })); expect((await look("תרגיל בית 4 להגשה עד מחר")).active.map((x) => x.intent)).toEqual(["new"]);
  });
  it("exams: Moed A by its name, moved when the date is another one, and never Moed B", async () => {
    await db.plannerItems.bulkPut([mine({ id: "a", kind: "exam", title: "מבני נתונים · Moed A", due: sec("2027-01-19T09:00"), endAt: sec("2027-01-19T12:00") }), mine({ id: "b", kind: "exam", title: "מבני נתונים · Moed B", due: sec("2027-02-16T09:00"), endAt: sec("2027-02-16T12:00") })]);
    expect((await look("מועד א׳ של הבחינה יתקיים ב-19.1 בשעה 9:00")).have.map((x) => x.name)).toEqual(["מבני נתונים · Moed A"]);
    const { active: [c] } = await look("מועד ב׳ של הבחינה יתקיים ב-18.2 בשעה 13:00"); expect([c.intent, c.target, c.oldDate, c.date]).toEqual(["move", "plan:b", "2027-02-16", "2027-02-18"]);
    const r = await applyAll([{ c, notes: "" }]); const p = (await db.plannerItems.get("b"))!; expect([p.due, p.endAt]).toEqual([sec("2027-02-18T13:00"), sec("2027-02-18T16:00")]); expect(await db.plannerItems.count()).toBe(2);
    await r.undo(); expect((await db.plannerItems.get("b"))!.due).toBe(sec("2027-02-16T09:00"));
  });
});

describe("one message, one card", () => {
  const TEXT = "ביטול הרצאה של ד״ר כהן מחר. ניתן להגיע להרצאה של פרופ׳ לוי שתתקיים ב-2:30 עד 4:30";
  it("the cancelled class and the one instead are two steps, saved and taken back together", async () => {
    await db.classes.put(lecture); const m = msg(TEXT), { active } = await look(m);
    expect(active.map((c) => [c.intent, !!c.optional, c.date, c.allDay ? "" : `${c.start}-${c.end}`, c.source.id === m.id]).sort()).toEqual([["cancel", false, "2026-12-28", "", true], ["new", true, "2026-12-28", "14:30-16:30", true]]);
    const r = await applyAll([...active].reverse().map((c) => ({ c, notes: "" }))); expect(r.done).toHaveLength(2);
    expect((await db.classes.get("lec"))!.off).toEqual(["2026-12-28"]); expect((await db.plannerItems.toArray()).map((p) => [p.kind, p.due, p.deleted])).toEqual([["meeting", sec("2026-12-28T14:30"), undefined]]);
    const again = await look(m); expect(again.active).toEqual([]); expect(again.have.map((x) => x.state ?? x.time).sort()).toEqual(["14:30", "cancelled"]);
    await r.undo(); expect((await db.classes.get("lec"))!.off).toBeUndefined(); expect((await db.plannerItems.toArray()).every((p) => p.deleted)).toBe(true); expect((await look(m)).active).toHaveLength(2);
  });
  it("after only the cancellation, only the class instead is still offered", async () => {
    await db.classes.put(lecture); const m = msg(TEXT), c = (await look(m)).active.find((x) => x.intent === "cancel")!;
    await applyAll([{ c, notes: "" }]);
    for (const dismissed of [[], [c.key]]) expect((await look(m, undefined, undefined, dismissed)).active.map((x) => x.optional)).toEqual([true]);
  });
  it("a make-up class is a step of its own, even on the same day, and not an optional one", async () => {
    await db.classes.put(lecture);
    for (const t of ["ההרצאה מחר מבוטלת. שיעור השלמה יתקיים ביום חמישי בשעה 16:00", "ההרצאה מחר מבוטלת. שיעור השלמה יתקיים מחר בשעה 18:00", "Tomorrow's lecture is cancelled. A make-up class will be held on Thursday at 16:00"]) expect((await look(t)).active.map((c) => [c.intent, c.optional]).sort()).toEqual([["cancel", undefined], ["new", undefined]]);
  });
  it("all or nothing: when one step fails, none is kept", async () => {
    await db.classes.put(lecture); const { active } = await look(TEXT), bad = { ...active.find((c) => c.optional)!, get title(): string { throw new Error("x"); } };
    await expect(applyAll([{ c: active.find((c) => c.intent === "cancel")!, notes: "" }, { c: bad, notes: "" }])).rejects.toThrow(); expect((await db.classes.get("lec"))!.off).toBeUndefined();
  });
  it("an offer on a day of its own keeps that day; without an hour it stays a remark", async () => {
    await db.classes.put(lecture);
    expect((await look("ההרצאה מחר מבוטלת. לחלופין אפשר להצטרף להרצאה ביום רביעי בשעה 4")).active.filter((c) => c.optional).map((c) => [c.date, c.start])).toEqual([["2026-12-30", "16:00"]]);
    const { active } = await look("ההרצאה מחר מבוטלת. ניתן להגיע להרצאה של הקבוצה השנייה"); expect(active).toHaveLength(1); expect(active[0].alt?.time).toBeNull();
  });
  it("says when there is no timetable to change", async () => {
    expect((await look(TEXT)).noClasses).toBe(true); await db.classes.put(lecture); expect((await look(TEXT)).noClasses).toBe(false); expect(classOn((await db.classes.get("lec"))!, new Date("2026-12-28T12:00"))?.cancelled).toBeUndefined();
  });
});
