/// <reference lib="webworker" />
/**
 * Runs the timetable search off the main thread, so a big basket never freezes the page.
 * Message in: { id, courses, prefs, locked, cap }. Message out: { id, result }.
 */
import { solve, type PlanCourse, type Prefs } from "./model";

self.onmessage = (e: MessageEvent<{ id: number; courses: PlanCourse[]; prefs: Prefs; locked: Record<string, string>; cap?: number }>) => {
  const { id, courses, prefs, locked, cap } = e.data;
  try {
    (self as unknown as Worker).postMessage({ id, result: solve(courses, prefs, locked, { cap: cap ?? 150_000, keep: 10 }) });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
