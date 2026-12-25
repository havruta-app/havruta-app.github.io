import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { applyToGroup, asOverride, emptyGrade, equalSplit, feedbackText, filterSubs, gradesCsv, mine, nextToGrade, progressByTa, rubricMax, totalFor, type Grade, type Rubric, type Sub } from "../src/staff/grading";

const R: Rubric = { questions: [{ id: "q1", label: "שאלה 1", max: 40 }, { id: "q2", label: "שאלה 2", max: 60 }], deductions: [{ id: "d1", label: "שכח מקרה קצה n=0", points: -5 }, { id: "d2", label: "סיבוכיות לא נכונה", points: 10 }] };
const L = { error: "טעות", good: "יפה", question: "שאלה", note: "הערה" };
const g = (p: Partial<Grade>): Grade => ({ ...emptyGrade(), at: 1, ...p });
const subs: Sub[] = [
  { userid: 5, name: "דנה", status: "submitted", groupId: 2, groupName: "צוות ב" },
  { userid: 3, name: "אבי", status: "submitted", groupId: 2, groupName: "צוות ב" },
  { userid: 1, name: "=HYPERLINK(\"x\")", status: "submitted", late: true },
  { userid: 9, name: "רון", status: "new" },
  { userid: 7, name: "מאיה", status: "submitted" },
];

describe("grading totals", () => {
  it("sums questions, applies deductions, clamps", () => {
    expect(rubricMax(R)).toBe(100);
    expect(totalFor(undefined, R)).toBeNull();
    expect(totalFor(g({}), R)).toBeNull();
    expect(totalFor(g({ q: { q1: 40, q2: 50 } }), R)).toBe(90);
    expect(totalFor(g({ q: { q1: 40, q2: 50 }, deductions: ["d1"] }), R)).toBe(85);
    expect(totalFor(g({ deductions: ["d1", "d2"] }), R)).toBe(85); // from max
    expect(totalFor(g({ q: { q1: 99, q2: -3 } }), R)).toBe(40);
    expect(totalFor(g({ q: { q1: 2 }, deductions: ["d2"] }), R)).toBe(0);
    expect(totalFor(g({ q: { q1: 30, q2: null } }), R)).toBe(30);
  });
  it("builds student feedback without drafts or private notes", () => {
    const t = feedbackText(g({ comment: "עבודה טובה", deductions: ["d1"], staffNote: "חשד להעתקה", pins: [{ id: "a", cat: "error", quote: "i <= n", comment: "גלישה" }, { id: "b", cat: "good", comment: "AI", draft: true }, { id: "c", cat: "note", comment: "לעצמי" }] }), R, L);
    expect(t).toBe("עבודה טובה\n−5: שכח מקרה קצה n=0\nטעות: \"i <= n\" — גלישה");
    expect(t).not.toContain("העתקה");
  });
});

describe("group grades", () => {
  it("reaches every member, keeps overrides and private notes", () => {
    let gr: Record<number, Grade> = { 3: g({ staffNote: "פרטי" }) };
    gr = applyToGroup(gr, [5, 3], g({ q: { q1: 30, q2: 60 } }), "g2");
    expect(totalFor(gr[5], R)).toBe(90);
    expect(gr[3].staffNote).toBe("פרטי");
    gr[3] = asOverride({ ...gr[3], q: { q1: 40, q2: 60 } });
    gr = applyToGroup(gr, [5, 3], g({ q: { q1: 10, q2: 10 } }), "g2");
    expect(totalFor(gr[5], R)).toBe(20);
    expect(totalFor(gr[3], R)).toBe(100);
    expect(asOverride(g({})).override).toBeUndefined();
  });
});

