import { describe, expect, it } from "vitest";
import { COLD, examHours, guessHours, hourTaste, spent, stakes, type Finished, type Session } from "../src/planner/learn";
const DAY = 86400_000, NOW = new Date(2026, 4, 20, 12).getTime(), at = (day: number, h: number) => { const d = new Date(NOW); d.setDate(d.getDate() + day); d.setHours(h, 0, 0, 0); return d.getTime(); };
const hw = (id: string, courseId: string, day: number): Finished => ({ id, courseId, work: "homework", due: at(day, 23) });
const hist = (courseId: string, hours: number[]) => hours.map((h, i) => ({ ...hw(`${courseId}${i}`, courseId, i - 60), hours: h }));

describe("how long work takes", () => {
  it("starts from the usual numbers and says it knows nothing yet", () => { expect(guessHours("a", "homework", [])).toEqual({ hours: COLD.homework, from: 0 }); expect(guessHours("a", "exam", hist("a", [1, 1, 1])).from).toBe(0); });
  it("learns each course on its own", () => { const h = [...hist("a", [6, 6, 6, 6]), ...hist("b", [1, 1, 1, 1])]; expect(guessHours("a", "homework", h).hours).toBeGreaterThanOrEqual(5); expect(guessHours("b", "homework", h).hours).toBeLessThanOrEqual(1.5); expect(guessHours("a", "homework", h).from).toBe(4); });
  it("one forgotten timer does not ruin the estimate", () => expect(guessHours("a", "homework", hist("a", [3, 3, 3, 30])).hours).toBeLessThanOrEqual(5));
  it("counts planned sessions for their own task and free ones for the next deadline of the course", () => {
    const s: Session[] = [{ start: at(-9, 18), minutes: 60, courseId: "a", taskId: "two" }, { start: at(-9, 20), minutes: 90, courseId: "a" }, { start: at(-9, 20), minutes: 90, courseId: "b" }, { start: at(-30, 20), minutes: 90, courseId: "a" }];
    expect(spent(s, [hw("one", "a", -8), hw("two", "a", -5)]).map((x) => [x.id, x.hours])).toEqual([["one", 1.5], ["two", 1]]);
  });
});
describe("when they study", () => {
  it("needs ten sessions, ignores old ones, and finds the evening", () => {
    const s = Array.from({ length: 12 }, (_, i): Session => ({ start: at(-i - 1, 20), minutes: 50 }));
    expect(hourTaste(s.slice(0, 9), NOW)).toBeNull(); expect(hourTaste(s.map((x) => ({ ...x, start: x.start - 200 * DAY })), NOW)).toBeNull();
    const t = hourTaste(s, NOW)!; expect(t.indexOf(Math.max(...t))).toBe(20); expect(t[9]).toBe(0);
  });
});
describe("what matters", () => {
  it("weak topics up to double, weight in the grade, droppable less, hard course a little more", () => {
    expect(stakes({})).toBe(1); expect(stakes({ weak: 1 })).toBe(2); expect(stakes({ share: 0.8 })).toBeGreaterThan(stakes({ share: 0.05 }));
    expect(stakes({ droppable: true })).toBeLessThan(1); expect(stakes({ average: 60 })).toBeGreaterThan(1); expect(stakes({ average: 88 })).toBe(1); expect(stakes({ weak: 1, share: 1, average: 10 })).toBe(3);
  });
  it("exam hours follow the topics left", () => { expect(examHours([])).toBe(COLD.exam); expect(examHours(Array(20).fill({ status: "none" }))).toBe(15); expect(examHours(Array(20).fill({ status: "mastered" }))).toBe(3); });
});
