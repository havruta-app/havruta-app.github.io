/** Arranging courses into sections (semester, institution, degree) and finding one by name. Pure. */
import { currentSemester } from "../util/semester";
export type ToolsGroup = "semester" | "institution" | "degree" | "none";

/** Sections in reading order: newest semester first, degrees as the student ordered them, personal or unknown last. Order inside a section is kept. */
export function arrange<T>(rows: T[], by: ToolsGroup, keys: (r: T) => Record<Exclude<ToolsGroup, "none">, string>, degreeOrder: string[] = []): { key: string; items: T[] }[] {
  if (by === "none") return rows.length ? [{ key: "", items: rows }] : [];
  const m = new Map<string, T[]>();
  for (const r of rows) { const k = keys(r)[by]; m.set(k, [...(m.get(k) ?? []), r]); }
  const at = (k: string) => (by === "degree" ? degreeOrder.indexOf(k) : 0);
  return [...m].map(([key, items]) => ({ key, items })).sort((a, b) => Number(!a.key) - Number(!b.key) || at(a.key) - at(b.key) || (by === "semester" ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key)));
}
const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0591-\u05C7\u0300-\u036f"'׳״]/g, "");
/** Every word typed appears in one of the texts. */
export const matchesCourse = (q: string, ...texts: (string | undefined)[]) => { const all = fold(texts.filter(Boolean).join(" ")); return fold(q).split(/\s+/).every((w) => all.includes(w)); };

/** "2026A", or "" when it isn't known. */
export const semKey = (c: { semester?: string }) => { const s = (c.semester ?? "").toUpperCase(); return /^\d{4}[ABS]$/.test(s) ? s : ""; };
/** This semester's courses, later ones, and courses with no known semester. Between semesters: the newest one that has courses. */
export function currentCourses<T extends { semester?: string }>(courses: T[], now = new Date()): T[] {
  const of = semKey;
  const from = currentSemester(courses, now) ?? courses.map(of).filter(Boolean).sort().at(-1) ?? "";
  return courses.filter((c) => !of(c) || rank(of(c)) >= rank(from));
}
const rank = (s: string) => (s ? Number(s.slice(0, 4)) * 3 + "ABS".indexOf(s[4]) : 0);