describe("splitting work", () => {
  it("equal split is deterministic, keeps groups together, skips unsubmitted", () => {
    const a = equalSplit(subs, ["ta1", "ta2"]);
    expect(a).toEqual(equalSplit([...subs].reverse(), ["ta1", "ta2"]));
    expect(a[5]).toBe(a[3]);
    expect(a[9]).toBeUndefined();
    expect(new Set(Object.values(a)).size).toBe(2);
    expect(mine({ mode: "equal", tas: ["ta1", "ta2"] }, 1, a[1], subs)).toBe(true);
    expect(mine({ mode: "none" }, 1, "x", subs)).toBe(true);
  });
  it("tracks progress per TA, by submission and by question", () => {
    const grades = { 1: g({ q: { q1: 10 } }), 7: g({ q: { q1: 20, q2: 30 } }) };
    const p = progressByTa({ mode: "questions", byQuestion: { q1: "ta1", q2: "ta2" } }, subs, grades, R, ["ta1", "ta2"]);
    expect(p).toEqual({ ta1: { assigned: 4, done: 2 }, ta2: { assigned: 4, done: 1 } });
    const e = progressByTa({ mode: "equal", tas: ["ta1", "ta2"] }, subs, grades, R, ["ta1", "ta2"]);
    expect(e.ta1.assigned + e.ta2.assigned).toBe(4);
    expect(e.ta1.done + e.ta2.done).toBe(2);
  });
});

describe("hub", () => {
  const grades = { 1: g({ q: { q1: 10 }, recheck: true }) };
  it("filters", () => {
    expect(filterSubs(subs, grades, R, "todo").map((s) => s.userid)).toEqual([5, 3, 7]);
    expect(filterSubs(subs, grades, R, "graded").map((s) => s.userid)).toEqual([1]);
    expect(filterSubs(subs, grades, R, "late").map((s) => s.userid)).toEqual([1]);
    expect(filterSubs(subs, grades, R, "group")).toHaveLength(2);
    expect(filterSubs(subs, grades, R, "recheck")).toHaveLength(1);
  });
  it("continues where I left off, wrapping around", () => {
    expect(nextToGrade(subs, grades, R)?.userid).toBe(5);
    expect(nextToGrade(subs, grades, R, 3)?.userid).toBe(7);
    expect(nextToGrade(subs, grades, R, 7)?.userid).toBe(5);
    expect(nextToGrade(subs.slice(2, 4), grades, R)).toBeNull();
  });
});

describe("export and AI drafts", () => {
  it("CSV has a BOM and defuses formulas", () => {
    const csv = gradesCsv(subs, { 1: g({ q: { q1: 10, q2: 5 } }) }, R, { name: "שם", group: "קבוצה", status: "מצב", total: "ציון", comment: "משוב" }, L);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.indexOf("\uFEFF", 1)).toBe(-1);
    expect(csv).toContain("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csv).toContain(",10,5,15,");
  });
});

describe("team pack", async () => {
  const { emptyWorkspace, makePack, mergePack } = await import("../src/staff/workspace");
  it("leaves grades out unless asked, merges by newest", () => {
    const a = { ...emptyWorkspace(), team: [{ id: "t1", name: "TA 1" }], grades: { x: { 1: g({ at: 5, q: { q1: 10 }, staffNote: "mine" }) } } };
    expect(makePack(a, "k", false).grades).toBeUndefined();
    const b = { ...emptyWorkspace(), team: [{ id: "t2", name: "TA 2" }], grades: { x: { 1: g({ at: 9, q: { q1: 30 } }), 2: g({ at: 1, q: { q1: 1 } }) } } };
    const m = mergePack(a, makePack(b, "k", true));
    expect(m.team.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(m.grades.x[1].q.q1).toBe(30);
    expect(m.grades.x[1].staffNote).toBe("mine");
    expect(m.grades.x[2]).toBeDefined();
    expect(() => mergePack(a, { kind: "other" } as never)).toThrow("NOT_A_PACK");
  });
});

describe("grading by question", () => {
  it("goes round the submitted works without points for that question, and names what is missing", async () => {
    const { nextForQuestion, leftForQuestion, missingQuestions, emptyGrade } = await import("../src/staff/grading");
    const subs = [1, 2, 3, 4].map((userid) => ({ userid, name: `s${userid}`, status: userid === 3 ? "new" as const : "submitted" as const }));
    const g = { 2: { ...emptyGrade(), q: { q1: 0 } } };
    expect(nextForQuestion(subs, g, "q1", 1)?.userid).toBe(4);
    expect(nextForQuestion(subs, g, "q1", 4)?.userid).toBe(1);
    expect(leftForQuestion(subs, g, "q1")).toBe(2);
    const r = { questions: [{ id: "q1", label: "1", max: 5 }, { id: "q2", label: "2", max: 5 }], deductions: [] };
    expect(missingQuestions(g[2], r).map((q) => q.id)).toEqual(["q2"]);
    expect(missingQuestions(emptyGrade(), r)).toEqual([]);
  });
});
