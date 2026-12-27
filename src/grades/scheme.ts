/**
 * How one course's grade is made, the Israeli way: homework, a midterm and other parts, each counting always (תקף) or
 * only when it helps (מגן), and a final exam with sittings. Pure functions, no I/O.
 *
 * Kept per course under `grades.model.<id>`, only once the student set something. Until then the screens show a
 * suggestion, and the average works exactly as it did before.
 */
import type { Grade } from "../db/db";
import { countingAttempt, courseFinal, effectiveWeights, isLeaf, pct, standing, type Cell, type CourseFinal, type CourseMeta, type Matrix } from "./calc";
import { applyQuota, type QuotaRules } from "./quota";

export const COMPONENT_KINDS = ["homework", "midterm", "lab", "project", "quiz", "other"] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];
export type Rule = "mandatory" | "protective";
export interface GradeComponent {
  id: string; kind: ComponentKind;
  /** The student's or the syllabus's own name for it; empty: the kind's name. */
  label?: string;
  /** Percent of the course, 0–100. */
  weight: number;
  rule: Rule;
  /** "manual": `manualScore` counts, whatever Moodle says. */
  source: "moodle" | "manual";
  manualScore?: number;
}
export const SITTINGS = ["moedA", "moedB", "moedC", "special"] as const;
export type Sitting = (typeof SITTINGS)[number];
export interface FinalExam { sittings: Partial<Record<Sitting, number>>; sittingPolicy: "last" | "best"; minExamGrade?: number }
export interface CourseGradeScheme {
  v: 1;
  components: GradeComponent[];
  finalExam: FinalExam;
  /** Moodle items the student moved by hand: item id → a component's id, a sitting, or "ignore". Everything else goes by its name. */
  placed?: Record<string, string>;
}
export const modelKey = (courseId: string) => `grades.model.${courseId}`;

const clamp = (n: number, a = 0, b = 100) => Math.max(a, Math.min(b, n));
const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
export const sumOf = (c: Pick<GradeComponent, "weight">[]) => Math.round(c.reduce((n, x) => n + x.weight, 0) * 100) / 100;
export const examWeight = (s: Pick<CourseGradeScheme, "components">) => Math.max(0, Math.round((100 - sumOf(s.components)) * 100) / 100);

/* ---------- The grade ---------- */

export interface Scored { id: string; weight: number; rule: Rule; score: number | null }
export interface Part { id: string; score: number | null; baseWeight: number; effectiveWeight: number; rule: Rule; activated: boolean }
export interface CourseGrade {
  /** The course grade; null until there is an exam grade (or when the course has no exam and nothing is graded). */
  final: number | null;
  /** The weighted average of what is known so far, exam or not. */
  partial: number | null;
  exam: number | null;
  examBaseWeight: number; examEffectiveWeight: number;
  parts: Part[];
  /** Parts that always count and have no grade yet: left out, and the rest is scaled to 100%. */
  missing: string[];
  failedMinExam: boolean;
}

/** The exam grade that counts among the sittings taken. */
export function examScore(f: FinalExam): number | null {
  const taken = SITTINGS.map((k) => f.sittings[k]).filter(isNum);
  return !taken.length ? null : f.sittingPolicy === "best" ? Math.max(...taken) : taken[taken.length - 1];
}

/** F(E), before any scaling: what each part and the exam weigh when the exam grade is `e`. */
function weigh(parts: Scored[], wE: number, e: number) {
  let sum = 0, total = 0, exam = wE;
  const out = parts.map((c): Part => {
    const counts = c.score !== null && (c.rule === "mandatory" || c.score > e);
    if (counts) { sum += c.weight * c.score!; total += c.weight; }
    else if (c.rule === "protective") exam += c.weight; // rolls into the exam
    return { id: c.id, score: c.score, baseWeight: c.weight, effectiveWeight: counts ? c.weight : 0, rule: c.rule, activated: counts };
  });
  return { parts: out, exam, value: exam + total > 0 ? (sum + exam * e) / (exam + total) : null, total: exam + total };
}

