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
