import { describe, expect, it } from "vitest";
import type { Grade } from "../src/db/db";
import { blank, classifyItem, cleanScheme, courseGrade, examScore, examWeight, finalOf, fromSyllabus, gradeOf, part, PRESETS, resolve, sensitivity, solveRequiredFinalExam, suggest, withParts, type CourseGradeScheme, type Rule, type Scored } from "../src/grades/scheme";
import { parseSyllabus } from "../src/study/syllabusParse";
import { courseFinal, standing } from "../src/grades/calc";

const c = (id: string, weight: number, rule: Rule, score: number | null): Scored => ({ id, weight, rule, score });
const M: Rule = "mandatory", P: Rule = "protective";
const g = (itemId: number, name: string, raw: number | null, weight?: number, o: Partial<Grade> = {}): Grade => ({ id: `c:${itemId}`, courseId: "c", itemId, name, itemtype: "mod", itemmodule: "assign", weight, raw, min: 0, max: 100, ...o }) as Grade;

describe("the course grade", () => {
  it("homework always counts, the midterm only when it helps", () => {
    const parts = [c("hw", 15, M, 90), c("mid", 20, P, 95)];
    const up = courseGrade(parts, 80);
    expect(up.final).toBeCloseTo(0.15 * 90 + 0.2 * 95 + 0.65 * 80);
    expect(up.parts[1]).toMatchObject({ activated: true, effectiveWeight: 20 });
    const down = courseGrade([c("hw", 15, M, 90), c("mid", 20, P, 60)], 80);
    expect(down.final).toBeCloseTo(0.15 * 90 + 0.85 * 80);
    expect(down).toMatchObject({ examBaseWeight: 65, examEffectiveWeight: 85 });
    expect(down.parts[1]).toMatchObject({ activated: false, effectiveWeight: 0, baseWeight: 20 });
    expect(courseGrade([c("mid", 20, P, 80)], 80).parts[0].activated).toBe(false); // the same grade: nothing to protect
  });
  it("a mandatory homework grade below the exam pulls down", () => { expect(courseGrade([c("hw", 20, M, 50)], 90).final).toBeCloseTo(82); });
  it.each([[95, 90, [15, 20], 65], [95, 60, [15, 0], 85], [60, 95, [0, 20], 80], [60, 50, [0, 0], 100]])("two protective parts: hw %i, midterm %i", (hw, mid, w, exam) => {
    const r = courseGrade([c("hw", 15, P, hw), c("mid", 20, P, mid)], 80);
    expect(r.parts.map((p) => p.effectiveWeight)).toEqual(w);
    expect(r.examEffectiveWeight).toBe(exam);
    expect(r.final).toBeCloseTo((w[0] * hw + w[1] * mid + exam * 80) / 100);
  });
  it("sittings: the last one or the highest", () => {
    const sittings = { moedA: 84, moedB: 71 };
    expect(examScore({ sittings, sittingPolicy: "last" })).toBe(71);
    expect(examScore({ sittings, sittingPolicy: "best" })).toBe(84);
    expect(examScore({ sittings: { moedA: 50, moedC: 0 }, sittingPolicy: "last" })).toBe(0); // a zero is a grade
    expect(examScore({ sittings: {}, sittingPolicy: "last" })).toBeNull();
  });
  it("a failed exam is not rescued by protective grades", () => {
    const parts = [c("hw", 15, M, 100), c("mid", 20, P, 100)];
    expect(courseGrade(parts, 54, 55)).toMatchObject({ failedMinExam: true, final: 54, examEffectiveWeight: 100 });
    expect(courseGrade(parts, 55, 55).failedMinExam).toBe(false);
  });
  it("a missing grade never makes NaN: the rest is scaled and the gap is named", () => {
    const r = courseGrade([c("hw", 20, M, null), c("lab", 10, M, 100)], 80);
    expect(r.missing).toEqual(["hw"]); expect(r.final).toBeCloseTo((10 * 100 + 70 * 80) / 80);
    expect(courseGrade([c("hw", 20, M, 90)], null)).toMatchObject({ final: null, partial: 90 });
    expect(courseGrade([], null)).toMatchObject({ final: null, partial: null });
    expect(courseGrade([c("hw", 60, M, 90), c("p", 40, M, 80)], null).final).toBeCloseTo(86); // no exam at all
    expect(courseGrade([c("hw", 80, M, 90), c("p", 40, M, 60)], 100).final).toBeCloseTo(80); // weights above 100 don't inflate
  });
});