export function courseGrade(parts: Scored[], exam: number | null, minExamGrade?: number): CourseGrade {
  const wE = examWeight({ components: parts as unknown as GradeComponent[] });
  const missing = parts.filter((c) => c.rule === "mandatory" && c.score === null && c.weight > 0).map((c) => c.id);
  const known = parts.filter((c) => c.score !== null && c.weight > 0), share = known.reduce((n, c) => n + c.weight, 0);
  if (exam === null) {
    const partial = share ? known.reduce((n, c) => n + c.weight * c.score!, 0) / share : null;
    return { final: wE === 0 ? partial : null, partial, exam: null, examBaseWeight: wE, examEffectiveWeight: wE, missing, failedMinExam: false,
      parts: parts.map((c) => ({ id: c.id, score: c.score, baseWeight: c.weight, effectiveWeight: c.score === null ? 0 : c.weight, rule: c.rule, activated: c.score !== null })) };
  }
  const failed = isNum(minExamGrade) && exam < minExamGrade;
  if (failed) { // the exam wasn't passed: nothing rescues the grade
    return { final: exam, partial: exam, exam, examBaseWeight: wE, examEffectiveWeight: 100, missing, failedMinExam: true,
      parts: parts.map((c) => ({ id: c.id, score: c.score, baseWeight: c.weight, effectiveWeight: 0, rule: c.rule, activated: false })) };
  }
  const w = weigh(parts, wE, exam);
  return { final: w.value, partial: w.value, exam, examBaseWeight: wE, examEffectiveWeight: w.exam, parts: w.parts, missing, failedMinExam: false };
}

export interface Required {
  /** null when no grade is enough. */
  requiredExam: number | null;
  status: "achievable" | "guaranteed" | "impossible";
  activatedProtectiveIds: string[];
  effectiveFinalWeight: number;
  /** The minimum exam grade decided the answer, not the target. */
  byMinExam: boolean;
  /** The course grade with 100 in the exam. */
  best: number;
}

/**
 * The lowest exam grade that gives the target. F is continuous, piecewise linear and never falls as the exam grade rises,
 * and it bends only where the exam meets a protective grade, so the answer is found exactly inside one straight piece.
 */
export function solveRequiredFinalExam(parts: Scored[], target: number, minExamGrade?: number): Required | null {
  if (!Number.isFinite(target)) return null;
  const wE = examWeight({ components: parts as unknown as GradeComponent[] }), F = (e: number) => weigh(parts, wE, e).value;
  const best = F(100), low = F(0);
  if (best === null || low === null || weigh(parts, wE, 100).exam <= 0) return null; // no exam in this course
  const min = isNum(minExamGrade) ? clamp(minExamGrade) : 0;
  const done = (e: number | null, status: Required["status"], byMinExam = false): Required => {
    const at = weigh(parts, wE, e ?? 100);
    return { requiredExam: e, status, byMinExam, best, effectiveFinalWeight: at.exam, activatedProtectiveIds: at.parts.filter((p) => p.rule === "protective" && p.activated).map((p) => p.id) };
  };
  if (best < target - 1e-9) return done(null, "impossible");
  if (low >= target - 1e-9) return done(min, "guaranteed", min > 0);
  const knots = [...new Set([0, 100, ...parts.filter((p) => p.rule === "protective" && p.score !== null).map((p) => clamp(p.score!))])].sort((a, b) => a - b);
  let e = 100;
  for (let i = 1; i < knots.length; i++) {
    const a = knots[i - 1], b = knots[i], fa = F(a)!, fb = F(b)!;
    if (fb < target - 1e-12) continue;
    e = fb > fa ? clamp(a + ((target - fa) * (b - a)) / (fb - fa), a, b) : a;
    break;
  }
  return e < min ? done(min, "achievable", true) : done(e, "achievable");
}

