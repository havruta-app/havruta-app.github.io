/**
 * What the planner learns from the student's own focus sessions: how long a piece of work really takes in each course,
 * and at which hours they study. Pure; the sessions never leave the device.
 */
const DAY = 86400_000;
export type Work = "homework" | "quiz" | "exam";
/** Before anything is known, in hours. */
export const COLD: Record<Work, number> = { homework: 3, quiz: 2, exam: 10 };
export const workOf = (kind: string): Work | null => (kind === "assign" || kind === "external" || kind === "homework" ? "homework" : kind === "quiz" ? "quiz" : kind === "exam" ? "exam" : null);

export interface Session { start: number; minutes: number; courseId?: string; taskId?: string }
export interface Finished { id: string; courseId: string; work: Work; due: number /* ms */ }
/** Hours spent on each finished piece of work: sessions planned for it, and free sessions in its course in the week before it was due. */
export function spent(sessions: Session[], done: Finished[]): (Finished & { hours: number })[] {
  return [...done].sort((a, b) => a.due - b.due).flatMap((d) => {
    let min = 0;
    for (const s of sessions) {
      if (s.taskId ? s.taskId === d.id : s.courseId === d.courseId && s.start < d.due && s.start > d.due - 7 * DAY && !done.some((o) => o !== d && o.courseId === d.courseId && o.due > s.start && (o.due < d.due || (o.due === d.due && o.id < d.id)))) min += s.minutes;
    }
    return min >= 10 ? [{ ...d, hours: min / 60 }] : [];
  });
}
export interface Guess { hours: number; /** How many finished pieces of work of this course it comes from; 0 means the usual numbers. */ from: number }
const STEP = 0.35;
/** A running average that listens more to recent work. One strange week moves it by a limited amount only. */
function running(xs: number[], start: number): number {
  let v = start; xs.forEach((x, i) => { const c = Math.min(v * 2.5, Math.max(v / 2.5, x)); v += (i ? STEP : 0.6) * (c - v); }); return v;
}
export function guessHours(courseId: string, work: Work, history: (Finished & { hours: number })[]): Guess {
  const kind = history.filter((h) => h.work === work), here = kind.filter((h) => h.courseId === courseId), start = kind.length > 2 ? running(kind.map((h) => h.hours), COLD[work]) : COLD[work];
  if (here.length < 2) return { hours: half(start), from: 0 };
  return { hours: half(running(here.map((h) => h.hours), start)), from: here.length };
}
const half = (h: number) => Math.max(0.5, Math.round(h * 2) / 2);

/** Hours of the day (0–23) by how much is studied in them, 0 to 1. Null until there are ten sessions to learn from. */
export function hourTaste(sessions: Session[], now = Date.now()): number[] | null {
  const recent = sessions.filter((s) => s.start > now - 90 * DAY && s.minutes >= 10);
  if (recent.length < 10) return null;
  const by = new Array<number>(24).fill(0);
  for (const s of recent) for (let m = 0; m < s.minutes; m += 10) by[new Date(s.start + m * 60_000).getHours()] += 10;
  const smooth = by.map((x, i) => x + 0.5 * (by[(i + 23) % 24] + by[(i + 1) % 24])), top = Math.max(...smooth);
  return smooth.map((x) => x / top);
}

export interface Stakes {
  /** How much of the exam's topics are not reviewed yet, 0 to 1. */
  weak?: number;
  /** Share of the final grade, 0 to 1. */
  share?: number;
  /** May turn out not to count (the lowest ones are dropped). */
  droppable?: boolean;
  /** The course's past average, when known. */
  average?: number;
}
/** How much a piece of work matters when there is not enough time for everything: 1 is ordinary, up to 3. */
export function stakes(x: Stakes): number {
  const v = (1 + Math.min(1, Math.max(0, x.weak ?? 0))) * (0.8 + Math.min(1, x.share ?? 0.2)) * (x.droppable ? 0.6 : 1) * (x.average && x.average < 75 ? 1 + Math.min(0.25, (75 - x.average) / 60) : 1);
  return Math.round(Math.min(3, Math.max(0.4, v)) * 100) / 100;
}
/** Hours to prepare for an exam: a topic not touched counts double, one half-known in full, one reviewed a third. */
export function examHours(topics: { status?: "none" | "started" | "reviewed" | "mastered"; minutes?: number }[]): number {
  if (!topics.length) return COLD.exam;
  const k = { none: 1, started: 0.7, reviewed: 0.3, mastered: 0.1 };
  return half(Math.min(40, Math.max(3, topics.reduce((n, t) => n + (t.minutes || 45) * k[t.status ?? "none"], 0) / 60)));
}
