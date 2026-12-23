/** What past semesters say about a lecturer in one course: from the grade statistics and the names of who taught when. */
import { codeForms } from "../mail/match";
import { once, rowsFor, swr } from "./data";
import type { PlanCourse } from "../schedule/model";
import type { CampusId, HistogramRow, Histograms } from "./types";

export interface Staff { v: 1; id: CampusId; updatedAt: string; names: string[]; courses: Record<string, Record<string, number[]>>; groups: Record<string, [name: number, semester: string, students: number, mean: number][]> }
export function readStaff(x: unknown, id: CampusId): Staff | null {
  const s = x as Staff | null;
  return s?.v === 1 && s.id === id && Array.isArray(s.names) && !!s.courses && !!s.groups ? s : null;
}
export const loadStaff = (id: CampusId): Promise<Staff | null> => once(`s:${id}`, async () => readStaff(await swr(`campus-packs/${id}/staff.json`), id));

const TITLES = new Set(["פרופ", "פרופסור", "דר", "ד", "ר", "מר", "גב", "גברת", "הרב", "אינג", "עוד", "prof", "professor", "dr", "mr", "mrs", "ms"]);
/** The words of a name without titles and marks: 'פרופ\' טלגם-כהן ענבל' → טלגם, כהן, ענבל. */
export const nameWords = (s: string) => s.toLowerCase().replace(/[\u0591-\u05C7"'״׳`´’]/g, "").split(/[^\p{L}]+/u).filter((w) => w.length > 1 && !TITLES.has(w));
/** Universities write names in either order, so two shared words are the same person here (or a one-word name that is equal). */
export function sameName(a: string, b: string): boolean {
  const x = new Set(nameWords(a)), y = new Set(nameWords(b)), both = [...x].filter((w) => y.has(w)).length;
  return both >= 2 || (both === 1 && x.size === 1 && y.size === 1);
}

/** Everyone who gives a lecture in a timetable course (or teaches at all, when no part is called a lecture). */
export function lecturersOf(c: PlanCourse): string[] {
  const all = c.groups.flatMap((g) => g.lessons), lec = all.filter((l) => /הרצאה|lecture|שיעור/i.test(l.type));
  return [...new Set((lec.length ? lec : all).flatMap((l) => (l.who ?? "").split(/\s*[,;]\s*/)).map((x) => x.trim()).filter((x) => nameWords(x).length))].slice(0, 8);
}

const finals = (rows: HistogramRow[]) => rows.filter((r) => r[1] === "final" && r[4] !== null);
const weigh = (xs: { n: number; mean: number }[]) => { const n = xs.reduce((a, x) => a + x.n, 0); return n ? xs.reduce((a, x) => a + x.n * x.mean, 0) / n : null; };
/** The newest semester with an average, for a one-line summary. */
export function headline(h: Histograms | null, code: string) {
  const r = h ? rowsFor(h, code).find((x) => x[1] === "final" && x[4] !== null) ?? rowsFor(h, code).find((x) => x[4] !== null) : undefined;
  return r ? { semester: r[0], mean: r[4]!, passed: r[3] === null ? null : Math.round((r[3] / r[2]) * 100) } : null;
}
export interface LecturerStats { semesters: string[]; mean: number; /** "own": of this lecturer's own groups. "course": of the whole course in the semesters they taught. */ kind: "own" | "course"; course: number }
export function lecturerStats(h: Histograms, s: Staff, code: string, name: string): LecturerStats | null {
  const raw = code; code = codeForms(raw).find((c) => Object.hasOwn(s.courses, c) || Object.hasOwn(s.groups, c)) ?? raw; // old six-digit numbers
  const rows = finals(rowsFor(h, code)), course = weigh(rows.map((r) => ({ n: r[2], mean: r[4]! })));
  if (course === null) return null;
  const is = s.names.map((n) => sameName(n, name));
  const own = (Object.hasOwn(s.groups, code) ? s.groups[code] : []).filter((g) => is[g[0]]);
  if (own.length) return { semesters: [...new Set(own.map((g) => g[1]))], mean: weigh(own.map((g) => ({ n: g[2], mean: g[3] })))!, kind: "own", course };
  const sems = Object.hasOwn(s.courses, code) ? Object.entries(s.courses[code]).filter(([, w]) => w.some((i) => is[i])).map(([x]) => x) : [];
  const taught = rows.filter((r) => sems.includes(r[0])), mean = weigh(taught.map((r) => ({ n: r[2], mean: r[4]! })));
  return mean === null ? null : { semesters: [...new Set(taught.map((r) => r[0]))], mean, kind: "course", course };
}
