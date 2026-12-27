/** The five things that went wrong with real messages, from the text to the calendar (names replaced). */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { applyEvent, withTargets } from "../src/calendar/applyEvent";
import { extractCandidates, type Candidate } from "../src/calendar/extract";
import { buildEvents } from "../src/calendar/gcal";
import { classOn, db, type ClassSlot } from "../src/db/db";
import { draftFromItem, itemFromDraft } from "../src/planner/personal";
import { dueBetween, getOverrides, onDay } from "../src/reminders";
import { planSync } from "../src/schedule/toCalendar";

const NOW = new Date("2026-12-27T10:00"); // a Sunday
const msg = (text: string, sent = "2026-12-27T09:00", subject = "עדכון") => ({ id: `m${text.length}`, courseId: "c", subject, text, created: +new Date(sent) / 1000 });
const cards = (text: string, sent?: string, subject?: string, now = NOW): Promise<Candidate[]> => withTargets(extractCandidates([msg(text, sent, subject)], { now }), now);
const slot = (p: Partial<ClassSlot>): ClassSlot => ({ id: "lec", courseId: "c", title: "מערכות לומדות", day: 1, start: "10:30", end: "12:30", kind: "lecture", source: "manual", updatedAt: 1, ...p });
const tut = slot({ id: "tut", kind: "tutorial", start: "14:30", end: "15:30", location: "טאוב 3" });
const hw = (id: string, name: string, due: string, extra = {}) => ({ id, courseId: "c", assignId: 1, name, duedate: +new Date(due) / 1000, ...extra }) as never;
const mon = new Date("2026-12-28T12:00"), week = new Date("2027-01-04T12:00");
beforeEach(async () => { for (const t of db.tables) await t.clear(); await db.classes.bulkPut([slot({}), tut]); });

