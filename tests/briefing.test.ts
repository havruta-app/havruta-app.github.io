import { describe, expect, it } from "vitest";
import { agendaRows, daysUntil, urgency } from "../src/components/Briefing";
import { defaultLook, GROUP_COLORS, lookOf } from "../src/social/groupLook";
import type { ClassSlot } from "../src/db/db";
import type { DueItem } from "../src/reminders";

const at = (d: Date, h: number, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return Math.floor(x.getTime() / 1000); };
const now = new Date(2026, 11, 17, 9, 0); // Thursday morning
const plus = (days: number) => { const d = new Date(now); d.setDate(d.getDate() + days); return d; };

describe("urgency pills", () => {
  it("counts calendar days, not 24-hour blocks", () => {
    expect(daysUntil(at(now, 23, 30), now)).toBe(0);
    expect(daysUntil(at(plus(1), 0, 30), now)).toBe(1); // 15 hours away, but tomorrow
    expect(daysUntil(at(plus(5), 12), now)).toBe(5);
  });
  it("is rose today, amber up to three days, quiet after", () => {
    expect(urgency(at(now, 18), now)).toMatchObject({ key: "today", tone: "pill-urgent" });
    expect(urgency(at(plus(1), 18), now)).toMatchObject({ key: "tomorrow", tone: "pill-warn" });
    expect(urgency(at(plus(3), 18), now)).toMatchObject({ key: "days", days: 3, tone: "pill-warn" });
    expect(urgency(at(plus(6), 18), now)).toMatchObject({ key: "days", days: 6, tone: "pill-quiet" });
  });
});

describe("today's agenda", () => {
  const t = (k: string) => k;
  const cls = (over: Partial<ClassSlot>): ClassSlot => ({ id: "c", title: "Lecture", day: now.getDay(), start: "10:30", end: "12:30", kind: "lecture", source: "manual", updatedAt: 0, ...over });
  const due = (over: Partial<DueItem>): DueItem => ({ id: "x", courseId: "a:1", courseName: "DS", name: "HW", due: at(now, 23, 59), kind: "assign", url: "#", ...over });

  it("mixes weekly classes, Moodle deadlines and personal items, in time order", () => {
    const rows = agendaRows(now, [cls({ id: "c1", courseId: "a:1" }), cls({ id: "c2", day: (now.getDay() + 1) % 7 })], [
      due({ id: "m1" }),
      due({ id: "p1", name: "Meeting", due: at(now, 13), personal: { id: "p1", kind: "meeting", end: at(now, 14), done: false } }),
      due({ id: "p2", name: "Print", due: at(now, 9), personal: { id: "p2", kind: "task", allDay: true, done: true } }),
      due({ id: "tomorrow", due: at(plus(1), 10) }),
    ], new Map([["a:1", "Data Structures"]]), () => false, "en", t);
    expect(rows.map((r) => r.key)).toEqual(["p2", "c:c1", "p1", "m1"]);
    expect(rows[1].title).toBe("Data Structures"); // the course's own (renamed) name
    expect(rows[0].time).toBe("pitem.allDay");
    expect(rows[0].personal).toEqual({ id: "p2", done: true });
    expect(rows[3].time.startsWith("brief.until")).toBe(true);
  });
  it("leaves out classes of hidden courses and deleted classes", () => {
    const rows = agendaRows(now, [cls({ id: "h", courseId: "a:2" }), cls({ id: "d", deleted: true })], [], new Map(), (id) => id === "a:2", "en", t);
    expect(rows).toEqual([]);
  });
});

describe("group looks", () => {
  it("gives every group a stable colour even when none was chosen", () => {
    expect(defaultLook("abc")).toEqual(defaultLook("abc"));
    expect(lookOf("abc", {}).color).toBe(GROUP_COLORS[defaultLook("abc").color]);
    expect(lookOf("abc", { abc: { color: 3, icon: 2 } })).toMatchObject({ color: GROUP_COLORS[3], icon: "bulb" });
  });
});

import { countdown, lookahead, splitDismissed } from "../src/components/Briefing";

describe("agenda lookahead and message dismissal", () => {
  const day = 86400;
  const base = Math.floor(new Date(2026, 11, 1, 0, 0, 0).getTime() / 1000);
  const item = (id: string, due: number, done?: boolean) => ({ id, courseId: "c", courseName: "C", name: id, due, kind: "assign", url: "#/", ...(done !== undefined ? { personal: { id, kind: "task" as const, done } } : {}) });
  it("shows the next undone items after the quiet days, in order, at most n", () => {
    const list = [item("late", base + 30 * day), item("soon", base + 3 * day), item("done", base + 4 * day, true), item("past", base - day), ...Array.from({ length: 8 }, (_, i) => item(`x${i}`, base + (10 + i) * day))];
    const r = lookahead(list, base + 2 * day, 6).map((d) => d.id);
    expect(r[0]).toBe("soon");
    expect(r).not.toContain("done");
    expect(r).not.toContain("past");
    expect(r).toHaveLength(6);
  });
  it("counts down in days, then weeks, then months", () => {
    const now = new Date(2026, 11, 1, 9).getTime();
    expect(countdown(base + 10 * day + 3600, now, "en")).toBe("in 10 days");
    expect(countdown(base + 14 * day, now, "en")).toBe("in 2 weeks");
    expect(countdown(base + 90 * day, now, "en")).toBe("in 3 months");
    expect(countdown(base + 10 * day, now, "he")).toContain("10");
  });
  it("dismissed messages leave the dashboard list but are kept to show again", () => {
    const list = ["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ id }));
    const { shown, put } = splitDismissed(list, ["b", "zz"], 5);
    expect(shown.map((x) => x.id)).toEqual(["a", "c", "d", "e", "f"]);
    expect(put.map((x) => x.id)).toEqual(["b"]);
  });
});

import { resizeTimes } from "../src/planner/personal";
describe("calendar edge resizing", () => {
  it("snaps to 15 minutes, or 5 with Shift", () => {
    expect(resizeTimes(600, 660, "end", 37)).toEqual({ start: 600, end: 690 });
    expect(resizeTimes(600, 660, "end", 37, 5)).toEqual({ start: 600, end: 695 });
    expect(resizeTimes(600, 660, "start", -22)).toEqual({ start: 585, end: 660 });
  });
  it("keeps a minimum length and stays inside the day", () => {
    expect(resizeTimes(600, 660, "end", -200)).toEqual({ start: 600, end: 615 });
    expect(resizeTimes(600, 660, "start", 200)).toEqual({ start: 645, end: 660 });
    expect(resizeTimes(480, 540, "start", -300, 15, 420, 1320)).toEqual({ start: 420, end: 540 });
    expect(resizeTimes(1200, 1260, "end", 300, 15, 420, 1320)).toEqual({ start: 1200, end: 1320 });
  });
});

import { clampPos } from "../src/components/RoomDock";
describe("floating room window", () => {
  it("stays inside the window", () => {
    expect(clampPos(-50, -50, 300, 200, 1280, 800)).toEqual({ x: 12, y: 12 });
    expect(clampPos(5000, 5000, 300, 200, 1280, 800)).toEqual({ x: 968, y: 588 });
    expect(clampPos(100, 100, 300, 200, 1280, 800)).toEqual({ x: 100, y: 100 });
  });
});
