import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { chance, daysTo, intervals, logOf, memoryOf, next, recall, review, WEIGHTS, type ReviewLog } from "../src/flashcards/fsrs";
import { fit } from "../src/flashcards/fit";
import { logAnswer, LOGS_MAX, savePrefs, settingsOf, getPrefs } from "../src/flashcards/store";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";
import { newCard, studyDay } from "../src/study/srs";
import { db } from "../src/db/db";

const DAY = 86400_000, T0 = new Date(2026, 0, 5, 18).getTime(), card = () => newCard({ courseId: "c", front: "f", back: "b" }, T0);
describe("FSRS-5", () => {
  it("gives the numbers of the reference implementation", () => {
    // From the published Python package (fsrs 4.1.2), same answers and days.
    for (const [seq, S, D] of [[[[1, 0], [3, 1], [3, 3], [3, 8], [3, 21]], 47.844491, 7.122347], [[[3, 0], [3, 3], [1, 10], [3, 0], [3, 1], [4, 6]], 36.020949, 6.217907], [[[4, 0], [2, 16], [2, 20], [1, 30], [1, 1]], 0.990208, 7.792177], [[[2, 0], [3, 0], [3, 1], [1, 40], [4, 2]], 12.0577, 7.177842]] as [[1 | 2 | 3 | 4, number][], number, number][]) {
      let m: { s: number; d: number } | null = null; for (const [g, d] of seq) m = next(m, g, d); expect(m!.s).toBeCloseTo(S, 4); expect(m!.d).toBeCloseTo(D, 4);
    }
    expect(recall(10, 10)).toBeCloseTo(0.9, 6); expect(daysTo(10, 0.9)).toBeCloseTo(10, 6); expect(daysTo(10, 0.8)).toBeGreaterThan(20);
  });
  it("answers are ordered, success spreads the card out, a lapse brings it back tomorrow", () => {
    let c = card(), now = T0; const seen: number[] = [];
    for (let i = 0; i < 6; i++) { const x = intervals(c, now); expect(x.again).toBeLessThanOrEqual(x.hard); expect(x.hard).toBeLessThanOrEqual(x.good); expect(x.good).toBeLessThan(x.easy + 1); c = review(c, "good", now); seen.push(c.interval); now = c.due + 10 * 3600_000; }
    expect(seen).toEqual([...seen].sort((a, b) => a - b)); expect(seen[0]).toBe(3); expect(seen[5]).toBeLessThanOrEqual(365);
    const l = review(c, "again", now); expect([l.reps, l.interval, l.due]).toEqual([0, 1, studyDay(now, 1)]); expect(l.fsrs!.s).toBeLessThan(c.fsrs!.s); expect(l.fsrs!.d).toBeGreaterThan(c.fsrs!.d);
  });
  it("an old card keeps its schedule: same due date, interval as stability, a hard one stays hard", () => {
    const old = { ...card(), interval: 15, reps: 3, ease: 2.5, due: studyDay(T0, 15) }, hard = { ...old, ease: 1.4 }, m = memoryOf(old)!;
    expect(m.s).toBe(15); expect(m.d).toBeGreaterThan(1); expect(memoryOf(hard)!.d).toBeGreaterThan(m.d); expect(chance(old, old.due)).toBeCloseTo(0.9, 1);
    expect(memoryOf(card())).toBeNull(); const n = review(old, "good", old.due); expect(n.interval).toBeGreaterThan(15); expect(old).not.toHaveProperty("fsrs");
  });
  it("a card answered since by an older version of the app is read from its new date", () => {
    const c = review(card(), "good", T0), moved = { ...c, interval: 9, due: studyDay(T0, 12) }; expect(memoryOf(c)).toEqual(c.fsrs); expect(memoryOf(moved)!.s).toBe(9);
  });
  it("a higher goal means sooner", () => { const c = review(card(), "good", T0); expect(intervals(c, c.due, { retention: 0.95, w: WEIGHTS }).good).toBeLessThan(intervals(c, c.due, { retention: 0.8, w: WEIGHTS }).good); });
});

/** A student whose memory follows the given weights, while the app schedules by the defaults. */
function student(w: number[], cards = 60): ReviewLog[] {
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, out: ReviewLog[] = [];
  for (let k = 0; k < cards; k++) {
    let real: { s: number; d: number } | null = null, app: { s: number; d: number } | null = null, at = T0 + k * 3600_000, days = 0;
    for (let i = 0; i < 8; i++) {
      const g = (real && rnd() > recall(days, real.s) ? 1 : 3) as 1 | 3;
      out.push({ id: `${k}-${i}`, cardId: `k${k}`, deckId: "c", rating: g, at, elapsedDays: days, scheduledDays: days, state: "review", responseMs: 1 });
      real = next(real, g, days, w); app = next(app, g, days); days = Math.max(1, Math.round(daysTo(app.s))); at += days * DAY;
    }
  }
  return out;
}
describe("fitting to the student", () => {
  const weak = WEIGHTS.map((x, i) => (i < 4 ? x * 0.25 : i === 8 ? x - 0.8 : x));
  it("learns someone who forgets faster, and says when it has too little", () => {
    const r = fit(student(weak))!; expect(r.better).toBe(true); expect(r.after).toBeLessThan(r.before); expect(r.w[2]).toBeLessThan(WEIGHTS[2]); expect(fit(student(weak, 5))).toBeNull();
  });
  it("keeps the defaults when they already fit", () => { const r = fit(student(WEIGHTS))!; if (!r.better) expect(r.w).toBe(WEIGHTS); else expect(r.after).toBeLessThan(r.before); });
});
describe("the answers log", () => {
  beforeEach(async () => { for (const t of db.tables) await t.clear(); });
  it("says what the card was, is capped, and travels in the backup", async () => {
    const c = review(card(), "good", T0); expect(logOf(card(), "again", 1200, T0)).toMatchObject({ rating: 1, state: "new", elapsedDays: 0, responseMs: 1200 }); expect(logOf(c, "easy", 5, T0 + 3 * DAY)).toMatchObject({ rating: 4, state: "review", elapsedDays: 3, scheduledDays: 3 });
    await db.reviewLogs.bulkPut(Array.from({ length: LOGS_MAX }, (_, i) => ({ ...logOf(c, "good", 1, i), id: `x${i}` }))); const l = await logAnswer(c, "good", 9);
    expect(await db.reviewLogs.count()).toBe(LOGS_MAX); expect(await db.reviewLogs.get("x0")).toBeUndefined(); expect(await db.reviewLogs.get(l.id)).toBeTruthy();
    await db.reviewLogs.clear(); await db.reviewLogs.put(l); const s = JSON.parse(JSON.stringify(await exportSnapshot())); await db.reviewLogs.clear(); await importSnapshot(s); expect(await db.reviewLogs.get(l.id)).toMatchObject({ cardId: c.id });
  });
  it("bad stored weights are ignored", async () => { await savePrefs({ w: [1, 2], retention: 5 }); expect(settingsOf(await getPrefs())).toEqual({ retention: 0.97, w: WEIGHTS }); });
});
