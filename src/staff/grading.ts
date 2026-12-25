/**
 * Teaching-staff grading workspace: the pure, tested part.
 * Rubric (questions with points + reusable deduction chips), per-student grades with pinned
 * highlights, group grades that reach every member unless overridden, a deterministic split of the
 * work between TAs, the "what's left for me" progress, and a safe CSV export.
 * Nothing here talks to Moodle or the network.
 */
import { BOM, toCsv } from "../lib/csv";

export interface Question { id: string; label: string; max: number }
export interface Deduction { id: string; label: string; points: number; q?: string }
export interface Rubric { questions: Question[]; deductions: Deduction[] }

export type PinCat = "error" | "good" | "question" | "note";
export const PIN_CATS: PinCat[] = ["error", "good", "question", "note"];
export interface Pin { id: string; cat: PinCat; quote?: string; comment: string; draft?: boolean }

export interface Grade {
  /** Points per question id; null = not graded yet. */
  q: Record<string, number | null>;
  deductions: string[];
  pins: Pin[];
  comment: string;
  /** Private to the staff, never sent to Moodle or to students. */
  staffNote?: string;
  recheck?: boolean;
  /** Set when the grade came from the group and the member was not changed by hand. */
  fromGroup?: string;
  /** Changed by hand after a group grade: later group grades don't overwrite it. */
  override?: boolean;
  by?: string;
  at: number;
  savedToMoodle?: number;
  /** A total imported from a spreadsheet; used only while no question score or deduction is entered. */
  imported?: number;
}

export interface Sub {
  userid: number; name: string; status: "submitted" | "draft" | "new"; late?: boolean; groupId?: number; groupName?: string; text?: string; files?: { name: string; url: string }[]; submittedAt?: number;
  /** The grade already saved in Moodle, by this staff member or another one. */
  moodleGrade?: number;
}

export const emptyGrade = (): Grade => ({ q: {}, deductions: [], pins: [], comment: "", at: 0 });

export const rubricMax = (r: Rubric) => r.questions.reduce((s, q) => s + (Number.isFinite(q.max) ? Math.max(0, q.max) : 0), 0);

/**
 * Total: the sum of question scores when any were entered, otherwise the maximum; then deductions.
 * Clamped to 0..max. null when nothing at all was graded.
 */
export function totalFor(g: Grade | undefined, r: Rubric): number | null {
  if (!g) return null;
  const max = rubricMax(r);
  const entered = r.questions.filter((q) => typeof g.q[q.id] === "number");
  if (!entered.length && !g.deductions.length) return typeof g.imported === "number" ? Math.max(0, Math.min(max, g.imported)) : null;
  const base = entered.length ? entered.reduce((s, q) => s + Math.min(q.max, Math.max(0, g.q[q.id] as number)), 0) : max;
  const ded = g.deductions.reduce((s, id) => s + Math.abs(r.deductions.find((d) => d.id === id)?.points ?? 0), 0);
  return Math.max(0, Math.min(max, Math.round((base - ded) * 100) / 100));
}

/** The same share of another maximum: 85 of 100 is 42.5 of 50. */
export const rescale = (total: number, from: number, to: number) => (from > 0 ? Math.round((total / from) * to * 100) / 100 : total);

export const isGraded = (g: Grade | undefined, r: Rubric) => totalFor(g, r) !== null;
/** Graded here, or already graded in Moodle (perhaps by another TA). */
export const isDone = (s: Sub, g: Grade | undefined, r: Rubric) => isGraded(g, r) || typeof s.moodleGrade === "number";
/** The grade to show: what was graded here, else what Moodle has. */
export const shownTotal = (s: Sub, g: Grade | undefined, r: Rubric): number | null => totalFor(g, r) ?? (typeof s.moodleGrade === "number" ? s.moodleGrade : null);