describe("1. a message about a class that is in the timetable", () => {
  it("cancels that very lecture, that day only, and takes it back", async () => {
    const [c, ...rest] = (await cards("ביטול הרצאה של ד״ר כהן מחר. ניתן להגיע להרצאה של פרופ׳ לוי שתתקיים ב-2:30 עד 4:30")).sort((a, b) => +!!a.optional - +!!b.optional);
    expect(rest.map((x) => [x.optional, x.date, x.start, x.end])).toEqual([[true, "2026-12-28", "14:30", "16:30"]]);
    expect([c.intent, c.date, c.slots, c.alt?.time]).toEqual(["cancel", "2026-12-28", [{ id: "lec", kind: "lecture", start: "10:30", end: "12:30" }], { start: "14:30", end: "16:30" }]);
    const done = await applyEvent(c, ""); const k = (await db.classes.get("lec"))!;
    expect([classOn(k, mon)?.cancelled, classOn(k, week)?.cancelled, classOn((await db.classes.get("tut"))!, mon)?.cancelled]).toEqual([true, undefined, undefined]);
    expect(await db.plannerItems.count()).toBe(0);
    expect(await cards("ביטול הרצאה מחר")).toEqual([]); // already crossed out
    await done.undo(); expect(classOn((await db.classes.get("lec"))!, mon)?.cancelled).toBeUndefined();
  });
  it("no such class: a note on the right day, never today", async () => {
    const [c] = await cards("ההרצאה ביום רביעי בוטלה"); expect([c.date, c.slots]).toEqual(["2026-12-30", undefined]);
    const done = await applyEvent(c, ""); expect(done.missing).toBe(true); expect((await db.plannerItems.toArray()).map((p) => [new Date(p.due * 1000).getDate(), p.allDay])).toEqual([[30, true]]);
  });
  it("office hours that are cancelled do not touch the lecture", async () => { expect((await cards("שעות הקבלה מחר מבוטלות"))[0]?.slots).toBeUndefined(); });
  it("a lecture that is in the timetable is not added a second time; a make-up class is", async () => {
    expect(await cards("בהרצאה מחר נפתור שאלות ממבחנים")).toEqual([]); expect(await cards("ההרצאה מחר בשעה 10:30 תתקיים כרגיל")).toEqual([]);
    expect((await cards("הרצאת השלמה מחר בשעה 18:00")).map((x) => [x.intent, x.start])).toEqual([["new", "18:00"]]);
  });
  it("a substitute, a room and an hour change the class of that day", async () => {
    const [c] = await cards("עבור סטודנטים שהולכים לתרגול של ימי שני מחר, 28, דני לא יוכל להגיע לתרגול ויוסי יחליף אותו");
    expect([c.intent, c.change?.what, c.date, c.slots?.map((x) => x.id)]).toEqual(["update", "sub", "2026-12-28", ["tut"]]);
    const done = await applyEvent(c, ""); let k = (await db.classes.get("tut"))!;
    expect([classOn(k, mon)?.change?.what, classOn(k, mon)?.location, classOn(k, week)?.change]).toEqual(["sub", "טאוב 3", undefined]); expect(await db.plannerItems.count()).toBe(0);
    await done.undo(); expect((await db.classes.get("tut"))!.changes).toBeUndefined();
    await applyEvent((await cards("התרגול מחר יתקיים בזום"))[0], ""); expect(classOn((await db.classes.get("tut"))!, mon)?.location).toBe("Zoom");
    await applyEvent((await cards("התרגול מחר הוקדם ל-9:30"))[0], ""); k = (await db.classes.get("tut"))!;
    expect([classOn(k, mon)?.start, classOn(k, mon)?.end, classOn(k, mon)?.location, classOn(k, week)?.start]).toEqual(["09:30", "10:30", "Zoom", "14:30"]);
    const g = buildEvents([k], [], { tz: "Asia/Jerusalem", site: "", now: NOW, deadlinePrefix: "" });
    expect(g.map((x) => x.key)).toEqual(["class:tut", "class:tut:2026-12-28"]); expect((g[0].body.recurrence as string[])[1]).toContain("20261228T1430");
    expect(planSync({ classes: [{ ...k, source: "timetable" }], exams: [] }, { classes: [{ ...tut, source: "timetable" }], exams: [] }).classes[0].changes).toEqual(k.changes);
  });
  it("homework that is in the calendar is not offered again; another date becomes an update", async () => {
    await db.assignments.bulkPut([hw("a5", "תרגיל בית 5", "2026-12-31T11:30"), hw("a6", "תרגיל בית 6", "2027-01-10T23:59")]);
    expect(await cards("מועד ההגשה הוא יום ה׳ לתרגיל בית 5 באתר הקורס, עד 11:30")).toEqual([]);
    expect(await cards("הגשה עד יום חמישי לתרגיל בית")).toEqual([]);
    const [c] = await cards("להגיש את תרגיל בית 6 עד 12.1 בשעה 12:00"); expect([c.intent, c.target, c.was, c.date, c.start]).toEqual(["extend", "a6", "2027-01-10 23:59", "2027-01-12", "12:00"]);
    const done = await applyEvent(c, ""); expect((await getOverrides()).a6.customDue).toBe(+new Date("2027-01-12T12:00") / 1000); expect(await db.plannerItems.count()).toBe(0);
    await done.undo(); expect(await getOverrides()).toEqual({});
    expect((await cards("יש להגיש את תרגיל 7 עד 12.1")).map((x) => [x.intent, x.target])).toEqual([["new", undefined]]);
  });
  it("homework the student typed moves too, and a submitted one is left alone", async () => {
    await db.plannerItems.put({ id: "p", kind: "homework", title: "תרגיל 3", courseId: "c", due: +new Date("2026-12-30T23:59") / 1000, checklist: [], status: "todo", updatedAt: 1 });
    await db.assignments.put(hw("a1", "תרגיל 1", "2026-12-30T23:59", { submissionStatus: "submitted" }));
    const [c] = await cards("יש להגיש את תרגיל 3 עד 3.1 בשעה 12:00"); await applyEvent(c, "");
    expect((await db.plannerItems.get("p"))!.due).toBe(+new Date("2027-01-03T12:00") / 1000);
    expect(await cards("יש להגיש את תרגיל 1 עד 3.1")).toEqual([]);
  });
});

