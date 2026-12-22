/** Grade arithmetic on Moodle grade report rows. Pure functions, no I/O. */
import type { Grade } from "../db/db";
import { applyQuota, type QuotaRules } from "./quota";

export const isLeaf = (g: Grade) => g.itemtype === "mod" || g.itemtype === "manual";

/** Score on a 0–100 scale, or null when there is no grade. */
export function pct(g: Pick<Grade, "raw" | "min" | "max">): number | null {
  if (g.raw === null || g.raw === undefined || g.max <= g.min) return null;
  return ((g.raw - g.min) / (g.max - g.min)) * 100;
}

/**
 * Each item's share of the course total. Moodle reports weightraw relative to the parent category,
 * so the share is the product of weights up the category tree (the course category counts as 1).
 */
export function effectiveWeights(items: Grade[]): Map<number, number> {
  const out = new Map<number, number>();
  const courseItem = items.find((g) => g.itemtype === "course");
  const catItem = new Map(items.filter((g) => g.itemtype === "category" && g.iteminstance !== undefined).map((g) => [g.iteminstance!, g]));
  const top = courseItem?.iteminstance;
  const catShare = (catId: number | undefined, depth = 0): number | null => {
    if (catId === undefined || catId === top || depth > 20) return 1;
    const c = catItem.get(catId);
    if (!c) return 1;
    if (c.weight === undefined) return null;
    const up = catShare(c.categoryid, depth + 1);
    return up === null ? null : c.weight * up;
  };
  for (const g of items) {
    if (!isLeaf(g) || g.weight === undefined) continue;
    const up = catShare(g.categoryid);
    if (up !== null) out.set(g.itemId, g.weight * up);
  }
  return out;
}

export interface Standing {
  /** Weighted average of what is graded so far, 0–100 (null if nothing graded). Ungraded items never count as 0. */
  soFar: number | null;
  /** Share of the course already graded, 0–1. */
  gradedShare: number;
  /** Moodle's own course total, 0–100, when it shows one. Some sites count empty grades as 0 in it. */
  moodleTotal: number | null;
  /** Gradable items, and how many of them have a grade. */
  items: number;
  graded: number;
  /** The number to show for the course: Moodle's total once everything is graded, else the fair average so far. */
  shown: number | null;
  /** Items left out by a "lowest K don't count" rule. */
  dropped: Set<number>;
}

export function standing(items: Grade[], rules?: QuotaRules): Standing {
  const { weights: w, dropped } = applyQuota(items, effectiveWeights(items), rules);
  const leaves = items.filter(isLeaf);
  const gradedLeaves = leaves.filter((g) => pct(g) !== null);
  let sum = 0, share = 0;
  for (const g of gradedLeaves) {
    const wt = w.get(g.itemId);
    if (!wt) continue;
    sum += wt * pct(g)!; share += wt;
  }
  let soFar = share > 0 ? sum / share : null;
  // No weights from Moodle: fall back to points (what was earned out of what was graded).
  if (soFar === null && gradedLeaves.length && !leaves.some((g) => w.has(g.itemId))) {
    let got = 0, max = 0;
    for (const g of gradedLeaves) { if (dropped.has(g.itemId)) continue; got += g.raw! - g.min; max += g.max - g.min; }
    soFar = max > 0 ? (got / max) * 100 : null;
  }
  const total = items.find((g) => g.itemtype === "course");
  const moodleTotal = total ? pct(total) : null;
  const ungraded = leaves.length - gradedLeaves.length;
  // Moodle's total doesn't know a rule the student set, so with dropped items ours is the right one.
  const shown = (ungraded > 0 || dropped.size > 0) && soFar !== null ? soFar : moodleTotal ?? soFar;
  return { soFar, gradedShare: share, moodleTotal, items: leaves.length, graded: gradedLeaves.length, shown, dropped };
}

export interface NeedInput {
  items: Grade[];
  /** The exam: an ungraded item from the report, or a weight (0–1) typed by the user. */
  examItemId?: number;
  examWeight?: number;
  target: number;
  /** What to assume for other items that are not graded yet (0–100). */
  assumeOthers: number;
  /** Protective grade: the final is the better of the weighted grade and the exam alone. */
  magen?: boolean;
  /** Minimum exam grade to pass the course at all (often 55 or 60), whatever the weighted grade. */
  minExam?: number;
  /** "Lowest K don't count" per group; ungraded items take the assumed grade when choosing the lowest. */
  rules?: QuotaRules;
}

export interface NeedResult {
  required: number; // exam grade needed, may be ≤0 or >100
  status: "done" | "ok" | "impossible";
  /** The minimum exam grade, not the target, decided the answer. */
  byMinExam?: boolean;
  finalFor: (exam: number) => number;
  examWeight: number;
}