/** The final grade for each exam grade; more columns when a part has no grade yet and has to be guessed. */
export function sensitivity(parts: Scored[], o: { minExamGrade?: number; step?: number; from?: number; assumptions?: number[]; passMark?: number } = {}): Matrix | null {
  const step = clamp(Math.round(o.step ?? 5), 1, 50), from = clamp(Math.round(o.from ?? 50)), pass = o.passMark ?? 55;
  const open = parts.some((p) => p.score === null && p.weight > 0), assumptions = open ? (o.assumptions ?? [60, 70, 80, 90]).map((a) => clamp(a)) : [];
  if (examWeight({ components: parts as unknown as GradeComponent[] }) <= 0 && !parts.some((p) => p.rule === "protective" && p.weight > 0)) return null;
  const exams: number[] = [];
  for (let e = from; e <= 100; e += step) exams.push(e);
  if (exams[exams.length - 1] !== 100) exams.push(100);
  const cells = exams.map((e) => (open ? assumptions : [0]).map((a): Cell => {
    const g = courseGrade(withAssumed(parts, open ? a : null), e, o.minExamGrade), final = Math.round(clamp(g.final ?? 0));
    const shield = g.parts.some((p) => p.rule === "protective" && p.activated && p.baseWeight > 0);
    return { final, state: g.failedMinExam ? "fail-min" : final < pass ? "fail" : final >= 90 ? "excellent" : shield ? "magen" : "pass" };
  }));
  return { exams, assumptions, cells };
}
export const withAssumed = (parts: Scored[], a: number | null): Scored[] => (a === null ? parts : parts.map((p) => (p.score === null ? { ...p, score: a } : p)));

/* ---------- Moodle's items ---------- */

