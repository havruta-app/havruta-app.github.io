/**
 * Fits the model to the student's own answers, on the device. Only the numbers that a few hundred answers can teach are moved,
 * they are pulled towards the defaults, and the result is used only when it predicts the latest answers better than the defaults do.
 */
import { next, recall, WEIGHTS, type ReviewLog } from "./fsrs";

export const ENOUGH = 100;
type Seq = { g: 1 | 2 | 3 | 4; days: number; at: number }[];
/** The answers of each card in order. Cards whose first answer was never logged (they are older than the log) start from what is known. */
function sequences(logs: ReviewLog[]): Seq[] {
  const by = new Map<string, ReviewLog[]>();
  for (const l of logs) by.set(l.cardId, [...(by.get(l.cardId) ?? []), l]);
  return [...by.values()].map((x) => x.sort((a, b) => a.at - b.at).map((l) => ({ g: l.rating, days: l.elapsedDays, at: l.at })));
}
/** How wrong the predictions are (log loss), over answers in a stretch of time. Same-day repeats teach nothing about forgetting. */
export function loss(seqs: Seq[], w: number[], from = 0, to = Infinity): { sum: number; n: number } {
  let sum = 0, n = 0;
  for (const seq of seqs) {
    let m: { s: number; d: number } | null = null;
    for (const a of seq) {
      if (m && a.days >= 1 && a.at >= from && a.at < to) { const p = Math.min(0.999, Math.max(0.001, recall(a.days, m.s))); sum -= Math.log(a.g > 1 ? p : 1 - p); n++; }
      m = next(m, a.g, a.days, w);
    }
  }
  return { sum, n };
}
/** What moves: the four first stabilities, and how fast stability grows and falls. Each as a factor on its default. */
const FREE = [0, 1, 2, 3, 8, 11, 14, 15, 16];
const build = (x: number[]) => WEIGHTS.map((v, i) => { const k = FREE.indexOf(i); return k < 0 ? v : i === 8 ? v + x[k] : v * Math.exp(x[k]); });

export interface Fit { w: number[]; before: number; after: number; n: number; better: boolean }
export function fit(logs: ReviewLog[]): Fit | null {
  const seqs = sequences(logs), graded = logs.filter((l) => l.elapsedDays >= 1).map((l) => l.at).sort((a, b) => a - b);
  if (logs.length < ENOUGH || graded.length < 40) return null;
  const cut = graded[Math.floor(graded.length * 0.8)];
  const cost = (x: number[], to: number) => { const l = loss(seqs, build(x), 0, to); return l.sum + 4 * x.reduce((a, v) => a + v * v, 0); };
  const solve = (to: number) => {
    // One number at a time, with a step that shrinks: needs no gradients and cannot run away.
    let x = FREE.map(() => 0), best = cost(x, to);
    for (let step = 0.4; step > 0.02; step /= 2) for (let again = 0; again < 6; again++) {
      let moved = false;
      for (let i = 0; i < x.length; i++) for (const d of [step, -step]) {
        const y = [...x]; y[i] = Math.min(1.6, Math.max(-1.6, y[i] + d)); const c = cost(y, to);
        if (c < best - 1e-6) { best = c; x = y; moved = true; break; }
      }
      if (!moved) break;
    }
    return x;
  };
  // Judged on the last fifth, which it has not seen; then fitted once more on everything.
  const old = loss(seqs, WEIGHTS, cut), tried = loss(seqs, build(solve(cut)), cut), before = old.sum / old.n, after = tried.sum / tried.n, better = after < before * 0.99;
  return { w: better ? build(solve(Infinity)) : WEIGHTS, before, after, n: logs.length, better };
}