export function needOnExam(i: NeedInput): NeedResult | null {
  const w = applyQuota(i.items, effectiveWeights(i.items), i.rules, { assume: i.assumeOthers, exam: i.examItemId }).weights;
  const examW = i.examItemId !== undefined ? w.get(i.examItemId) ?? 0 : i.examWeight ?? 0;
  if (examW <= 0) return null;
  let known = 0, total = examW;
  for (const g of i.items) {
    if (!isLeaf(g) || g.itemId === i.examItemId) continue;
    const wt = w.get(g.itemId);
    if (!wt) continue;
    const p = pct(g);
    known += wt * (p ?? i.assumeOthers);
    total += wt;
  }
  // When the user types an exam weight on top of Moodle's items, the weights no longer sum to 1: scale back.
  const finalFor = (e: number) => {
    const weighted = (known + examW * e) / total;
    return i.magen ? Math.max(weighted, e) : weighted;
  };
  let required = (i.target * total - known) / examW;
  if (i.magen) required = Math.min(required, i.target);
  if (!Number.isFinite(required)) return null;
  const min = i.minExam && i.minExam > 0 ? Math.min(i.minExam, 100) : 0;
  const byMinExam = min > 0 && required < min;
  if (byMinExam) required = min;
  return { required, examWeight: examW / total, finalFor, byMinExam, status: required > 100 ? "impossible" : required <= 0 ? "done" : "ok" };
}

/** Weighted average by credits (נקודות זכות). Courses without a grade or credits are left out. */
export function weightedAverage(rows: { grade: number | null; credits: number; include: boolean }[]) {
  let sum = 0, credits = 0;
  for (const r of rows) {
    if (!r.include || r.grade === null || !(r.credits > 0)) continue;
    sum += r.grade * r.credits; credits += r.credits;
  }
  return { average: credits ? sum / credits : null, credits };
}

/* ---------- Israeli academic reality: exam sittings (מועדים), pass/exempt, credits earned ---------- */

export type Term = "a" | "b" | "c" | "special";
export interface Attempt { id: string; term: Term; score?: number | null; date?: number; notes?: string }
export type Outcome = "numeric" | "pass" | "fail" | "exempt" | "pending";
export interface CourseMeta {
  credits?: number;
  manual?: number | null;
  include?: boolean;
  outcome?: Outcome;
  attempts?: Attempt[];
  /** Which sitting counts: the last one taken (default, most Israeli universities) or the best. */
  attemptRule?: "last" | "best";
  /** Degree requirement this course fills. */
  category?: Category;
}

export const CATEGORIES = ["required", "faculty", "free", "seminar", "thesis", "enrichment", "science"] as const;
export type Category = (typeof CATEGORIES)[number];

const TERM_ORDER: Record<Term, number> = { a: 0, b: 1, c: 2, special: 3 };

/** The sitting that counts, or null when none has a score. */
export function countingAttempt(attempts: Attempt[] = [], rule: "last" | "best" = "last"): Attempt | null {
  const scored = attempts.filter((a) => typeof a.score === "number" && Number.isFinite(a.score));
  if (!scored.length) return null;
  if (rule === "best") return scored.reduce((b, a) => (a.score! > b.score! ? a : b));
  return scored.reduce((l, a) => {
    const byDate = a.date && l.date ? a.date - l.date : 0;
    return byDate > 0 || (byDate === 0 && TERM_ORDER[a.term] >= TERM_ORDER[l.term]) ? a : l;
  });
}

export interface CourseFinal {
  /** Number that goes into the weighted average, or null. */
  grade: number | null;
  /** Counted in the average's denominator. */
  inAverage: boolean;
  /** Counted in credits earned towards the degree. */
  earnsCredits: boolean;
  attemptId?: string;
}

/**
 * Final result of one course. Pass and exempt earn credits but stay out of the average; fail and
 * pending do neither. A numeric course uses, in order: the counting sitting, the typed final, Moodle's total.
 */
export function courseFinal(m: CourseMeta, moodleTotal: number | null, passMark = 55): CourseFinal {
  const outcome = m.outcome ?? "numeric";
  if (outcome === "pass" || outcome === "exempt") return { grade: null, inAverage: false, earnsCredits: true };
  if (outcome === "fail" || outcome === "pending") return { grade: null, inAverage: false, earnsCredits: false };
  const att = countingAttempt(m.attempts, m.attemptRule);
  const raw = att?.score ?? m.manual ?? moodleTotal;
  const grade = typeof raw === "number" && Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : null;
  return { grade, inAverage: grade !== null && m.include !== false, earnsCredits: grade !== null && grade >= passMark, attemptId: att?.id };
}

