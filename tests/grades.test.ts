import { describe, expect, it } from "vitest";
import { effectiveWeights, pct, standing, weightedAverage } from "../src/grades/calc";
import type { Grade } from "../src/db/db";

const g = (p: Partial<Grade> & { itemId: number }): Grade => ({ id: String(p.itemId), courseId: "c", name: "", itemtype: "mod", min: 0, max: 100, ...p }) as Grade;

// Course total (category 1) = HW category 30% (2 homeworks, 50/50) + quiz 10% + final exam 60%
const items: Grade[] = [
  g({ itemId: 1, itemtype: "course", iteminstance: 1 }),
  g({ itemId: 2, itemtype: "category", iteminstance: 2, categoryid: 1, weight: 0.3 }),
  g({ itemId: 3, categoryid: 2, weight: 0.5, raw: 90 }),
  g({ itemId: 4, categoryid: 2, weight: 0.5, raw: 8, max: 10 }),
  g({ itemId: 5, categoryid: 1, weight: 0.1, raw: 70 }),
  g({ itemId: 6, categoryid: 1, weight: 0.6, raw: null, name: "מבחן" }),
];

describe("grades", () => {
  it("scales scores to 0–100", () => {
    expect(pct({ raw: 8, min: 0, max: 10 })).toBe(80);
    expect(pct({ raw: null, min: 0, max: 100 })).toBeNull();
  });
  it("multiplies weights up the category tree", () => {
    const w = effectiveWeights(items);
    expect(w.get(3)).toBeCloseTo(0.15);
    expect(w.get(5)).toBeCloseTo(0.1);
    expect(w.get(6)).toBeCloseTo(0.6);
  });
  it("reports the standing so far", () => {
    const s = standing(items);
    expect(s.gradedShare).toBeCloseTo(0.4);
    expect(s.soFar).toBeCloseTo((0.15 * 90 + 0.15 * 80 + 0.1 * 70) / 0.4); // 81.25
  });
  it("averages by credits and skips courses without grade or credits", () => {
    const a = weightedAverage([{ grade: 90, credits: 4, include: true }, { grade: 70, credits: 2, include: true }, { grade: 100, credits: 0, include: true }, { grade: 40, credits: 3, include: false }, { grade: null, credits: 3, include: true }]);
    expect(a.credits).toBe(6);
    expect(a.average).toBeCloseTo((360 + 140) / 6);
  });
});

import { countingAttempt, courseFinal, transcript } from "../src/grades/calc";

describe("Israeli grades: sittings, pass/exempt, credits", () => {
  const att = [
    { id: "a", term: "a" as const, score: 80, date: 100 },
    { id: "b", term: "b" as const, score: 62, date: 200 },
  ];
  it("the last sitting counts by default, the best one when asked", () => {
    expect(countingAttempt(att)?.id).toBe("b");
    expect(countingAttempt(att, "best")?.id).toBe("a");
    expect(countingAttempt([{ id: "x", term: "a" }])).toBeNull();
  });
  it("without dates, the later term counts", () => {
    expect(countingAttempt([{ id: "b", term: "b", score: 50 }, { id: "a", term: "a", score: 90 }])?.id).toBe("b");
  });
  it("a course's final uses the counting sitting, then the typed grade, then Moodle", () => {
    expect(courseFinal({ attempts: att }, 70).grade).toBe(62);
    expect(courseFinal({ manual: 88 }, 70).grade).toBe(88);
    expect(courseFinal({}, 70).grade).toBe(70);
    expect(courseFinal({ manual: 130 }, null).grade).toBe(100);
  });
  it("pass and exempt earn credits but stay out of the average; fail and pending do neither", () => {
    const rows = [
      { final: courseFinal({}, 90), credits: 4 },
      { final: courseFinal({ outcome: "pass" }, null), credits: 2 },
      { final: courseFinal({ outcome: "exempt" }, null), credits: 3 },
      { final: courseFinal({ outcome: "fail" }, null), credits: 5 },
      { final: courseFinal({ outcome: "pending" }, null), credits: 1 },
      { final: courseFinal({}, 40), credits: 2 },
    ];
    const t = transcript(rows);
    expect(t.averageCredits).toBe(6);
    expect(t.average).toBeCloseTo((90 * 4 + 40 * 2) / 6);
    expect(t.earnedCredits).toBe(4 + 2 + 3);
  });
  it("an excluded course stays out of the average but still earns its credits", () => {
    const t = transcript([{ final: courseFinal({ include: false }, 85), credits: 3 }]);
    expect(t.average).toBeNull();
    expect(t.earnedCredits).toBe(3);
  });
});


describe("ungraded items never count as zero", () => {
  const two = (a: number | null, b: number | null, total?: number | null) => [
    g({ itemId: 1, itemtype: "course", iteminstance: 1, raw: total ?? null }),
    g({ itemId: 2, categoryid: 1, weight: 0.5, raw: a, name: "ת1" }),
    g({ itemId: 3, categoryid: 1, weight: 0.5, raw: b, name: "ת2" }),
  ];
  it("[100, ungraded] is 100, with one ungraded", () => {
    const s = standing(two(100, null, 50)); // Moodle's own total counted the empty one as 0
    expect(s.soFar).toBe(100);
    expect(s.shown).toBe(100);
    expect([s.graded, s.items]).toEqual([1, 2]);
  });
  it("[100, 0] is 50: a real zero counts", () => {
    const s = standing(two(100, 0, 50));
    expect(s.soFar).toBe(50);
    expect(s.shown).toBe(50);
  });
  it("[ungraded, ungraded] has no average", () => {
    const s = standing(two(null, null));
    expect(s.soFar).toBeNull();
    expect(s.shown).toBeNull();
    expect(s.graded).toBe(0);
  });
  it("uses Moodle's total once everything is graded", () => {
    expect(standing(two(90, 70, 81)).shown).toBe(81);
  });
  it("partial grades in weighted categories", () => {
    const s = standing(items); // HW category partly graded, exam not graded
    expect(s.shown).toBeCloseTo(81.25);
    expect([s.graded, s.items]).toEqual([3, 4]);
  });
  it("falls back to points when Moodle gives no weights", () => {
    const s = standing([g({ itemId: 2, raw: 8, max: 10 }), g({ itemId: 3, raw: null }), g({ itemId: 4, raw: 30, max: 50 })]);
    expect(s.soFar).toBeCloseTo((8 + 30) / 60 * 100);
  });
});
