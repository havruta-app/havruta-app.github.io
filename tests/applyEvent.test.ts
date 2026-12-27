import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { applyEvent, assignmentFor, withTargets } from "../src/calendar/applyEvent";
import { extractCandidates, type Candidate } from "../src/calendar/extract";
import { vault } from "../src/crypto/vault";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";
import { CLEARED, FEEDBACK_MAX, forget, learn, sendersOf } from "../src/algorithms/feedback";
import { classInWeek, db } from "../src/db/db";
import { getOverrides } from "../src/reminders";

const now = new Date(), day = (n: number) => { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dm = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;
const msg = (id: string, text: string, ago = 1, subject = "עדכון") => ({ id, courseId: "c", subject, text, created: now.getTime() / 1000 - ago * 3600 });
const only = (...m: ReturnType<typeof msg>[]): Candidate[] => extractCandidates(m, { now });
beforeEach(async () => { for (const t of db.tables) await t.clear(); });

describe("one list out of many messages", () => {
  it("a later message moves an exam: the old date is not offered", () => {
    const c = only(msg("a", `המבחן יתקיים ב-${dm(day(10))} בשעה 9:00`, 50), msg("b", `המבחן נדחה מ-${dm(day(10))} ל-${dm(day(17))}`));
    expect(c.map((x) => [x.intent, x.date, x.oldDate])).toEqual([["move", iso(day(17)), iso(day(10))]]);
  });
  it("an announcement and its email are one; a cancelled class is not also a meeting", () => {
    const t = `ההרצאה ב-${dm(day(3))} מבוטלת עקב מחלה, נשלים בהמשך`;
    expect(only(msg("a", t), msg("mail:a", t, 2)).map((x) => x.intent)).toEqual(["cancel"]);
  });
  it("the same event told twice, once with the hour, is one", () => {
    expect(only(msg("a", `הבוחן ב-${dm(day(5))}`), msg("b", `תזכורת: הבוחן ייערך ב-${dm(day(5))} בשעה 10:00`, 30))).toHaveLength(1);
  });
});

describe("approving, and taking it back", () => {
  it("cancels a class on that day only", async () => {
    const d = day(3); await db.classes.put({ id: "k", courseId: "c", title: "x", day: d.getDay(), start: "10:00", end: "12:00", kind: "lecture", source: "manual", updatedAt: 1 });
    const done = await applyEvent(only(msg("a", `ההרצאה ב-${dm(d)} מבוטלת`))[0], "");
    let k = (await db.classes.get("k"))!; expect([classInWeek(k, d), classInWeek(k, day(10))]).toEqual([false, true]);
    await done.undo(); k = (await db.classes.get("k"))!; expect(classInWeek(k, d)).toBe(true);
  });
  it("moves the exam that is in the calendar, keeping its hour", async () => {
    const at = day(10); at.setHours(9, 30); await db.plannerItems.put({ id: "p", kind: "exam", title: "מבחן", courseId: "c", due: at.getTime() / 1000, endAt: at.getTime() / 1000 + 10800, checklist: [], status: "todo", updatedAt: 1 });
    const done = await applyEvent(only(msg("a", `המבחן נדחה מ-${dm(day(10))} ל-${dm(day(17))}`))[0], "");
    const p = (await db.plannerItems.get("p"))!, d = new Date(p.due * 1000); expect([iso(d), d.getHours(), p.endAt! - p.due]).toEqual([iso(day(17)), 9, 10800]);
    await done.undo(); expect((await db.plannerItems.get("p"))!.due).toBe(at.getTime() / 1000); expect(await db.plannerItems.count()).toBe(1);
  });
  it("more time goes to the right assignment as a personal date, once", async () => {
    const due = Math.floor(day(4).getTime() / 1000), a = (id: string, name: string) => ({ id, courseId: "c", assignId: 1, name, duedate: due }) as never;
    await db.assignments.bulkPut([a("a2", "תרגיל בית 2"), a("a3", "תרגיל בית 3")]);
    const list = await withTargets(only(msg("a", "ניתנה הארכה של 48 שעות לתרגיל 3")));
    expect(list.map((x) => [x.target, x.date])).toEqual([["a3", iso(day(6))]]);
    const done = await applyEvent(list[0], ""); expect((await getOverrides()).a3.customDue).toBe(due + 48 * 3600);
    expect(await withTargets(only(msg("a", "ניתנה הארכה של 48 שעות לתרגיל 3")))).toEqual([]);
    await done.undo(); expect(await getOverrides()).toEqual({});
  });
  it("does not guess an assignment", () => {
    const o = [{ id: "1", name: "תרגיל 1", duedate: 1 }, { id: "2", name: "תרגיל 2", duedate: 1 }];
    expect(assignmentFor("הארכה לכולם", o)).toBeNull(); expect(assignmentFor("הארכה לתרגיל 7", [o[0]])).toBeNull(); expect(assignmentFor("הארכה לכולם", [o[0]])).toBe("1");
  });
});

describe("what the student corrected", () => {
  it("remembers a sender's course, not one put in two courses, and is capped", async () => {
    const m = (from: string, want: string) => learn({ task: "mail", text: "x", said: "", want, from });
    await m("a@x", "c1"); await m("b@x", "c1"); await new Promise((r) => setTimeout(r, 3)); await m("b@x", "c2");
    expect([...(await sendersOf())]).toEqual([["a@x", "c1"]]);
    await db.algoFeedback.bulkPut(Array.from({ length: FEEDBACK_MAX }, (_, i) => ({ id: `f${i}`, task: "date" as const, at: i, text: "", said: "", want: "" }))); await m("z@x", "c1");
    expect(await db.algoFeedback.count()).toBe(FEEDBACK_MAX);
  });
  it("cleared once, stays cleared: older corrections from a backup do not come back, newer ones do", async () => {
    await vault.create("a long enough passphrase");
    await learn({ task: "mail", text: "old", said: "", want: "c1", from: "a@x" });
    const before = await exportSnapshot(); await new Promise((r) => setTimeout(r, 3));
    await forget(); expect(await db.algoFeedback.count()).toBe(0);
    await importSnapshot(before); expect(await db.algoFeedback.count()).toBe(0);
    const cleared = await exportSnapshot(); await new Promise((r) => setTimeout(r, 3));
    for (const t of db.tables) if (t.name !== "kv") await t.clear();
    await db.kv.where("key").equals(CLEARED).delete(); await db.algoFeedback.put({ id: "o", task: "mail", at: 5, text: "", said: "", want: "c1" }); await learn({ task: "mail", text: "new", said: "", want: "c2" });
    await importSnapshot(cleared); expect((await db.algoFeedback.toArray()).map((f) => f.text)).toEqual(["new"]); // the other device
  });
});