describe("2. dates are read by when the message was sent", () => {
  const ORAL = "נפתחה הרשמה לבחינה בעל פה על תרגיל רטוב 2... הבחינה תתקיים בשבוע שאחרי, בין ה-27 ל-30";
  it("a range of days, not today", async () => {
    const [c, ...rest] = await cards(ORAL, "2026-12-20T10:00", undefined, new Date("2026-12-22T10:00")); expect(rest).toEqual([]);
    expect([c.kind, c.date, c.endDate, c.allDay]).toEqual(["exam", "2026-12-27", "2026-12-30", true]);
    await applyEvent(c, ""); const at = (d: string) => +new Date(d) / 1000;
    const day = async (d: string) => (await dueBetween(at(`${d}T00:00`), at(`${d}T23:59`), true, { spans: true })).filter((x) => onDay(x, new Date(`${d}T12:00`))).length;
    expect([await day("2026-12-26"), await day("2026-12-27"), await day("2026-12-29"), await day("2026-12-30"), await day("2026-12-31")]).toEqual([0, 1, 1, 1, 0]);
    const p = (await db.plannerItems.toArray())[0]; expect(itemFromDraft(draftFromItem(p), p).endAt).toBe(p.endAt);
  });
  it("is offered while it goes on and not after", async () => { expect(await cards(ORAL, "2026-12-20T10:00", undefined, new Date("2026-12-29T10:00"))).toHaveLength(1); expect(await cards(ORAL, "2026-12-20T10:00", undefined, new Date("2026-12-31T10:00"))).toEqual([]); });
  it("tomorrow of an old message is gone, and so is an hour that passed today", async () => {
    expect(await cards("ההרצאה מחר בוטלה", "2026-12-20T10:00")).toEqual([]); expect(await cards("יש להגיש את התרגיל עד היום ב-9:30")).toEqual([]);
  });
  it("next week without a date: a week after what is in the calendar, or the student chooses", async () => {
    expect((await cards("המבחן נדחה לשבוע הבא")).map((x) => [x.date, x.shift])).toEqual([["", 7]]);
    await db.plannerItems.put({ id: "e", kind: "exam", title: "מבחן", courseId: "c", due: +new Date("2026-12-31T09:00") / 1000, endAt: +new Date("2026-12-31T12:00") / 1000, checklist: [], status: "todo", updatedAt: 1 });
    const [c] = await cards("המבחן נדחה לשבוע הבא"); expect([c.oldDate, c.date]).toEqual(["2026-12-31", "2027-01-07"]);
    await applyEvent(c, ""); const p = (await db.plannerItems.get("e"))!; expect([p.due, p.endAt]).toEqual([+new Date("2027-01-07T09:00") / 1000, +new Date("2027-01-07T12:00") / 1000]);
    await db.assignments.put(hw("a3", "תרגיל 3", "2026-12-30T23:59")); expect((await cards("הגשת תרגיל 3 נדחתה לשבוע הבא")).map((x) => [x.target, x.date, x.start])).toEqual([["a3", "2027-01-06", "23:59"]]);
  });
});

describe("4. an hour after \"until\" is a deadline", () => {
  it("is kept as one moment, with no end", async () => {
    const [c] = await cards("מועד ההגשה הוא יום ה׳ לתרגיל בית 5 באתר הקורס, עד 11:30"); expect([c.until, c.start]).toEqual([true, "11:30"]);
    await applyEvent(c, ""); const p = (await db.plannerItems.toArray())[0]; expect([p.due, p.endAt]).toEqual([+new Date("2026-12-31T11:30") / 1000, undefined]);
    expect(itemFromDraft(draftFromItem(p), p).endAt).toBeUndefined(); // opening and saving keeps it a deadline
  });
});
