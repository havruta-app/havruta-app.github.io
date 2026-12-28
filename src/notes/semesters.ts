/** The shelf by semester, and when to say that the notebooks are kept only here. Pure; tests/shelf.test.ts. */
import { semKey } from "../courses/arrange";
import { currentSemester } from "../util/semester";

interface OnShelf { extra: boolean; course?: { semester?: string }; semester?: string; pinned: boolean; at: number; notes: unknown[]; files: unknown[] }
/** A course's semester, or the one the student gave to a notebook of their own. "" when there is none. */
export const semOf = (b: Pick<OnShelf, "course" | "semester">) => semKey({ semester: b.course ? b.course.semester : b.semester });
/** Only the courses decide whether there is something to arrange: newest first, or nothing when there is just one. */
export function semestersOf(books: Pick<OnShelf, "course" | "semester">[]): string[] {
  const of = new Set(books.filter((b) => b.course).map(semOf).filter(Boolean)); if (of.size < 2) return [];
  return [...new Set(books.map(semOf).filter(Boolean))].sort().reverse();
}
export const currentOf = (sems: string[], now = new Date()) => currentSemester(sems.map((semester) => ({ semester })), now);
/** Semesters a notebook can be given to: those of the courses, and the ones around now. */
export function semesterChoices(sems: string[], now = new Date()): string[] {
  const y = now.getFullYear() - (now.getMonth() >= 8 ? 0 : 1), near = [y - 1, y, y + 1].flatMap((n) => ["A", "B", "S"].map((p) => `${n}${p}`));
  return [...new Set([...near, ...sems])].sort().reverse();
}

export const RECENT = 14 * 86_400_000;
/** all, courses, personal, pinned, recent, or `sem:2026A`. */
export function fits(b: OnShelf, filter: string, now: number): boolean {
  if (filter.startsWith("sem:")) return semOf(b) === filter.slice(4);
  return filter === "courses" ? !!b.course : filter === "personal" ? !b.course : filter === "pinned" ? b.pinned : filter === "recent" ? b.at > now - RECENT && b.notes.length + b.files.length > 0 : true;
}
/** Newest semester first, then courses whose semester isn't known, and the personal notebooks last. The order inside stays. */
export function bySemester<T extends OnShelf>(list: T[]): { key: string; items: T[] }[] {
  const m = new Map<string, T[]>(); for (const b of list) { const k = semOf(b) || (b.course ? "unknown" : "personal"); m.set(k, [...(m.get(k) ?? []), b]); }
  const at = (k: string) => (k === "personal" ? 2 : k === "unknown" ? 1 : 0);
  return [...m].map(([key, items]) => ({ key, items })).sort((a, b) => at(a.key) - at(b.key) || b.key.localeCompare(a.key));
}

export type Nudge = "cloud" | "folder" | "start";
/** What to offer when the notebooks are kept only in Havruta. null: they already go somewhere, there is nothing to lose, or the student said it is fine. */
export function nudgeFor(x: { /** A folder the notebooks are written to. */ disk: boolean; cloud: { can: boolean } | null; cloudOn: boolean; /** Folders that are only read. */ links: number; canFolder: boolean; wrote: boolean; fine: string[] }): Nudge | null {
  if (x.disk || x.cloudOn) return null;
  const kind: Nudge | null = x.cloud?.can ? "cloud" : (x.cloud || x.links) && x.canFolder ? "folder" : x.wrote ? "start" : null;
  return kind && !x.fine.includes(kind) ? kind : null;
}