describe("the exam grade needed", () => {
  it("lands exactly on the target in every case", () => {
    const scores = [null, 0, 40, 55, 72, 94, 100], rules = [M, P];
    let solved = 0;
    for (const hw of scores) for (const mid of scores) for (const r1 of rules) for (const r2 of rules) for (const lab of [null, 65, 88]) for (const T of [55, 70, 81.5, 90, 97]) {
      const parts = [c("hw", 15, r1, hw), c("mid", 20, r2, mid), c("lab", 10, P, lab)], s = solveRequiredFinalExam(parts, T)!, F = (e: number) => courseGrade(parts, e).final!;
      if (s.status === "impossible") { expect(F(100)).toBeLessThan(T); expect(s.requiredExam).toBeNull(); }
      else if (s.status === "guaranteed") expect(F(0)).toBeGreaterThanOrEqual(T - 1e-9);
      else { solved++; expect(F(s.requiredExam!)).toBeCloseTo(T, 8); if (s.requiredExam! > 0.01) expect(F(s.requiredExam! - 0.01)).toBeLessThan(T); }
    }
    expect(solved).toBeGreaterThan(500);
  });
  it("says which protective grades are in the answer", () => {
    const s = solveRequiredFinalExam([c("hw", 15, P, 94), c("mid", 20, P, 72)], 81.25)!;
    expect(s.requiredExam).toBeCloseTo(79); expect(s.activatedProtectiveIds).toEqual(["hw"]); expect(s.effectiveFinalWeight).toBe(85);
  });
  it("the minimum exam grade can decide", () => {
    expect(solveRequiredFinalExam([c("hw", 30, M, 100)], 60, 55)).toMatchObject({ requiredExam: 55, byMinExam: true, status: "achievable" });
    expect(solveRequiredFinalExam([c("hw", 60, M, 100)], 55, 55)).toMatchObject({ requiredExam: 55, status: "guaranteed" });
    expect(solveRequiredFinalExam([c("hw", 100, M, 90)], 80)).toBeNull(); expect(solveRequiredFinalExam([], Number.NaN)).toBeNull();
  });
  it("the table agrees with the grade", () => {
    const m = sensitivity([c("hw", 15, P, 94), c("mid", 20, P, 72)], { minExamGrade: 55 })!, at = (e: number) => m.cells[m.exams.indexOf(e)][0];
    expect(at(50).state).toBe("fail-min"); expect(at(80)).toEqual({ final: 82, state: "magen" }); expect(at(100)).toEqual({ final: 100, state: "excellent" });
    expect(sensitivity([c("hw", 15, M, null)])!.assumptions).toHaveLength(4);
  });
});

