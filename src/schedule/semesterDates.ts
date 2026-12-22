/**
 * When classes are taught. A weekly class always has a first and a last day; this file decides them, best source first:
 *   1. what the student typed   2. the course's own dates in the catalog   3. the catalog's semester dates
 *   4. never into the exam period (Moed A)   5. the usual Israeli semester (never more than 16 weeks).
 * A catalog's "semester" may include its exam period (the Technion's does), so 4 also trims 3.
 */
import type { PlanCourse } from "./model";

export type BoundSource = "user" | "catalog" | "exams" | "default";
export interface Bounds { startIso: string; endIso: string; by: BoundSource }
/** `year` is the autumn the academic year starts in; part 1 = fall, 2 = spring, 3 = summer. */
export interface Term { year: number; part: 1 | 2 | 3 }

const WEEK = 7;
/** Longest semester ever assumed. */
export const MAX_WEEKS = 16;
/** A published semester longer than this includes the exam period. */
const TEACHING_WEEKS = 18;
const p2 = (n: number) => String(n).padStart(2, "0");
export const isoOf = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const dateOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
export const addIso = (iso: string, days: number) => { const d = dateOf(iso); d.setDate(d.getDate() + days); return isoOf(d); };
export const daysBetween = (a: string, b: string) => Math.round((dateOf(b).getTime() - dateOf(a).getTime()) / 86_400_000);
export const isIso = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && isoOf(dateOf(s)) === s;
const sundayFrom = (iso: string) => addIso(iso, (7 - dateOf(iso).getDay()) % 7);

/** 22 Tishri (Simchat Torah), which decides when the fall semester can start. */
function simchatTorah(year: number): string {
  try {
    const f = new Intl.DateTimeFormat("en-u-ca-hebrew", { day: "numeric", month: "long" });
    for (let d = new Date(year, 8, 20), i = 0; i < 50; i++, d.setDate(d.getDate() + 1)) { const s = f.format(d); if (/tishr/i.test(s) && /\b22\b/.test(s)) return isoOf(d); }
  } catch { /* no Hebrew calendar in this browser */ }
  return `${year}-10-14`;
}
/** The usual dates: fall 14 weeks from the Sunday after the holidays; spring 15 weeks, with the Passover break inside; summer 8. */
export function termDates({ year, part }: Term): { startIso: string; endIso: string } {
  if (part === 1) { const after = addIso(simchatTorah(year), 8), start = sundayFrom(after > `${year}-10-18` ? after : `${year}-10-18`); return { startIso: start, endIso: addIso(start, 14 * WEEK - 2) }; }
  const start = sundayFrom(part === 2 ? `${year + 1}-03-08` : `${year + 1}-07-18`);
  return { startIso: start, endIso: addIso(start, (part === 2 ? 15 : 8) * WEEK - 2) };
}
/** The semester of a day; between semesters, the next one. */
export function termAt(day = new Date()): Term {
  const iso = isoOf(day);
  for (let year = day.getFullYear() - 1; ; year++) for (const part of [1, 2, 3] as const) if (termDates({ year, part }).endIso >= iso) return { year, part };
}

/** Which semester a catalog's id means: Technion "2026_200", Tel Aviv "2027a", Ben-Gurion "2027-1", others "2027.1" (Haifa counts from the autumn). */
export function termOf(source: string, sem: string): Term | null {
  let m = /^(\d{4})_20([012])$/.exec(sem);
  if (m) return { year: +m[1], part: (+m[2] + 1) as Term["part"] };
  m = /^(\d{4})([ab])$/.exec(sem);
  if (m) return { year: +m[1] - 1, part: m[2] === "a" ? 1 : 2 };
  m = /^(\d{4})[.-]([123])$/.exec(sem);
  return m ? { year: +m[1] - (source === "haifa" ? 0 : 1), part: +m[2] as Term["part"] } : null;
}
/** "2026A", as in semLabel. */
export const termKey = (t: Term) => `${t.year}${"ABS"[t.part - 1]}`;

const examIso = (s?: string) => { const m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/.exec(s ?? ""), iso = m ? `${m[3]}-${p2(+m[2])}-${p2(+m[1])}` : (s ?? "").slice(0, 10); return isIso(iso) ? iso : null; };
/** First day of the Moed A period. From a whole catalog the few earliest dates are skipped: some courses have an exam in mid-semester. */
export function examStart(exams: (string | undefined)[], startIso: string, minWeeks = 8): string | null {
  const lo = addIso(startIso, minWeeks * WEEK), hi = addIso(startIso, 32 * WEEK);
  const days = exams.map(examIso).filter((d): d is string => !!d && d >= lo && d <= hi).sort();
  return days[days.length >= 50 ? Math.floor(days.length * 0.02) : 0] ?? null;
}

export interface BoundsInput {
  term: Term;
  /** Dates the student set. */
  user?: { start: string; end: string };
  /** Dates of the semester in the catalog. */
  catalog?: { start?: string; end?: string };
  /** Moed A dates: of the whole catalog when there is one, otherwise of the chosen courses. */
  exams?: (string | undefined)[];
}
export function resolveBounds({ term, user, catalog, exams = [] }: BoundsInput): Bounds {
  if (user && isIso(user.start) && isIso(user.end) && user.start <= user.end) return { startIso: user.start, endIso: user.end, by: "user" };
  const usual = termDates(term), weeks = Math.round((daysBetween(usual.startIso, usual.endIso) + 2) / WEEK);
  const start = isIso(catalog?.start) ? catalog.start : usual.startIso, moved = start !== usual.startIso;
  const published = isIso(catalog?.end) && catalog.end > start && daysBetween(start, catalog.end) <= TEACHING_WEEKS * WEEK ? catalog.end : null;
  const exam = examStart(exams, start, term.part === 3 ? 4 : 8), before = exam && addIso(exam, -1);
  // Dates that include the exams: teaching ends the day before them.
  const end = published ?? (isIso(catalog?.end) && before && daysBetween(start, before) <= MAX_WEEKS * WEEK ? before : moved ? addIso(start, weeks * WEEK - 2) : usual.endIso);
  if (before && before <= end) return { startIso: start, endIso: before, by: "exams" };
  return { startIso: start, endIso: end, by: published ? "catalog" : "default" };
}
/** A course's own dates win over the semester's, unless the student set the dates. */
export function courseBounds(c: Pick<PlanCourse, "startDate" | "endDate"> | undefined, b: { startIso: string; endIso: string; by?: BoundSource }): { startIso: string; endIso: string } {
  if (!c || b.by === "user") return b;
  const startIso = isIso(c.startDate) ? c.startDate : b.startIso, endIso = isIso(c.endDate) ? c.endDate : b.endIso;
  return startIso <= endIso ? { startIso, endIso } : b;
}