/** Weighted average and total credits: two separate numbers, as transcripts show them. */
export function transcript(rows: { final: CourseFinal; credits: number }[]) {
  let sum = 0, avgCredits = 0, earned = 0;
  for (const r of rows) {
    if (!(r.credits > 0)) continue;
    if (r.final.inAverage && r.final.grade !== null) { sum += r.final.grade * r.credits; avgCredits += r.credits; }
    if (r.final.earnsCredits) earned += r.credits;
  }
  return { average: avgCredits ? sum / avgCredits : null, averageCredits: avgCredits, earnedCredits: earned };
}

/* ---------- Exam sensitivity matrix: final grade for each exam grade × assumption about the rest ---------- */

export type Cell = { final: number; state: "fail-min" | "fail" | "magen" | "pass" | "excellent" };
export interface Matrix { exams: number[]; assumptions: number[]; cells: Cell[][] }

/**
 * Rows are exam grades (from `from` to 100 by `step`), columns are what the not-yet-graded items might get.
 * Each cell is the final grade, rounded like a transcript (whole numbers), and its state.
 */
export function sensitivity(base: Omit<NeedInput, "target" | "assumeOthers">, opts: { from?: number; step?: number; assumptions?: number[]; passMark?: number } = {}): Matrix | null {
  const step = Math.max(1, Math.min(50, Math.round(opts.step ?? 5)));
  const from = Math.max(0, Math.min(100, Math.round(opts.from ?? 50)));
  const assumptions = (opts.assumptions ?? [60, 70, 80, 90]).map((a) => Math.max(0, Math.min(100, a)));
  const pass = opts.passMark ?? 55;
  const exams: number[] = [];
  for (let e = from; e <= 100; e += step) exams.push(e);
  if (exams[exams.length - 1] !== 100) exams.push(100);
  const cells: Cell[][] = [];
  for (const e of exams) {
    const row: Cell[] = [];
    for (const a of assumptions) {
      const plain = needOnExam({ ...base, magen: false, target: pass, assumeOthers: a });
      if (!plain) return null;
      const weighted = plain.finalFor(e);
      const withMagen = base.magen ? Math.max(weighted, e) : weighted;
      const final = Math.round(Math.max(0, Math.min(100, withMagen)));
      const min = base.minExam && base.minExam > 0 ? base.minExam : 0;
      const state: Cell["state"] = min && e < min ? "fail-min" : final < pass ? "fail" : base.magen && e > weighted ? "magen" : final >= 90 ? "excellent" : "pass";
      row.push({ final, state });
    }
    cells.push(row);
  }
  return { exams, assumptions, cells };
}

/* ---------- What-if over the whole degree ---------- */

export interface WhatIfRow { id: string; credits: number; final: CourseFinal; /** A grade to try instead (a retake or a prediction). */ tryGrade?: number | null; rule?: "last" | "best" }

/** Average now and with the tried grades. A retake under "best" only counts when it is higher. */
export function whatIf(rows: WhatIfRow[]) {
  const now = transcript(rows);
  const tried = transcript(rows.map((r) => {
    if (r.tryGrade === null || r.tryGrade === undefined || !Number.isFinite(r.tryGrade)) return r;
    const g = Math.max(0, Math.min(100, r.tryGrade));
    const grade = r.rule === "best" && r.final.grade !== null ? Math.max(r.final.grade, g) : g;
    return { ...r, final: { grade, inAverage: true, earnsCredits: grade >= 55 } };
  }));
  const delta = now.average !== null && tried.average !== null ? tried.average - now.average : null;
  return { now, tried, delta };
}

/* ---------- Charts data ---------- */

/** Weighted average per semester, in semester order. */
export function trendBySemester(rows: { semester?: string; final: CourseFinal; credits: number }[]) {
  const by = new Map<string, { final: CourseFinal; credits: number }[]>();
  for (const r of rows) if (r.semester) by.set(r.semester, [...(by.get(r.semester) ?? []), r]);
  let cumRows: { final: CourseFinal; credits: number }[] = [];
  return [...by.keys()].sort().map((s) => {
    cumRows = [...cumRows, ...by.get(s)!];
    return { semester: s, average: transcript(by.get(s)!).average, cumulative: transcript(cumRows).average };
  }).filter((p) => p.average !== null);
}

/** Counts in buckets of `size` (last bucket includes 100). */
export function histogram(values: number[], size = 10) {
  const n = Math.ceil(100 / size);
  const bins = Array.from({ length: n }, (_, i) => ({ from: i * size, to: Math.min(100, (i + 1) * size), count: 0 }));
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    const i = Math.min(n - 1, Math.max(0, Math.floor(v / size)));
    bins[i].count++;
  }
  return bins;
}
