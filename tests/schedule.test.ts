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
    const ics = timetableIcs([algo], { A: "12" }, { startIso: "2026-10-28", endIso: "2027-01-28" }); // Oct 28 2026 is a Wednesday
    expect(ics).toContain("DTSTART;TZID=Asia/Jerusalem:20261102T103000"); // Monday lecture
    expect(ics).toContain("DTSTART;TZID=Asia/Jerusalem:20261103T163000"); // Tuesday tutorial
    expect(ics).toContain("RRULE:FREQ=WEEKLY;UNTIL=20270128T235959Z");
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

import { normalizeTau, tauPrereq } from "../src/schedule/tau";
describe("TAU adapter", () => {
  it("combines a lecture with each tutorial and keeps exams", () => {
    const c = normalizeTau("03652303", {
      name: "מבני נתונים", faculty: "מדעים מדויקים", exams: [{ moed: "א", date: "07/02/2027", hour: "09:00" }],
      groups: [
        { group: "01", lecturer: "ד\"ר א", lessons: [{ day: "ה", time: "13:00-16:00", type: "שיעור", building: "שרייבר", room: "006" }] },
        { group: "02", lessons: [{ day: "ג", time: "15:00-16:00", type: "תרגיל" }] },
        { group: "03", lessons: [{ day: "ג", time: "16:00-17:00", type: "תרגיל" }] },
      ],
      prerequisites: { kind: "all", courses: ["03661111", { kind: "any", courses: ["03661112", "03661113"] }] },
    });
    expect(c.groups.map((g) => g.id)).toEqual(["01+02", "01+03"]);
    expect(c.groups[0].lessons).toHaveLength(2);
    expect(c.groups[0].lessons[0]).toMatchObject({ day: 4, start: 780, end: 960, where: "שרייבר 006" });
    expect(c.examA).toBe("07/02/2027 09:00");
    expect(c.prereq).toBe("03661111 ו- (03661112 או 03661113)");
  });
  it("reads parallel prerequisites", () => {
    expect(tauPrereq({ parallel: { kind: "any", courses: ["01", "02"] } })).toBe("01 או 02");
  });
});

// @ts-expect-error plain JS build tool
import { parseWhen, toPlanCourse } from "../tools/fetch-haifa.mjs";
describe("Haifa catalog copy", () => {
  it("makes one registration per lecture and tutorial pair", () => {
    const L = (lesson: string, name: string, when: string) => ({ lesson, lessonObject: lesson, lessonsName: name, when, where: "", lecturer: "" });
    const c = toPlanCourse({ course: "203.1840", courseName: "חדו\"א 2", credits: "5", hugName: "מדעי המחשב", groups: [
      { lessons: [L("203.1840א01", "חדו\"א 2 - שיעור", "12:00 16:00 יום ד'"), L("203.1840א02", "חדו\"א 2 - תרגיל", "16:00 18:00 יום ד'")] },
      { lessons: [L("203.1840א01", "חדו\"א 2 - שיעור", "12:00 16:00 יום ד'"), L("203.1840א03", "חדו\"א 2 - תרגיל", "10:00 12:00 יום ב'")] },
    ] });
    expect(c.groups.map((g: { id: string }) => g.id)).toEqual(["א01+א02", "א01+א03"]);
    expect(c.points).toBe(5);
    expect(parseWhen("10:00 12:00 יום ב' 14:00 16:00 יום ד'")).toEqual([{ day: 1, start: 600, end: 720 }, { day: 3, start: 840, end: 960 }]);
  });
  it("shares Haifa plans", () => {
    const p = { sem: "2026.1", picks: { "203.1840": "א01+א02" } };
    expect(decodePlan(encodePlan(p))).toEqual(p);
  });
});

import { buildCourse, groupOf, lanes, lessonsOf } from "../src/schedule/model";
describe("build it yourself", () => {
  const L = (type: string, day: number, start: number) => ({ type, day, start, end: start + 120 });
  // Lecture A or B, each free with tutorial 1 or 2 (TAU/Haifa style).
  const free = { code: "1", name: "x", groups: [
    { id: "A+1", lessons: [L("שיעור", 0, 600), L("תרגיל", 1, 600)] }, { id: "A+2", lessons: [L("שיעור", 0, 600), L("תרגיל", 2, 600)] },
    { id: "B+1", lessons: [L("שיעור", 3, 600), L("תרגיל", 1, 600)] }, { id: "B+2", lessons: [L("שיעור", 3, 600), L("תרגיל", 2, 600)] },
  ] };
  it("chooses each type on its own", () => {
    const all = buildCourse(free);
    expect(all.slots).toHaveLength(4);
    const lecB = all.slots.find((s) => s.type === "שיעור" && s.lessons[0].day === 3)!;
    const afterLec = buildCourse(free, { "שיעור": lecB.key });
    expect(afterLec.slots.filter((s) => s.type === "תרגיל")).toHaveLength(2);
    expect(afterLec.done).toBe(false);
    const tut2 = afterLec.slots.find((s) => s.type === "תרגיל" && s.lessons[0].day === 2)!;
    const both = buildCourse(free, { "שיעור": lecB.key, "תרגיל": tut2.key });
    expect(both).toMatchObject({ done: true, group: "B+2" });
  });
  it("lets the student take a tutorial from another registration group (Technion style)", () => {
    // Technion: group 11 = lecture 10 + tutorial 11; group 21 = lecture 20 + tutorial 21
    const tied = { code: "2", name: "y", groups: [
      { id: "11", lessons: [L("הרצאה", 1, 600), L("תרגול", 3, 600)] }, { id: "21", lessons: [L("הרצאה", 2, 600), L("תרגול", 4, 600)] },
    ] };
    const lecMon = buildCourse(tied).slots.find((s) => s.type === "הרצאה" && s.lessons[0].day === 1)!;
    const after = buildCourse(tied, { "הרצאה": lecMon.key });
    expect(after.slots.filter((s) => s.type === "תרגול").map((s) => s.lessons[0].day).sort()).toEqual([3, 4]);
    const tutThu = after.slots.find((s) => s.type === "תרגול" && s.lessons[0].day === 4)!;
    const done = buildCourse(tied, { "הרצאה": lecMon.key, "תרגול": tutThu.key });
    expect(done.group).toBe("~11~21");
    const g = groupOf(tied, done.group);
    expect(g?.lessons.map((l) => [l.type, l.day])).toEqual([["הרצאה", 1], ["תרגול", 4]]);
    expect(lessonsOf([tied], { "2": done.group! }).map((l) => l.day)).toEqual([1, 4]);
    expect(decodePlan(encodePlan({ sem: "2026_200", picks: { "236756": done.group! } }))?.picks).toEqual({ "236756": "~11~21" });
  });
  it("lays overlapping blocks side by side", () => {
    const r = lanes([{ start: 600, end: 720 }, { start: 660, end: 780 }, { start: 800, end: 900 }]);
    expect(r.map((x) => [x.lane, x.of])).toEqual([[0, 2], [1, 2], [0, 1]]);
  });
});