describe("Moodle's items", () => {
  it.each([["תרגיל 3", "homework"], ['ש"ב 4', "homework"], ["ש״ב 4", "homework"], ["שיעורי בית 2", "homework"], ["מטלה 1", "homework"], ["הגשה שנייה", "homework"], ["HW3", "homework"], ["Ex 5", "homework"], ["WebWork", "homework"],
    ["מבחן אמצע", "midterm"], ["בוחן אמצע מועד ב", "midterm"], ["Mid-term exam", "midterm"], ["בוחן מגן", "midterm"],
    ["מבחן מועד א׳", "moedA"], ["בחינה - מועד ב'", "moedB"], ["מועד ג", "moedC"], ["Final exam moed B", "moedB"], ["מבחן מסכם", "moedA"], ["Final", "moedA"],
    ["דוח מעבדה 2", "lab"], ["Lab 3", "lab"], ["פרויקט גמר", "project"], ["פרוייקט", "project"], ["Final project", "project"], ["בוחן 2", "quiz"], ["Quiz 1", "quiz"], ["בוחן מועד ב", "quiz"], ["מועד אחרון להגשה", "homework"]] as const)("%s → %s", (name, kind) => expect(classifyItem(name)).toBe(kind));
  it("falls back to the kind of activity, and leaves practice exams alone", () => {
    expect(classifyItem("יחידה 4", "assign")).toBe("homework"); expect(classifyItem("יחידה 4", "quiz")).toBe("quiz"); expect(classifyItem("משהו", "lti")).toBeNull(); expect(classifyItem("מבחן לדוגמה", "assign")).toBeNull();
  });
  const model: CourseGradeScheme = withParts(blank(), [{ kind: "homework", weight: 15, rule: P }, { kind: "midterm", weight: 20, rule: P }]);
  const items = [g(1, "תרגיל 1", 60), g(2, "תרגיל 2", 100), g(3, "תרגיל 3", 90), g(4, "מבחן אמצע", 72), g(5, "מועד א", 84), g(6, "נוכחות", 100, undefined, { itemmodule: "lti" })];
  it("averages the homework with the lowest dropped, and finds the exam", () => {
    const r = gradeOf(model, items, { "mod:assign": { dropLowest: 1 } });
    expect(r.buckets.homework.score).toBeCloseTo(95); expect([...r.buckets.homework.dropped]).toEqual([1]);
    expect(r.finalExam.sittings).toEqual({ moedA: 84 }); expect(r.loose.map((x) => x.itemId)).toEqual([6]);
    expect(r.grade.final).toBeCloseTo(0.15 * 95 + 0.85 * 84);
  });
  it("a new sync updates grades and leaves the student's choices", () => {
    const mine: CourseGradeScheme = { ...model, placed: { 6: "homework", 2: "ignore" }, components: model.components.map((x) => (x.kind === "midterm" ? { ...x, source: "manual", manualScore: 90 } : x)), finalExam: { sittings: { moedA: 70 }, sittingPolicy: "best", minExamGrade: 50 } };
    const before = structuredClone(mine), r = resolve(mine, [...items.map((x) => (x.itemId === 3 ? { ...x, raw: 50 } : x)), g(7, "מועד ב", 65)]);
    expect(mine).toEqual(before);
    expect(r.buckets.homework.items.map((x) => x.itemId)).toEqual([1, 3, 6]); expect(r.buckets.homework.score).toBeCloseTo(70);
    expect(r.parts[1].score).toBe(90); expect(r.finalExam.sittings).toEqual({ moedA: 70, moedB: 65 });
  });
});

