/**
 * Bulk grade import from a spreadsheet. Pure functions: guess which columns hold the student and the grade,
 * match rows to the assignment's submissions, validate every value, and report what would change.
 * Nothing is written until the caller applies the whole preview at once.
 */
import type { Grade, Sub } from "./grading";

export interface Mapping { student: number; grade: number; comment: number | null }
export type RowIssue = "noStudent" | "badGrade" | "outOfRange" | "duplicate";
export interface PreviewRow { line: number; raw: string; userid?: number; name?: string; grade?: number; comment?: string; issue?: RowIssue; changes?: boolean }
export interface Preview { rows: PreviewRow[]; ok: PreviewRow[]; problems: PreviewRow[] }

/** Lower-case, no quotes/punctuation, single spaces, Hebrew niqqud removed. */
export const normName = (s: string) => s.normalize("NFKD").replace(/[\u0591-\u05C7]/g, "").replace(/["'`׳״.,()\-_]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

const STUDENT_HEAD = /^(full ?name|name|student|participant|identifier|user ?id|id|שם|שם מלא|סטודנט|סטודנטית|תלמיד|מזהה|ת\.?ז\.?)$/i;
const GRADE_HEAD = /^(grade|score|mark|points|total|final|ציון|ציון סופי|נקודות|סה"?כ)$/i;
const COMMENT_HEAD = /^(feedback|feedback comments|comment|comments|הערה|הערות|משוב)$/i;

/** Guesses the mapping from the header row; falls back to first column = student, last numeric = grade. */
export function guessMapping(head: string[], sample: string[][]): Mapping {
  const find = (re: RegExp) => head.findIndex((h) => re.test(h.trim().replace(/\s+/g, " ")));
  let student = find(STUDENT_HEAD), grade = find(GRADE_HEAD);
  const comment = find(COMMENT_HEAD);
  if (student < 0) student = 0;
  if (grade < 0) {
    for (let c = head.length - 1; c >= 0; c--) {
      if (c !== student && sample.some((r) => r[c] !== undefined && r[c] !== "" && Number.isFinite(Number(r[c].replace(",", "."))))) { grade = c; break; }
    }
  }
  return { student, grade: Math.max(0, grade), comment: comment >= 0 ? comment : null };
}

/** Builds the preview: every data row is either ok or has exactly one issue. */
export function buildPreview(rows: string[][], map: Mapping, subs: Sub[], max: number, current: Record<number, Grade>, totalOf: (g: Grade | undefined) => number | null): Preview {
  const byName = new Map<string, Sub[]>();
  for (const s of subs) byName.set(normName(s.name), [...(byName.get(normName(s.name)) ?? []), s]);
  const byId = new Map(subs.map((s) => [String(s.userid), s]));
  const seen = new Set<number>();
  const out: PreviewRow[] = rows.slice(1).map((r, i) => {
    const raw = (r[map.student] ?? "").trim();
    const row: PreviewRow = { line: i + 2, raw };
    const idMatch = /^(?:participant\s*|משתתף\s*)?(\d+)$/i.exec(raw);
    const hit = (idMatch && byId.get(idMatch[1])) || (byName.get(normName(raw))?.length === 1 ? byName.get(normName(raw))![0] : undefined);
    if (!hit) return { ...row, issue: "noStudent" };
    row.userid = hit.userid; row.name = hit.name;
    if (seen.has(hit.userid)) return { ...row, issue: "duplicate" };
    const gs = (r[map.grade] ?? "").trim().replace(",", ".");
    const g = Number(gs);
    if (gs === "" || !Number.isFinite(g)) return { ...row, issue: "badGrade" };
    if (g < 0 || g > max) return { ...row, grade: g, issue: "outOfRange" };
    seen.add(hit.userid);
    row.grade = Math.round(g * 100) / 100;
    if (map.comment !== null) row.comment = (r[map.comment] ?? "").trim().slice(0, 4000) || undefined;
    row.changes = totalOf(current[hit.userid]) !== row.grade || (row.comment !== undefined && row.comment !== current[hit.userid]?.comment);
    return row;
  });
  return { rows: out, ok: out.filter((r) => !r.issue), problems: out.filter((r) => r.issue) };
}

/** Applies the ok rows to a copy of the grades. An imported total replaces question scores and deductions. */
export function applyPreview(grades: Record<number, Grade>, p: Preview, by: string | undefined, now = Date.now()): Record<number, Grade> {
  const out = { ...grades };
  for (const r of p.ok) {
    const prev = out[r.userid!];
    out[r.userid!] = { q: {}, deductions: [], pins: prev?.pins ?? [], comment: r.comment ?? prev?.comment ?? "", staffNote: prev?.staffNote, imported: r.grade, by, at: now };
  }
  return out;
}
