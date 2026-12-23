import { describe, expect, it } from "vitest";
import { behind, buildEvents, eventId, marksOf } from "../src/calendar/gcal";
import type { ClassSlot } from "../src/db/db";
import type { DueItem } from "../src/reminders";

const o = { tz: "Asia/Jerusalem", site: "https://havruta-app.github.io/", now: new Date(2026, 10, 4), deadlinePrefix: "⏰" };
const cls: ClassSlot = { id: "tt:1", title: "DS1 · Lecture", day: 0, start: "10:30", end: "12:30", kind: "lecture", location: "Taub 2", source: "timetable", from: "2026-10-25", until: "2027-01-22", updatedAt: 1 };

describe("Google Calendar events", () => {
  it("weekly classes repeat until the semester ends", () => {
    const [e] = buildEvents([cls], [], o);
    expect(e.body.start).toEqual({ dateTime: "2026-10-25T10:30:00", timeZone: "Asia/Jerusalem" });
    expect(e.body.end).toEqual({ dateTime: "2026-10-25T12:30:00", timeZone: "Asia/Jerusalem" });
    expect(e.body.recurrence).toEqual(["RRULE:FREQ=WEEKLY;UNTIL=20270122T235959Z"]);
    expect(e.body.location).toBe("Taub 2");
    expect(buildEvents([{ ...cls, deleted: true }], [], o)).toHaveLength(0);
  });
  it("deadlines, all-day exams, done items skipped", () => {
    const due: DueItem[] = [
      { id: "a1", courseId: "c", courseName: "DS1", name: "HW 3", due: Date.UTC(2026, 10, 10, 21, 59) / 1000, kind: "assign", url: "#/course/c" } as DueItem,
      { id: "x", courseId: "", courseName: "", name: "Moed A · DS1", due: new Date(2027, 1, 5).getTime() / 1000, kind: "personal-exam", url: "#/calendar", personal: { id: "x", kind: "exam", allDay: true, done: false } } as DueItem,
      { id: "y", courseId: "", courseName: "", name: "done", due: 1, kind: "external", url: "#", personal: { id: "y", kind: "task", done: true } } as DueItem,
    ];
    const ev = buildEvents([], due, o);
    expect(ev).toHaveLength(2);
    expect(ev[0].body.summary).toBe("⏰ HW 3");
    expect(String(ev[0].body.description)).toContain("https://havruta-app.github.io/#/course/c");
    expect(ev[1].body.start).toEqual({ date: "2027-02-05" });
    expect(ev[1].body.end).toEqual({ date: "2027-02-06" });
  });
  it("every event carries its own reminders, counted from its start", () => {
    const due = [
      { id: "a", courseId: "c", courseName: "C", name: "HW", due: 1_800_000_000, kind: "assign", url: "#/x" },
      { id: "e", courseId: "", courseName: "", name: "Exam", due: new Date(2027, 1, 5).getTime() / 1000, kind: "personal-exam", url: "#/x", personal: { id: "e", kind: "exam", allDay: true, done: false } },
      { id: "m", courseId: "", courseName: "", name: "Meet", due: 1_800_000_000, kind: "personal-meeting", url: "#/x", personal: { id: "m", kind: "meeting", done: false, remindMin: 20 } },
    ] as DueItem[];
    const mins = (e: { body: Record<string, unknown> }) => (e.body.reminders as { useDefault: boolean; overrides: { minutes: number }[] }).overrides.map((x) => x.minutes);
    const [c, a, e, m] = buildEvents([cls], due, { ...o, offsets: [72, 24, 6, 1], classMin: 15 });
    expect([mins(c), mins(a), mins(e), mins(m)]).toEqual([[15], [4290, 1410, 330, 30], [3780, 900], [20]]);
    expect(mins(buildEvents([cls], [], o)[0])).toEqual([]);
  });
  it("tells when Google rings by an old list", () => {
    const item = (id: string, due: number) => ({ id, due }) as DueItem, D = 86400, was = marksOf([cls], [item("a", 2 * D), item("b", 3 * D), item("far", 60 * D)], 1);
    expect(behind(was, marksOf([cls], [item("a", 2 * D), item("b", 3 * D), item("far", 61 * D)], 1), D)).toBe(0);
    expect(behind(was, marksOf([cls], [item("b", 4 * D), item("new", 5 * D)], 1), D)).toBe(3);
    expect(behind(was, marksOf([{ ...cls, start: "11:30" }], [item("a", 2 * D), item("b", 3 * D)], 2), D)).toBe(2);
  });
  it("event ids are stable and valid for Google", async () => {
    const a = await eventId("class:tt:1");
    expect(a).toBe(await eventId("class:tt:1"));
    expect(a).not.toBe(await eventId("class:tt:2"));
    expect(a).toMatch(/^[0-9a-v]{5,1024}$/);
  });
});

import { todayCount } from "../src/pwa/badge";
describe("app badge", () => {
  it("counts today's open items only", () => {
    const now = new Date(2026, 10, 4, 9, 0);
    const at = (h: number, d = 0) => new Date(2026, 10, 4 + d, h).getTime() / 1000;
    expect(todayCount([{ due: at(12) }, { due: at(23) }, { due: at(12), personal: { done: true } }, { due: at(8) }, { due: at(10, 1) }], now)).toBe(2);
  });
});
