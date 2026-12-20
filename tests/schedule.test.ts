import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, examTable, measure, parseRange, solve, type PlanCourse } from "../src/schedule/model";

const L = (day: number, a: string, type = "הרצאה") => { const [s, e] = parseRange(a)!; return { type, day, start: s, end: e }; };
const algo: PlanCourse = { code: "A", name: "אלגו", examA: "05-02-2027", groups: [
  { id: "11", lessons: [L(1, "10:30 - 12:30"), L(0, "11:30 - 13:30", "תרגול")] },
  { id: "12", lessons: [L(1, "10:30 - 12:30"), L(2, "16:30 - 18:30", "תרגול")] },
] };
const calc: PlanCourse = { code: "B", name: "חדו״א", examA: "05-02-2027", groups: [
  { id: "10", lessons: [L(0, "12:30 - 14:30")] },
  { id: "20", lessons: [L(2, "14:30 - 16:30")] },
] };

describe("timetable", () => {
  it("parses times", () => { expect(parseRange("08:30 - 10:30")).toEqual([510, 630]); expect(parseRange("bad")).toBeNull(); });
  it("skips overlaps and ranks compact first", () => {
    const r = solve([algo, calc], DEFAULT_PREFS);
    // A11 (Sun 11:30-13:30) clashes with B10 (Sun 12:30-14:30)
    expect(r.options.map((o) => `${o.picks.A}/${o.picks.B}`)).not.toContain("11/10");
    expect(r.options[0].days).toBe(2); // A12 + B20: Mon + Tue
    expect(r.options[0].picks).toEqual({ A: "12", B: "20" });
  });
  it("respects free days and locks", () => {
    const r = solve([algo, calc], { ...DEFAULT_PREFS, freeDays: [2] });
    expect(r.options.map((o) => `${o.picks.A}/${o.picks.B}`)).toEqual([]); // A11 needs B on Sun (clash) or Tue (free day)
    expect(r.options.length).toBe(0);
    const locked = solve([algo, calc], DEFAULT_PREFS, { A: "11" });
    expect(locked.options.every((o) => o.picks.A === "11")).toBe(true);
  });
  it("reports the course with no possible group", () => {
    expect(solve([algo], { ...DEFAULT_PREFS, freeDays: [1] }).stuck).toBe("A");
  });
  it("counts gaps", () => {
    expect(measure([L(0, "08:30 - 10:30"), L(0, "12:30 - 14:30")], DEFAULT_PREFS).gaps).toBe(120);
  });
  it("flags exams on the same day", () => {
    const t = examTable([algo, calc, { code: "C", name: "x", examA: "12-02-2027", groups: [] }], "A");
    expect(t[0].clash && t[1].clash).toBe(true);
    expect(t[2].gapDays).toBe(7);
  });
});

import { timetableIcs } from "../src/schedule/model";
describe("timetable calendar", () => {
  it("starts each lesson on its first weekday and repeats until the end", () => {
    const ics = timetableIcs([algo], { A: "12" }, "2026-10-28", "2027-03-23"); // Oct 28 2026 is a Wednesday
    expect(ics).toContain("DTSTART:20261102T103000"); // Monday lecture
    expect(ics).toContain("DTSTART:20261103T163000"); // Tuesday tutorial
    expect(ics).toContain("RRULE:FREQ=WEEKLY;UNTIL=20270323T235959");
  });
});