const letter = (s: string): Sitting | null => {
  const m = /(?:מועד|moed|sitting|term)\s*["'׳]?\s*([אבגabc])(?![א-תa-z])/i.exec(s)?.[1].toLowerCase();
  return m ? (({ א: "moedA", ב: "moedB", ג: "moedC", a: "moedA", b: "moedB", c: "moedC" }) as Record<string, Sitting>)[m] : null;
};
/** What a Moodle item is, from its name (Hebrew or English), then from the kind of activity. Null: can't tell. */
export function classifyItem(name: string, module?: string): ComponentKind | Sitting | null {
  const s = name.replace(/[\u0591-\u05C7\u200e\u200f]/g, "").replace(/[״“”]/g, '"').replace(/[׳’`]/g, "'");
  if (/השתתפות|נוכחות|\bparticipation\b|\battendance\b/i.test(s)) return null; // not homework: the student chooses what it counts as
  if (/לדוגמ|ניסיון|ניסוי כלים|\bmock\b|\bpractice\b|\bsample\b/i.test(s)) return null;
  if (/אמצע|ביניים|(?:מבחן|בוחן|בחינת|מועד)\s+מגן|\bmid[- ]?term|\bmid[- ]?exam/i.test(s)) return "midterm";
  if (/מועד\s*מיוחד|special (?:term|sitting)/i.test(s)) return "special";
  if (/מעבד|\blabs?\b|laborator/i.test(s)) return "lab";
  if (/פרו?י?י?קט|\bprojects?\b|עבוד(?:ה|ת) (?:מסכמת|סיום|גמר)|(?:final|term) paper/i.test(s)) return "project";
  const at = letter(s), exam = /מבחן|בחינה|בחינת|\bfinal\b|\bexam\b/i.test(s);
  if (at && exam) return at;
  if (/בוחן|בחנים|\bquiz/i.test(s)) return "quiz";
  if (/תרגיל|תרגול|עבוד(?:ה|ת|ות)|ש"ב|ש''ב|שיעור(?:י|ה)[ -]?ה?בית|מטל(?:ה|ות|ת)|הגש(?:ה|ות|ת)|גיליו(?:ן|נות)|ממ"ן|ממ"ח|\bhw(?![a-z])|home ?work|assignment|\bexercises?\b|\bex\s*\.?\s*\d+|webwork|problem set|\bsheet\s*\d/i.test(s)) return "homework";
  if (at) return at;
  if (exam) return "moedA";
  return module === "assign" ? "homework" : module === "quiz" ? "quiz" : null;
}

export interface Bucket { score: number | null; items: Grade[]; dropped: Set<number>; graded: number }
export interface Resolved {
  parts: Scored[];
  /** The same exam, with Moodle's grades where the student typed none. */
  finalExam: FinalExam;
  /** By component id and by sitting. */
  buckets: Record<string, Bucket>;
  /** Items nobody counts: ignored by the student, or of a kind this course has no part for. */
  loose: Grade[];
  bucketOf: Record<number, string>;
}

/** The average of some items, with the course's "lowest K don't count" rule. Moodle's weights when it has them for all, else a plain average. */
function average(list: Grade[], all: Grade[], rules?: QuotaRules): Bucket {
  const raw = effectiveWeights(all), weighted = list.every((g) => g.moodleDropped || (raw.get(g.itemId) ?? 0) > 0);
  const { weights, dropped } = applyQuota(all, weighted ? raw : new Map(), rules);
  let sum = 0, w = 0, graded = 0;
  for (const g of list) {
    const p = pct(g); if (p === null) continue;
    graded++; if (dropped.has(g.itemId) || g.moodleDropped) continue;
    const x = weighted ? weights.get(g.itemId) ?? 0 : 1; sum += x * p; w += x;
  }
  return { score: w > 0 ? sum / w : null, items: list, dropped: new Set(list.filter((g) => dropped.has(g.itemId)).map((g) => g.itemId)), graded };
}

/** Puts Moodle's grades into the course's structure. Nothing is stored: a new grade in Moodle is simply read next time. */
export function resolve(s: CourseGradeScheme, items: Grade[], rules?: QuotaRules): Resolved {
  const ids = new Set(s.components.map((c) => c.id)), by = new Map<string, Grade[]>(), loose: Grade[] = [], bucketOf: Record<number, string> = {};
  for (const g of items) {
    if (!isLeaf(g)) continue;
    const put = s.placed?.[g.itemId], auto = put && (put === "ignore" || ids.has(put) || SITTINGS.includes(put as Sitting)) ? put : classifyItem(g.name, g.itemmodule);
    const to = auto && auto !== "ignore" ? (ids.has(auto) || SITTINGS.includes(auto as Sitting) ? auto : s.components.find((c) => c.kind === auto)?.id) : undefined;
    bucketOf[g.itemId] = to ?? "ignore";
    if (to) by.set(to, [...(by.get(to) ?? []), g]); else loose.push(g);
  }
  const buckets: Record<string, Bucket> = {};
  for (const [k, list] of by) {
    // Two sittings of one midterm: the last one graded, not their average.
    const again = s.components.find((c) => c.id === k)?.kind === "midterm" ? list.filter((g) => letter(g.name) && pct(g) !== null).sort((a, b) => letter(a.name)!.localeCompare(letter(b.name)!)) : [];
    buckets[k] = average(again.length > 1 ? again.slice(-1) : list, items, rules);
    if (again.length > 1) buckets[k].items = list;
  }
  const sittings = { ...s.finalExam.sittings };
  for (const k of SITTINGS) if (!isNum(sittings[k])) { const m = buckets[k]?.score; if (isNum(m)) sittings[k] = m; else delete sittings[k]; }
  return {
    parts: s.components.map((c) => ({ id: c.id, weight: c.weight, rule: c.rule, score: c.source === "manual" ? (isNum(c.manualScore) ? c.manualScore : null) : buckets[c.id]?.score ?? null })),
    finalExam: { ...s.finalExam, sittings }, buckets, loose, bucketOf,
  };
}
export function gradeOf(s: CourseGradeScheme, items: Grade[], rules?: QuotaRules) {
  const r = resolve(s, items, rules);
  return { ...r, grade: courseGrade(r.parts, examScore(r.finalExam), s.finalExam.minExamGrade) };
}

/* ---------- Building one ---------- */

export const blank = (): CourseGradeScheme => ({ v: 1, components: [], finalExam: { sittings: {}, sittingPolicy: "last" } });
export const part = (kind: ComponentKind, weight: number, rule: Rule, taken: string[] = []): GradeComponent => {
  let id: string = kind; for (let i = 2; taken.includes(id); i++) id = `${kind}-${i}`;
  return { id, kind, weight, rule, source: "moodle" };
};
export const PRESETS: { id: string; parts: [ComponentKind, number, Rule][] }[] = [
  { id: "hw20", parts: [["homework", 20, "protective"]] },
  { id: "year1", parts: [["homework", 15, "protective"], ["midterm", 20, "protective"]] },
  { id: "mixed", parts: [["homework", 15, "mandatory"], ["midterm", 20, "protective"]] },
  { id: "exam", parts: [] },
];
/** New weights and rules; grades already typed and items already moved stay. */
export function withParts(s: CourseGradeScheme, parts: (Pick<GradeComponent, "kind" | "weight" | "rule"> & { label?: string })[]): CourseGradeScheme {
  const left = [...s.components], out: GradeComponent[] = [];
  for (const p of parts) {
    const i = left.findIndex((c) => c.kind === p.kind), old = i >= 0 ? left.splice(i, 1)[0] : undefined;
    const fresh = part(p.kind, p.weight, p.rule, [...out, ...left].map((c) => c.id));
    out.push({ ...(old ?? fresh), weight: p.weight, rule: p.rule, ...(p.label ? { label: p.label } : {}) });
  }
  return { ...s, components: out };
}

export interface SyllabusWeights { weights: { name: string; kind: string; pct: number; magen?: boolean }[]; magen?: boolean; minExam?: number }
/** From a syllabus: which parts are protective comes from each line; one general "magen" is about the homework, or about everything when there is none. */
export function fromSyllabus(d: SyllabusWeights, base = blank()): CourseGradeScheme {
  const parts = d.weights.filter((w) => w.kind !== "exam"), told = parts.some((w) => w.magen !== undefined), hw = parts.some((w) => w.kind === "homework");
  // Two lines of one name (the first and a corrected one) are one part.
  const list = parts.map((w) => ({ kind: (w.kind === "quiz" && classifyItem(w.name) === "midterm" ? "midterm" : COMPONENT_KINDS.includes(w.kind as ComponentKind) ? w.kind : "other") as ComponentKind, weight: clamp(w.pct), label: w.name,
    rule: (w.magen ?? (!told && !!d.magen && (hw ? w.kind === "homework" : true))) ? "protective" : "mandatory" as Rule }));
  const s = list.length || d.weights.length ? withParts(base, list as Parameters<typeof withParts>[1]) : base;
  return d.minExam === undefined ? s : { ...s, finalExam: { ...s.finalExam, minExamGrade: d.minExam } };
}

const TERM: Record<string, Sitting> = { a: "moedA", b: "moedB", c: "moedC", special: "special" };
/**
 * What to show for a course that was never set: from the syllabus, else from what the old calculator remembered,
 * else from Moodle's own weights. Exam sittings typed earlier are carried over.
 */
export function suggest(o: { items: Grade[]; syllabus?: SyllabusWeights | null; calc?: { manualWeight?: number; magen?: boolean; minExam?: number } | null; meta?: CourseMeta }): CourseGradeScheme {
  let s = blank();
  const add = (kind: ComponentKind, w: number, rule: Rule) => { s = { ...s, components: [...s.components, part(kind, Math.round(w * 10) / 10, rule, s.components.map((c) => c.id))] }; };
  const kinds = new Map<ComponentKind, number>(), w = effectiveWeights(o.items);
  let exam = 0;
  for (const g of o.items) if (isLeaf(g)) {
    const k = classifyItem(g.name, g.itemmodule), x = (w.get(g.itemId) ?? 0) * 100;
    if (k && SITTINGS.includes(k as Sitting)) exam = Math.max(exam, x); else if (x > 0) { const kind = (k ?? "other") as ComponentKind; kinds.set(kind, (kinds.get(kind) ?? 0) + x); }
  }
  const total = [...kinds.values()].reduce((a, b) => a + b, 0), rule: Rule = o.calc?.magen || o.syllabus?.magen ? "protective" : "mandatory", mw = o.calc?.manualWeight;
  if (o.syllabus?.weights.length) s = fromSyllabus(o.syllabus, s);
  else if (total > 0 && total <= 100.5 && (exam > 0 || total < 99.5)) for (const [k, x] of kinds) add(k, Math.min(100, x), rule);
  else if (mw !== undefined && mw !== 60 && mw > 0 && mw < 100) add("homework", 100 - mw, rule);
  if (o.syllabus?.minExam) s.finalExam = { ...s.finalExam, minExamGrade: clamp(o.syllabus.minExam) };
  if (o.calc?.minExam && s.finalExam.minExamGrade === undefined) s.finalExam.minExamGrade = clamp(o.calc.minExam);
  const list = o.meta?.attempts ?? [];
  if (list.length) {
    s.finalExam = { ...s.finalExam, sittingPolicy: o.meta?.attemptRule ?? "last", sittings: Object.fromEntries(list.filter((a) => isNum(a.score)).map((a) => [TERM[a.term], clamp(a.score!)])) };
    // Dates that say another order than the letters do: keep the one that counted.
    const was = countingAttempt(list, o.meta?.attemptRule)?.score;
    if (isNum(was) && examScore(s.finalExam) !== clamp(was)) s.finalExam.sittings = { moedA: clamp(was) };
  }
  return s;
}

/** Bounds for a stored model (an older or newer version of the app, another device). */
export function cleanScheme(raw: unknown): CourseGradeScheme | null {
  const o = raw as Partial<CourseGradeScheme> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.components) || !o.finalExam || typeof o.finalExam !== "object") return null;
  const seen = new Set<string>();
  const components = o.components.slice(0, 12).flatMap((c): GradeComponent[] => {
    if (!c || typeof c.id !== "string" || seen.has(c.id) || !isNum(c.weight)) return [];
    seen.add(c.id);
    return [{ id: c.id, kind: COMPONENT_KINDS.includes(c.kind) ? c.kind : "other", ...(c.label ? { label: String(c.label).slice(0, 80) } : {}), weight: clamp(c.weight), rule: c.rule === "protective" ? "protective" : "mandatory",
      source: c.source === "manual" ? "manual" : "moodle", ...(isNum(c.manualScore) ? { manualScore: clamp(c.manualScore) } : {}) }];
  });
  const f = o.finalExam, sittings = Object.fromEntries(SITTINGS.flatMap((k) => (isNum(f.sittings?.[k]) ? [[k, clamp(f.sittings[k]!)]] : [])));
  return { v: 1, components, finalExam: { sittings, sittingPolicy: f.sittingPolicy === "best" ? "best" : "last", ...(isNum(f.minExamGrade) && f.minExamGrade > 0 ? { minExamGrade: clamp(f.minExamGrade) } : {}) }, ...(o.placed ? { placed: o.placed } : {}) };
}

/* ---------- In the average ---------- */

/** A course's result for the average: a grade the student typed, else the course's own structure, else as before. */
export function finalOf(m: CourseMeta, items: Grade[], rules?: QuotaRules, model?: CourseGradeScheme | null) {
  const st = standing(items, rules), full = model ? gradeOf(model, items, rules) : null, g = full?.grade ?? null, sittings = full?.finalExam.sittings;
  const plain = (m.outcome ?? "numeric") === "numeric";
  if (!g || g.final === null || !plain || isNum(m.manual)) {
    // A model holds the sittings now; the old list would be counted as the whole course's grade.
    const old = model ? { ...m, attempts: undefined } : m;
    return { st, res: courseFinal(old, g?.partial ?? st.shown), modelled: false, grade: g, sittings };
  }
  const res: CourseFinal = courseFinal({ include: m.include, manual: Math.round(g.final) }, null);
  return { st, res: g.failedMinExam ? { ...res, earnsCredits: false } : res, modelled: true, grade: g, sittings };
}
