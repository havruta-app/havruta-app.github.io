import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs tools without types
import { combine } from "../tools/lib/timetable.mjs";
// @ts-expect-error plain .mjs tools without types
import { toPlanCourses } from "../tools/fetch-huji.mjs";
import { parseShareSem, shareSem } from "../src/schedule/static";
import { decodePlan, encodePlan } from "../src/schedule/model";

describe("collector helpers", () => {
  it("combines one part per type", () => {
    const L = (type: string, day: number) => ({ type, day, start: 600, end: 700 });
    const g = combine([{ type: "שיעור", id: "1", lessons: [L("שיעור", 0)] }, { type: "תרגיל", id: "11", lessons: [L("תרגיל", 1)] }, { type: "תרגיל", id: "12", lessons: [L("תרגיל", 2)] }, { type: "תרגיל", id: "13", lessons: [] }]);
    expect(g.map((x: { id: string }) => x.id)).toEqual(["1+11", "1+12"]);
  });
});

describe("Hebrew University collector", () => {
  const course = { id: 1, code: "80131", name: { he: "חשבון אינפיניטסימלי (1)" }, academicPoints: 7, departmentName: { he: "מתמטיקה" }, coursePeriod: 1 };
  const sess = (day: number, from: string, to: string) => {
    const m = (s: string) => (+s.slice(0, 2) * 60 + +s.slice(3)) * 60000;
    return { dayOfWeek: day, startTime: m(from), endTime: m(to), period: 1, room: { name: { he: "קנדה" } }, teachers: [{ name: { he: "נועה ניצן" } }] };
  };
  it("turns groups and sessions into a timetable course", () => {
    const out = toPlanCourses(course, [
      { code: "1-01", period: 1, studySessionTypeName: { he: "שעור" }, studySessions: [sess(1, "10:00", "11:45")] },
      { code: "2-01", period: 1, studySessionTypeName: { he: "תרגיל" }, studySessions: [sess(2, "16:00", "17:45")] },
      { code: "2-02", period: 1, studySessionTypeName: { he: "תרגיל" }, studySessions: [sess(1, "12:00", "13:45")] },
    ]);
    const c = out.get(1);
    expect(c).toMatchObject({ code: "80131", points: 7, faculty: "מתמטיקה" });
    expect(c.groups.map((g: { id: string }) => g.id)).toEqual(["1-01+2-01", "1-01+2-02"]);
    expect(c.groups[0].lessons[0]).toEqual({ type: "שעור", day: 1, start: 600, end: 705, where: "קנדה", who: "נועה ניצן" });
  });
  it("puts a yearly course in both semesters", () => {
    expect([...toPlanCourses({ ...course, coursePeriod: 7 }, []).keys()]).toEqual([1, 2]);
  });
  it("share links name the institution", () => {
    expect(shareSem("huji", "2027.1")).toBe("huji:2027.1");
    expect(parseShareSem("2026.1")).toEqual({ src: "haifa", sem: "2026.1" });
    expect(parseShareSem("huji:2027.2")).toEqual({ src: "huji", sem: "2027.2" });
    expect(parseShareSem("evil:2027.2")).toBeNull();
    expect(decodePlan(encodePlan({ sem: "huji:2027.1", picks: { "80131": "1-01+2-01" } }))).toEqual({ sem: "huji:2027.1", picks: { "80131": "1-01+2-01" } });
  });
});

// @ts-expect-error plain .mjs tools without types
import { parseCourse as parseFirefly, parseList } from "../tools/fetch-firefly.mjs";
import { readFileSync } from "node:fs";
describe("Firefly course guide collector", () => {
  it("reads a real course page: a lecture and two tutorials", () => {
    const html = readFileSync(new URL("./fixtures/firefly-course.html", import.meta.url), "utf8");
    const parts = parseFirefly(html).get(2);
    expect(parts.map((p: { type: string; id: string }) => `${p.type} ${p.id}`)).toEqual(["שיעור 11112301", "תרגיל 11112302", "תרגיל 11112303"]);
    expect(parts[0].lessons[0]).toEqual({ type: "שיעור", day: 4, start: 675, end: 825, where: "ווסטון 031", who: "פרופ' בק נילי" });
    expect(combine(parts).map((g: { id: string }) => g.id)).toEqual(["11112301+11112302", "11112301+11112303"]);
  });
  it("gives repeated group numbers their own id", () => {
    const block = (type: string) => `קורס מסוג ${type}/ציון <div>קבוצה : 2712001</div><div class="col">סמסטר</div><div class="col">יום בשבוע</div><div class="col">שעת התחלה</div><div class="col">שעת סיום</div><div class="col">מרצה</div><div class="col">חדר לימוד</div><div class="col"> א</div><div class="col"> יום שני</div><div class="col">08:30</div><div class="col">10:30</div><div class="col">x</div><div class="col">303</div>`;
    expect(parseFirefly(block("הרצאה") + block("תרגיל") + block("תרגיל")).get(1).map((p: { id: string }) => p.id)).toEqual(["2712001", "2712001-2", "2712001-3"]);
  });
  it("skips courses not taught this year", () => {
    const row = (code: string, name: string, st: string) => `<div class="col">${code}</div><div class="col">${name}</div><div class="col">${st}</div>`;
    expect(parseList(row("111123", "מבוא להסתברות", "נלמד") + row("111124", "ישן", "לא נלמד"))).toEqual([{ code: "111123", name: "מבוא להסתברות" }]);
  });
});
