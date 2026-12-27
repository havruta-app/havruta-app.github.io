/**
 * Timetable → Havruta calendar. Weekly classes become weekly class rows (shown in the calendar week
 * and in today's agenda) limited to the semester dates; exams become all-day calendar items. Every row
 * is marked `source: "timetable"` with an id fixed by course, group and slot, so importing again
 * updates in place: rows of the last import that are gone (a dropped course, another tutorial group)
 * are marked deleted. Nothing the user typed or Moodle sent is touched.
 */
import type { ClassSlot, PlannerItem } from "../db/db";
import { examItems, hhmm, lessonsOf, type PlanCourse } from "./model";
import { courseBounds, type BoundSource } from "./semesterDates";

export interface ImportOptions {
  startIso: string; // first day of teaching, yyyy-mm-dd
  endIso: string;   // last day, yyyy-mm-dd
  by?: BoundSource; // where the dates came from; "user" also overrides a course's own dates
  classes: boolean;
  exams: boolean;
  examLabel: (which: "A" | "B") => string;
  courseIdOf?: (code: string) => string | undefined;
  now?: number;
}
export interface ImportSet { classes: ClassSlot[]; exams: PlannerItem[] }

const safe = (s: string) => s.replace(/[^\w.-]/g, "");
const kindOf = (type: string): ClassSlot["kind"] =>
  /תרגול|tutorial|recitation|תר'/i.test(type) ? "tutorial" : /מעבדה|lab/i.test(type) ? "lab" : /הרצאה|lecture|שיעור/i.test(type) ? "lecture" : "other";

/** What a timetable puts in the calendar. */
export function timetableItems(courses: PlanCourse[], picks: Record<string, string>, o: ImportOptions): ImportSet {
  const now = o.now ?? Date.now();
  const dates = new Map(courses.map((c) => [c.code, courseBounds(c, o)]));
  const classes: ClassSlot[] = o.classes ? lessonsOf(courses, picks).map((l) => ({
    id: `tt:${safe(l.code)}:${safe(l.group ?? "")}:${safe(l.type)}:${l.day}:${l.start}`,
    title: `${l.name} · ${l.type}`, courseId: o.courseIdOf?.(l.code), day: l.day, start: hhmm(l.start), end: hhmm(l.end),
    kind: kindOf(l.type), location: l.where || undefined, who: l.who || undefined,
    from: dates.get(l.code)!.startIso, until: dates.get(l.code)!.endIso, bound: o.by ?? "default", source: "timetable", updatedAt: now,
  })) : [];
  const exams: PlannerItem[] = o.exams ? examItems(courses, o.examLabel).map((x) => ({
    id: `tt-${x.id}`, title: x.title, courseId: o.courseIdOf?.(x.code), kind: "exam", source: "timetable",
    due: x.due, allDay: true, status: "todo", checklist: [], updatedAt: now,
  })) : [];
  return { classes, exams };
}

function sync<T extends { id: string; source?: string; deleted?: boolean; updatedAt: number }>(existing: T[], next: T[], now: number, keepDone?: (prev: T, n: T) => T) {
  const mine = existing.filter((p) => p.source === "timetable");
  const ids = new Set(next.map((n) => n.id));
  const prev = new Map(mine.map((p) => [p.id, p]));
  const put = next.map((n) => { const p = prev.get(n.id); return p && !p.deleted && keepDone ? keepDone(p, n) : n; });
  const retire = mine.filter((p) => !p.deleted && !ids.has(p.id)).map((p) => ({ ...p, deleted: true, updatedAt: now }));
  return [...retire, ...put];
}

/** Rows to write so the calendar matches `next` (new, changed, and last import's rows retired). */
export function planSync(existing: { classes: ClassSlot[]; exams: PlannerItem[] }, next: ImportSet, now = Date.now()): ImportSet {
  return {
    classes: sync(existing.classes, next.classes, now, (p, n) => (p.off || p.changes ? { ...n, off: p.off, changes: p.changes } : n)), // what happened on single days stays
    // An exam already marked done stays done.
    exams: sync(existing.exams, next.exams, now, (p, n) => (p.status === "done" ? { ...n, status: "done" } : n)),
  };
}

/** Everything the last import made, marked deleted (kept as markers so a cloud backup doesn't bring it back). */
export function planRemove(existing: { classes: ClassSlot[]; exams: PlannerItem[] }, now = Date.now()): ImportSet {
  const gone = <T extends { source?: string; deleted?: boolean }>(xs: T[]) => xs.filter((p) => p.source === "timetable" && !p.deleted).map((p) => ({ ...p, deleted: true, updatedAt: now }));
  return { classes: gone(existing.classes), exams: gone(existing.exams) };
}

export function summarize(set: ImportSet, o: Pick<ImportOptions, "startIso" | "endIso">): { classes: number; exams: number; weeks: number } {
  const [a, b] = [o.startIso, o.endIso].map((s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).getTime(); });
  return { classes: set.classes.length, exams: set.exams.length, weeks: Math.max(1, Math.round((b - a) / (7 * 86400000))) };
}