describe("courses from before", () => {
  const items = [g(1, "תרגיל 1", 80, 0.2), g(2, "מבחן", null, 0.8)];
  it("without a model the average is exactly what it was", () => {
    for (const m of [{}, { manual: 88 }, { attempts: [{ id: "a", term: "a" as const, score: 58 }, { id: "b", term: "b" as const, score: 81 }] }, { outcome: "exempt" as const }]) expect(finalOf(m, items).res).toEqual(courseFinal(m, standing(items).shown));
  });
  it("the suggestion reads the syllabus, the old calculator, Moodle's weights and typed sittings", () => {
    expect(suggest({ items }).components).toMatchObject([{ kind: "homework", weight: 20, rule: M }]);
    expect(suggest({ items, calc: { magen: true, minExam: 55 } })).toMatchObject({ components: [{ rule: P }], finalExam: { minExamGrade: 55 } });
    expect(suggest({ items: [], calc: { manualWeight: 70 } }).components).toMatchObject([{ kind: "homework", weight: 30 }]);
    const s = suggest({ items, syllabus: { weights: [{ name: "תרגילים", kind: "homework", pct: 10 }, { name: "מבחן אמצע", kind: "quiz", pct: 20 }, { name: "מבחן", kind: "exam", pct: 70 }], magen: true }, meta: { attempts: [{ id: "a", term: "a", score: 58 }, { id: "b", term: "b", score: 81 }] } });
    expect(s.components.map((x) => [x.kind, x.weight, x.rule])).toEqual([["homework", 10, P], ["midterm", 20, M]]);
    expect(s.finalExam.sittings).toEqual({ moedA: 58, moedB: 81 }); expect(examWeight(s)).toBe(70);
    expect(suggest({ items: [] })).toEqual(blank());
  });
  it("a syllabus line can say magen for one part only", () => {
    const s = fromSyllabus({ weights: [{ name: "ש״ב", kind: "homework", pct: 15, magen: false }, { name: "אמצע", kind: "midterm", pct: 20, magen: true }], magen: true, minExam: 60 });
    expect(s.components.map((x) => x.rule)).toEqual([M, P]); expect(s.finalExam.minExamGrade).toBe(60);
  });
  it.each([["תרגילי בית 15% (תקף), מבחן אמצע 20% (מגן), מבחן סופי 65%"], ["תרגילי בית 15% תקף מבחן אמצע 20% מגן מבחן סופי 65%"], ["15% תרגילי בית תקף, 20% בוחן אמצע מגן, 65% מבחן סופי"], ["שיעורי בית 15% תקף\nבוחן אמצע (מגן) 20%\nמבחן 65%"], ["Homework 15%, midterm 20% (magen), final exam 65%"]])("reads magen per part: %s", (text) => {
    const s = fromSyllabus(parseSyllabus(text)); expect(s.components.map((x) => [x.kind, x.weight, x.rule])).toEqual([["homework", 15, M], ["midterm", 20, P]]);
  });
  it("with a model: the course grade enters the average, a typed final grade still wins, a failed minimum earns nothing", () => {
    const model = { ...withParts(blank(), PRESETS[0].parts.map(([kind, weight, rule]) => ({ kind, weight, rule }))), finalExam: { sittings: { moedA: 60, moedB: 75 }, sittingPolicy: "last" as const } };
    expect(finalOf({}, items, undefined, model).res.grade).toBe(76); expect(finalOf({ manual: 90 }, items, undefined, model).res.grade).toBe(90);
    expect(finalOf({}, items, undefined, { ...model, finalExam: { ...model.finalExam, sittings: { moedA: 56 }, minExamGrade: 60 } }).res).toMatchObject({ grade: 56, earnsCredits: false });
    expect(finalOf({}, [], undefined, { ...model, finalExam: { sittings: {}, sittingPolicy: "last" } }).res.grade).toBeNull();
  });
  it("new weights keep typed grades; a damaged record is refused, not guessed", () => {
    const s = { ...blank(), components: [{ ...part("homework", 20, P), source: "manual" as const, manualScore: 88 }] };
    expect(withParts(s, [{ kind: "homework", weight: 15, rule: M }, { kind: "homework", weight: 5, rule: M }]).components).toMatchObject([{ id: "homework", manualScore: 88, weight: 15 }, { id: "homework-2", weight: 5 }]);
    expect(cleanScheme(JSON.parse(JSON.stringify(s)))).toEqual(s); expect(cleanScheme(null)).toBeNull(); expect(cleanScheme({ components: "x" })).toBeNull();
    expect(cleanScheme({ components: [{ id: "a", kind: "?", weight: 400 }], finalExam: { sittings: { moedA: 999 } } })).toMatchObject({ components: [{ kind: "other", weight: 100, rule: M }], finalExam: { sittings: { moedA: 100 } } });
  });
});
