import { describe, expect, it } from "vitest";
import { sensitivity, whatIf, trendBySemester, histogram, courseFinal } from "../src/grades/calc";
import type { Grade } from "../src/db/db";
import { toCsv, csvCell, BOM } from "../src/lib/csv";

const g = (itemId: number, weight: number, raw: number | null): Grade => ({ id: `c:${itemId}`, courseId: "c", itemId, name: `i${itemId}`, itemtype: "mod", weight, raw, min: 0, max: 100 } as Grade);
const items = [g(1, 0.3, 80), g(2, 0.7, null)];

describe("sensitivity matrix", () => {
  it("rows from 50 to 100, cells rounded", () => {
    const m = sensitivity({ items, examItemId: 2 })!;
    expect(m.exams[0]).toBe(50);
    expect(m.exams.at(-1)).toBe(100);
    // 0.3*80 + 0.7*50 = 59
    expect(m.cells[0][0].final).toBe(59);
    expect(m.cells[0][0].state).toBe("pass");
  });
  it("minimum exam grade fails the cell even when the weighted grade passes", () => {
    const m = sensitivity({ items, examItemId: 2, minExam: 55 })!;
    expect(m.cells[0][0].state).toBe("fail-min");
    expect(m.cells[1][0].state).toBe("pass");
  });
  it("magen lifts the final to the exam grade", () => {
    const low = [g(1, 0.3, 20), g(2, 0.7, null)];
    const m = sensitivity({ items: low, examItemId: 2, magen: true })!;
    const row = m.exams.indexOf(80);
    expect(m.cells[row][0].final).toBe(80);
    expect(m.cells[row][0].state).toBe("magen");
  });
  it("excellent at 90 and above; null without an exam weight", () => {
    const m = sensitivity({ items, examItemId: 2 })!;
    expect(m.cells.at(-1)![0].state).toBe("excellent");
    expect(sensitivity({ items: [g(1, 1, 80)] })).toBeNull();
  });
  it("odd steps still end at 100", () => {
    expect(sensitivity({ items, examItemId: 2 }, { step: 7 })!.exams.at(-1)).toBe(100);
  });
});

describe("what-if", () => {
  const f = (n: number) => courseFinal({}, n);
  it("delta of a retake under last and best", () => {
    const rows = [{ id: "a", credits: 4, final: f(60) }, { id: "b", credits: 4, final: f(90) }];
    expect(whatIf(rows).now.average).toBe(75);
    const last = whatIf([{ ...rows[0], tryGrade: 50, rule: "last" as const }, rows[1]]);
    expect(last.delta).toBe(-5);
    const best = whatIf([{ ...rows[0], tryGrade: 50, rule: "best" as const }, rows[1]]);
    expect(best.delta).toBe(0);
  });
  it("a predicted grade for a course without one", () => {
    const r = whatIf([{ id: "a", credits: 3, final: f(80) }, { id: "b", credits: 3, final: courseFinal({ outcome: "pending" }, null), tryGrade: 100 }]);
    expect(r.tried.average).toBe(90);
    expect(r.tried.earnedCredits).toBe(6);
  });
  it("pass and exempt stay out of the average", () => {
    const r = whatIf([{ id: "a", credits: 3, final: f(80) }, { id: "b", credits: 2, final: courseFinal({ outcome: "exempt" }, null) }]);
    expect(r.now.average).toBe(80);
    expect(r.now.earnedCredits).toBe(5);
  });
});

describe("charts", () => {
  it("trend is per semester and cumulative", () => {
    const f = (n: number) => courseFinal({}, n);
    const t = trendBySemester([{ semester: "2025-1", final: f(80), credits: 2 }, { semester: "2024-2", final: f(60), credits: 2 }]);
    expect(t.map((p) => p.semester)).toEqual(["2024-2", "2025-1"]);
    expect(t[1].cumulative).toBe(70);
  });
  it("histogram puts 100 in the last bin", () => {
    const h = histogram([0, 55, 100, 99]);
    expect(h[0].count).toBe(1);
    expect(h[9].count).toBe(2);
  });
});

describe("csv", () => {
  it("BOM, CRLF and quoting", () => {
    const s = toCsv([["קורס", "ציון"], ['חדו"א, 2', 95]]);
    expect(s.startsWith(BOM)).toBe(true);
    expect(s).toContain('"חדו""א, 2",95\r\n');
  });
  it("defuses formulas in text but keeps negative numbers", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell(-2)).toBe("-2");
    expect(csvCell(NaN)).toBe("");
  });
});
