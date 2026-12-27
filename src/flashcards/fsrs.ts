/**
 * When a flashcard comes back: FSRS-5, the open spaced-repetition model used by Anki (algorithm and default weights by the
 * open-spaced-repetition project, MIT). Each card has a stability (days until the chance to remember it falls to 90%) and a
 * difficulty (1 to 10). Written here from the published formulas. Pure.
 */
import { studyDay, type Card, type Grade } from "../study/srs";

/** One answer to a flashcard. */
export interface ReviewLog {
  id: string; cardId: string; deckId: string;
  /** 1 again · 2 hard · 3 good · 4 easy */
  rating: 1 | 2 | 3 | 4;
  at: number; elapsedDays: number; scheduledDays: number; state: "new" | "learning" | "review"; responseMs: number;
}
/** What the card remembers. `due` tells whether an older version of the app moved the card since. */
export interface Memory { s: number; d: number; at: number; due: number }

export const WEIGHTS = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
export const RETENTION = 0.9, LONGEST = 365;
const DAY = 86400_000, FACTOR = 19 / 81, clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const rate: Record<Grade, 1 | 2 | 3 | 4> = { again: 1, hard: 2, good: 3, easy: 4 };

/** The chance to remember after `days`. */
export const recall = (days: number, s: number) => Math.pow(1 + (FACTOR * days) / s, -0.5);
/** Days until the chance falls to `r`. */
export const daysTo = (s: number, r = RETENTION) => (s / FACTOR) * (Math.pow(r, -2) - 1);

const firstD = (w: number[], g: number) => clamp(w[4] - Math.exp(w[5] * (g - 1)) + 1, 1, 10);
/** Stability and difficulty after an answer, `days` whole days after the one before. */
export function next(m: { s: number; d: number } | null, g: 1 | 2 | 3 | 4, days: number, w: number[] = WEIGHTS): { s: number; d: number } {
  if (!m) return { s: Math.max(0.1, w[g - 1]), d: firstD(w, g) };
  const moved = m.d + (-w[6] * (g - 3) * (10 - m.d)) / 9, d = clamp(w[7] * firstD(w, 4) + (1 - w[7]) * moved, 1, 10);
  let s: number;
  if (days < 1) s = m.s * Math.exp(w[17] * (g - 3 + w[18])); // again on the same day
  else {
    const r = recall(days, m.s);
    s = g === 1 ? Math.min(m.s / Math.exp(w[17] * w[18]), w[11] * Math.pow(m.d, -w[12]) * (Math.pow(m.s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r)))
      : m.s * (1 + Math.exp(w[8]) * (11 - m.d) * Math.pow(m.s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * (g === 2 ? w[15] : g === 4 ? w[16] : 1));
  }
  return { s: clamp(s, 0.01, 36500), d };
}

/** The card's memory. One scheduled the old way (SM-2) keeps its place: its interval becomes the stability, its ease the difficulty. */
export function memoryOf(c: Card, w: number[] = WEIGHTS): Memory | null {
  if (c.fsrs && c.fsrs.due === c.due) return c.fsrs;
  if (!c.interval) return null;
  const s = Math.max(0.1, c.interval);
  const d = clamp(11 - (c.ease - 1) / (Math.exp(w[8]) * Math.pow(s, -w[9]) * (Math.exp(w[10] * 0.1) - 1)), 1, 10);
  return { s, d, at: studyDay(c.due, -c.interval), due: c.due };
}
const daysSince = (m: Memory | null, now: number) => (m ? Math.max(0, Math.round((studyDay(now) - studyDay(m.at)) / DAY)) : 0);
export const chance = (c: Card, now = Date.now(), w?: number[]) => { const m = memoryOf(c, w); return m ? recall(Math.max(0, (now - m.at) / DAY), m.s) : null; };

export interface Settings { retention: number; w: number[] }
const DEFAULTS: Settings = { retention: RETENTION, w: WEIGHTS };

/** Days until the card returns, for each answer. They always grow from "hard" to "easy". */
export function intervals(c: Card, now = Date.now(), o: Settings = DEFAULTS): Record<Grade, number> {
  const m = memoryOf(c, o.w), days = daysSince(m, now), of = (g: 1 | 2 | 3 | 4) => clamp(Math.round(daysTo(next(m, g, days, o.w).s, o.retention)), 1, LONGEST);
  const good = of(3), hard = Math.min(of(2), good);
  return { again: 1, hard, good: Math.min(LONGEST, m ? Math.max(good, hard + 1) : good), easy: Math.min(LONGEST, Math.max(of(4), good + (m ? 2 : 1))) };
}
/** The card after an answer. The old fields stay true, so a device with an older version keeps working. */
export function review(c: Card, g: Grade, now = Date.now(), o: Settings = DEFAULTS): Card {
  const m = memoryOf(c, o.w), days = daysSince(m, now), interval = intervals(c, now, o)[g], due = studyDay(now, interval);
  return { ...c, interval, reps: g === "again" ? 0 : c.reps + 1, due, updatedAt: now, fsrs: { ...next(m, rate[g], days, o.w), at: now, due },
    ease: clamp(c.ease + { again: -0.2, hard: -0.15, good: 0, easy: 0.15 }[g], 1.3, 3) };
}
export function logOf(c: Card, g: Grade, responseMs: number, now = Date.now()): ReviewLog {
  const m = memoryOf(c);
  return { id: crypto.randomUUID(), cardId: c.id, deckId: c.courseId, rating: rate[g], at: now, elapsedDays: daysSince(m, now), scheduledDays: c.interval, state: !m ? "new" : c.reps ? "review" : "learning", responseMs: Math.min(600_000, Math.max(0, Math.round(responseMs))) };
}
