import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs tool without types
import { parseCourse, parseIndex, parseMeeting } from "../tools/fetch-bgu.mjs";
import { normalizeBgu } from "../src/schedule/bgu";

describe("Ben-Gurion collector", () => {
  const html = readFileSync(new URL("./fixtures/bgu-course.html", import.meta.url), "utf8");
  it("reads a real course page", () => {
    const c = parseCourse(html);
    expect(c).toMatchObject({ name: "חשבון אינפיניטסימלי 1", credits: 5, label: 'סתו תשפ"ז', dept: "מתמטיקה", exams: { A: "25/01/2027 13:30", B: "15/02/2027 09:00" } });
    expect(c.groups).toHaveLength(1);
    expect(c.groups[0]).toMatchObject({ n: 1, type: "שעור", meetings: [{ day: 1, start: "14:00", end: "16:00", place: "בניין כתות לימוד [35] חדר 312" }, { day: 4 }] });
    expect(c.groups[0].subs.map((g: { n: number }) => g.n)).toEqual([11, 12]);
  });
  it("feeds the timetable", () => {
    const p = normalizeBgu({ id: "201-1-1011", ...parseCourse(html) });
    expect(p.groups.map((g) => g.id)).toEqual(["1+11", "1+12"]);
    expect(p.examA).toBe("25/01/2027 13:30");
    expect(p.syllabus).toMatch(/^אקסיומות/);
  });
  it("reads the search list and a meeting line", () => {
    expect(parseIndex(`<a href="javascript:goCourseSemester('1','1','9102','2027','1')">מבוא</a>`)).toEqual([{ id: "001-1-9102", dept: "1", level: "1", num: "9102", name: "מבוא" }]);
    expect(parseMeeting("זמני לימוד: יום ה 08:00 - 10:00")).toEqual({ day: 5, start: "08:00", end: "10:00" });
    expect(parseMeeting("זמני לימוד:")).toBeNull();
  });
});
