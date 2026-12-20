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

import { decodePlan, encodePlan, noCreditPairs, prereqCheck } from "../src/schedule/model";
describe("timetable extras", () => {
  const have = (xs: string[]) => (c: string) => xs.includes(c);
  it("evaluates prerequisites with or/and/parentheses", () => {
    const e = "(01040019 ו-02340112 ו-00140003) או (00140003 ו-01040019 ו-02340128)";
    expect(prereqCheck(e, have(["01040019", "02340128", "00140003"])).ok).toBe(true);
    expect(prereqCheck(e, have(["01040019", "00140003"])).ok).toBe(false);
    expect(prereqCheck("01040044 או 01040022", have(["01040022"])).ok).toBe(true);
    expect(prereqCheck(undefined, have([])).ok).toBe(true);
    expect(prereqCheck(e, have([])).codes).toHaveLength(4);
  });
  it("finds courses that give no extra credit together", () => {
    const a = { code: "1", name: "a", groups: [], noCredit: ["2"] }, b = { code: "2", name: "b", groups: [] };
    expect(noCreditPairs([a, b])).toHaveLength(1);
  });
  it("round-trips a shared plan and rejects junk", () => {
    const p = { sem: "2026_200", picks: { "02340218": "11", "01040031": "12" } };
    expect(decodePlan(encodePlan(p))).toEqual(p);
    expect(decodePlan("garbage!!")).toBeNull();
  });
});

import { normalizeBgu } from "../src/schedule/bgu";
describe("BGU courses", () => {
  it("one group of each type, and a tutorial of the chosen lecture", () => {
    const c = normalizeBgu({ id: "371-1-1663", name: "x", credits: 4, groups: [
      { n: 1, type: "שעור", meetings: [{ day: 2, start: "13:00", end: "16:00" }], subs: [
        { n: 11, type: "תרגיל", meetings: [{ day: 3, start: "10:00", end: "12:00" }] },
        { n: 12, type: "תרגיל", meetings: [{ day: 4, start: "10:00", end: "12:00" }] }] },
      { n: 2, type: "שעור", meetings: [{ day: 5, start: "08:00", end: "11:00" }], subs: [{ n: 21, type: "תרגיל", meetings: [{ day: 1, start: "16:00", end: "18:00" }] }] },
      { n: 31, type: "מעבדה", meetings: [{ day: 1, start: "08:00", end: "10:00" }] },
    ] });
    expect(c.groups.map((g) => g.id)).toEqual(["1+31+11", "1+31+12", "2+31+21"]);
    expect(c.groups[0].lessons.find((l) => l.type === "שעור")?.day).toBe(1); // BGU day 2 = Monday
  });
});

describe("BGU share links", () => {
  it("round-trips a Ben-Gurion plan", () => {
    const p = { sem: "2027-2", picks: { "371-1-1663": "1+31", "201-1-9711": "2" } };
    expect(decodePlan(encodePlan(p))).toEqual(p);
  });
});