/** Moodle's grade string: "-1.00000" or empty when there is none. */
export function parseMoodleGrade(x: string | number | undefined | null): number | undefined {
  const n = typeof x === "number" ? x : parseFloat(String(x ?? ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

export type SortBy = "name" | "group" | "submitted";
const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** "group": members of a group next to each other, groups in natural order (2 before 10), no group last. */
export function sortSubs(subs: Sub[], by: SortBy): Sub[] {
  const out = [...subs];
  if (by === "name") return out.sort((a, b) => coll.compare(a.name, b.name));
  if (by === "submitted") return out.sort((a, b) => (a.submittedAt ?? Infinity) - (b.submittedAt ?? Infinity) || coll.compare(a.name, b.name));
  return out.sort((a, b) => {
    const ga = a.groupName ?? (a.groupId ? String(a.groupId) : ""), gb = b.groupName ?? (b.groupId ? String(b.groupId) : "");
    if (!ga !== !gb) return ga ? -1 : 1;
    return coll.compare(ga, gb) || coll.compare(a.name, b.name);
  });
}

/** The feedback a student sees: the comment, then each deduction and the student-facing pins. */
export function feedbackText(g: Grade, r: Rubric, labels: Record<PinCat, string>): string {
  const lines: string[] = [];
  if (g.comment.trim()) lines.push(g.comment.trim());
  for (const id of g.deductions) { const d = r.deductions.find((x) => x.id === id); if (d) lines.push(`−${Math.abs(d.points)}: ${d.label}`); }
  for (const p of g.pins) if (!p.draft && p.cat !== "note" && p.comment.trim()) lines.push(`${labels[p.cat]}: ${p.quote ? `"${p.quote.slice(0, 120)}" — ` : ""}${p.comment.trim()}`);
  return lines.join("\n");
}

/** Gives a group's grade to every member, except members changed by hand (override). */
export function applyToGroup(grades: Record<number, Grade>, members: number[], source: Grade, groupKey: string): Record<number, Grade> {
  const out = { ...grades };
  for (const u of members) {
    if (out[u]?.override) continue;
    out[u] = { ...source, pins: source.pins.map((p) => ({ ...p })), q: { ...source.q }, deductions: [...source.deductions], staffNote: out[u]?.staffNote, fromGroup: groupKey, override: false };
  }
  return out;
}

/** A hand edit of a group member's grade marks it as an override. */
export const asOverride = (g: Grade): Grade => (g.fromGroup ? { ...g, override: true } : g);

/* ---------- splitting work between TAs ---------- */

export interface Ta { id: string; name: string }
export type Split =
  | { mode: "none" }
  | { mode: "equal"; tas: string[] }
  | { mode: "questions"; byQuestion: Record<string, string> }
  /** Contiguous blocks of the submission list sorted by name (groups count once), 1-based and inclusive. */
  | { mode: "ranges"; ranges: { ta: string; from: number; to: number }[] };

/**
 * Equal split by submission (group submissions count once): units sorted by id, dealt in turn,
 * so every TA computes the same split on their own device.
 */
export function equalSplit(subs: Sub[], tas: string[]): Record<number, string> {
  if (!tas.length) return {};
  const units = new Map<string, number[]>();
  for (const s of subs.filter((x) => x.status === "submitted")) {
    const k = s.groupId ? `g${s.groupId}` : `u${s.userid}`;
    units.set(k, [...(units.get(k) ?? []), s.userid]);
  }
  const keys = [...units.keys()].sort((a, b) => (a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a < b ? -1 : 1));
  const out: Record<number, string> = {};
  keys.forEach((k, i) => { for (const u of units.get(k)!) out[u] = tas[i % tas.length]; });
  return out;
}

/** Units to grade (a group submission is one unit), sorted by name, so "students 1–40" means the same to every TA. */
export function gradingUnits(subs: Sub[]): { key: string; name: string; userids: number[] }[] {
  const units = new Map<string, { key: string; name: string; userids: number[] }>();
  for (const s of subs.filter((x) => x.status === "submitted")) {
    const key = s.groupId ? `g${s.groupId}` : `u${s.userid}`;
    const u = units.get(key) ?? { key, name: s.groupId ? (s.groupName || s.name) : s.name, userids: [] };
    u.userids.push(s.userid); units.set(key, u);
  }
  return [...units.values()].sort((a, b) => a.name.localeCompare(b.name, "he") || (a.key < b.key ? -1 : 1));
}

/** Equal contiguous blocks: with 10 units and 3 TAs, 1–4, 5–7, 8–10. */
export function defaultRanges(n: number, tas: string[]): { ta: string; from: number; to: number }[] {
  if (!tas.length || n <= 0) return tas.map((ta) => ({ ta, from: 0, to: -1 }));
  const base = Math.floor(n / tas.length), extra = n % tas.length;
  let at = 1;
  return tas.map((ta, i) => { const size = base + (i < extra ? 1 : 0); const r = { ta, from: at, to: at + size - 1 }; at += size; return r; });
}

/** Who grades each student under a range split. Later ranges win where ranges overlap. */
export function rangeSplit(subs: Sub[], ranges: { ta: string; from: number; to: number }[]): Record<number, string> {
  const out: Record<number, string> = {};
  gradingUnits(subs).forEach((u, i) => { for (const r of ranges) if (i + 1 >= r.from && i + 1 <= r.to) for (const id of u.userids) out[id] = r.ta; });
  return out;
}

/** Owner of each submission under an equal or range split. */
export const ownerMap = (split: Split, subs: Sub[]): Record<number, string> => (split.mode === "equal" ? equalSplit(subs, split.tas) : split.mode === "ranges" ? rangeSplit(subs, split.ranges) : {});

/** Is this submission (or question) mine to grade under the split? */
export function mine(split: Split, userid: number, ta: string, subs: Sub[]): boolean {
  if (split.mode === "none") return true;
  if (split.mode === "equal" || split.mode === "ranges") return ownerMap(split, subs)[userid] === ta;
  return Object.values(split.byQuestion).includes(ta);
}

/** Questions a TA grades (all of them unless split by question). */
export const myQuestions = (split: Split, r: Rubric, ta: string) => (split.mode === "questions" ? r.questions.filter((q) => split.byQuestion[q.id] === ta) : r.questions);

export interface Progress { assigned: number; done: number }

/** Each TA's assigned vs graded count. In a question split a unit is one (student, question). */
export function progressByTa(split: Split, subs: Sub[], grades: Record<number, Grade>, r: Rubric, tas: string[]): Record<string, Progress> {
  const out: Record<string, Progress> = Object.fromEntries(tas.map((t) => [t, { assigned: 0, done: 0 }]));
  const submitted = subs.filter((s) => s.status === "submitted");
  if (split.mode === "questions") {
    for (const q of r.questions) {
      const ta = split.byQuestion[q.id];
      if (!ta || !out[ta]) continue;
      for (const s of submitted) { out[ta].assigned++; if (typeof grades[s.userid]?.q[q.id] === "number") out[ta].done++; }
    }
    return out;
  }
  const owner = ownerMap(split, subs);
  for (const s of submitted) {
    const ta = split.mode === "equal" || split.mode === "ranges" ? owner[s.userid] : tas[0];
    if (!ta || !out[ta]) continue;
    out[ta].assigned++;
    if (isDone(s, grades[s.userid], r)) out[ta].done++;
  }
  return out;
}

/* ---------- the hub: filters and "continue where I left off" ---------- */

export type Filter = "todo" | "graded" | "late" | "group" | "recheck" | "all";

export function filterSubs(subs: Sub[], grades: Record<number, Grade>, r: Rubric, f: Filter): Sub[] {
  return subs.filter((s) => {
    const g = grades[s.userid];
    switch (f) {
      case "todo": return s.status === "submitted" && !isDone(s, g, r);
      case "graded": return isDone(s, g, r);
      case "late": return !!s.late;
      case "group": return !!s.groupId;
      case "recheck": return !!g?.recheck;
      default: return true;
    }
  });
}

/** Next submission to grade: after the last one opened, the first ungraded; wraps around. */
export function nextToGrade(list: Sub[], grades: Record<number, Grade>, r: Rubric, last?: number): Sub | null {
  const todo = (s: Sub) => s.status === "submitted" && !isDone(s, grades[s.userid], r);
  const i = last === undefined ? -1 : list.findIndex((s) => s.userid === last);
  for (let k = 1; k <= list.length; k++) { const s = list[(i + k + list.length) % list.length]; if (todo(s)) return s; }
  return null;
}

/** Grading question by question: the next submitted work without points for this question. */
export function nextForQuestion(list: Sub[], grades: Record<number, Grade>, q: string, last?: number): Sub | null {
  const i = last === undefined ? -1 : list.findIndex((s) => s.userid === last);
  for (let k = 1; k <= list.length; k++) { const s = list[(i + k + list.length) % list.length]; if (s.status === "submitted" && typeof grades[s.userid]?.q[q] !== "number") return s; }
  return null;
}
export const leftForQuestion = (list: Sub[], grades: Record<number, Grade>, q: string) => list.filter((s) => s.status === "submitted" && typeof grades[s.userid]?.q[q] !== "number").length;
/** Questions still without points, once at least one has them. */
export const missingQuestions = (g: Grade | undefined, r: Rubric) => (r.questions.some((q) => typeof g?.q[q.id] === "number") ? r.questions.filter((q) => typeof g?.q[q.id] !== "number") : []);

export function stats(values: number[]) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const median = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { n: v.length, mean: Math.round(mean * 10) / 10, median, min: v[0], max: v[v.length - 1] };
}

/** CSV (UTF-8 with BOM for Excel; cells that start like formulas are escaped by toCsv). */
export function gradesCsv(subs: Sub[], grades: Record<number, Grade>, r: Rubric, head: { name: string; group: string; status: string; total: string; comment: string }, labels: Record<PinCat, string>): string {
  const rows: unknown[][] = [[head.name, head.group, head.status, ...r.questions.map((q) => `${q.label} (${q.max})`), head.total, head.comment]];
  for (const s of subs) {
    const g = grades[s.userid];
    rows.push([s.name, s.groupName ?? "", s.status, ...r.questions.map((q) => g?.q[q.id] ?? ""), shownTotal(s, g, r) ?? "", g ? feedbackText(g, r, labels) : ""]);
  }
  const csv = toCsv(rows);
  return csv.startsWith(BOM) ? csv : BOM + csv;
}

/* ---------- staff tasks ---------- */

export type TaskStatus = "todo" | "doing" | "done";
export interface StaffTask { id: string; title: string; assignee?: string; due?: number; status: TaskStatus; createdAt: number }
export const nextStatus = (s: TaskStatus): TaskStatus => (s === "todo" ? "doing" : s === "doing" ? "done" : "todo");

