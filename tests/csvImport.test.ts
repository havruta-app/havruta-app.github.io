import { describe, expect, it } from "vitest";
import { parseCsv } from "../src/lib/csv";
import { applyPreview, buildPreview, guessMapping } from "../src/staff/csvImport";
import { DEFAULT_RUBRIC } from "../src/staff/workspace";
import { defaultRanges, emptyGrade, gradingUnits, mine, rangeSplit, totalFor, type Sub } from "../src/staff/grading";

const subs: Sub[] = [
  { userid: 11, name: "דנה כהן", status: "submitted" },
  { userid: 12, name: "Yossi Levi", status: "submitted" },
  { userid: 13, name: "אבי מזרחי", status: "submitted", groupId: 5, groupName: "זוג 5" },
  { userid: 14, name: "בתיה גל", status: "submitted", groupId: 5, groupName: "זוג 5" },
  { userid: 15, name: "רון שחר", status: "new" },
];

describe("parseCsv", () => {
  it("handles BOM, quotes, embedded commas and newlines, semicolons and tabs", () => {
    expect(parseCsv('\uFEFFשם,ציון,הערה\r\n"כהן, דנה",90,"שורה 1\nשורה 2"\r\n\r\n')).toEqual([["שם", "ציון", "הערה"], ["כהן, דנה", "90", "שורה 1\nשורה 2"]]);
    expect(parseCsv("name;grade\nA;88,5\n")).toEqual([["name", "grade"], ["A", "88,5"]]);
    expect(parseCsv("name\tgrade\nA\t70")).toEqual([["name", "grade"], ["A", "70"]]);
    expect(parseCsv("name,grade\n'=cmd,5")[1][0]).toBe("=cmd");
  });
});

describe("grade import", () => {
  const rows = parseCsv("Full name,Grade,Feedback comments\nדנה כהן,95,יפה\nyossi  levi,88.5,\nמישהו אחר,70,\nאבי מזרחי,abc,\nבתיה גל,120,\nדנה כהן,80,\nParticipant 13,60,");
  const map = guessMapping(rows[0], rows.slice(1));
  const p = buildPreview(rows, map, subs, 100, {}, (g) => totalFor(g, DEFAULT_RUBRIC));
  it("guesses columns from Moodle or Hebrew headers", () => {
    expect(map).toEqual({ student: 0, grade: 1, comment: 2 });
    expect(guessMapping(["שם", "ת.ז", "ציון סופי"], [["a", "1", "9"]])).toEqual({ student: 0, grade: 2, comment: null });
  });
  it("matches by name (case, spacing) and by participant id, and reports every problem", () => {
    expect(p.ok.map((r) => [r.userid, r.grade, r.comment])).toEqual([[11, 95, "יפה"], [12, 88.5, undefined], [13, 60, undefined]]);
    expect(p.problems.map((r) => [r.line, r.issue])).toEqual([[4, "noStudent"], [5, "badGrade"], [6, "outOfRange"], [7, "duplicate"]]);
  });
  it("applies only ok rows; an imported total counts until questions are graded", () => {
    const g = applyPreview({ 12: { ...emptyGrade(), staffNote: "x", comment: "old" } }, p, "ta1", 1);
    expect(Object.keys(g).map(Number).sort()).toEqual([11, 12, 13]);
    expect(totalFor(g[11], DEFAULT_RUBRIC)).toBe(95);
    expect(g[12].staffNote).toBe("x");
    expect(g[12].comment).toBe("old");
    const q = DEFAULT_RUBRIC.questions[0].id;
    expect(totalFor({ ...g[11], q: { [q]: 1 } }, DEFAULT_RUBRIC)).toBe(1);
  });
});

describe("range split", () => {
  it("splits units sorted by name into contiguous blocks, groups once", () => {
    expect(defaultRanges(10, ["a", "b", "c"])).toEqual([{ ta: "a", from: 1, to: 4 }, { ta: "b", from: 5, to: 7 }, { ta: "c", from: 8, to: 10 }]);
    const units = gradingUnits(subs);
    expect(units.map((u) => u.userids.length).sort()).toEqual([1, 1, 2]);
    const ranges = [{ ta: "a", from: 1, to: 2 }, { ta: "b", from: 3, to: 3 }];
    const owner = rangeSplit(subs, ranges);
    expect(owner[13]).toBe(owner[14]);
    expect(Object.keys(owner).length).toBe(4);
    for (const u of units.slice(0, 2)) for (const id of u.userids) expect(owner[id]).toBe("a");
    const split = { mode: "ranges" as const, ranges };
    const third = units[2].userids[0];
    expect(mine(split, third, "b", subs)).toBe(true);
    expect(mine(split, third, "a", subs)).toBe(false);
  });
});
