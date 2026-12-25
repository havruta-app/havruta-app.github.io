import { describe, expect, it } from "vitest";
import { whatIf, trendBySemester, histogram, courseFinal } from "../src/grades/calc";
import { toCsv, csvCell, BOM } from "../src/lib/csv";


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
