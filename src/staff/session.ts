/** What lives only while a course's grading is open: files, marks, AI suggestions and quotes. Never written anywhere. */
import { visibleRoutes } from "../workspace/pane";
import { vault } from "../crypto/vault";
import { clearMarks, unsavedMarks } from "./annotate";
import { submissionCache } from "./submissionLoader";
import type { Review } from "./aiReview";

/** AI suggestions per submission, so moving back to a student shows theirs again. */
export const reviews = new Map<string, Review>();
/** Text a grader marked in a submission, by mark id. The saved grade holds only the grader's own words. */
const quotes = new Map<string, string>();
export const keepQuote = (id: string, text: string) => void quotes.set(id, text);
export const quoteOf = (p: { id: string; quote?: string }) => quotes.get(p.id) ?? p.quote;
export const withQuotes = <T extends { pins: { id: string; quote?: string }[] }>(g: T): T => ({ ...g, pins: g.pins.map((p) => ({ ...p, quote: quoteOf(p) })) });

/** Grading by question: the next submission opens at the page the last one was left on. */
export const lastPage = { on: false, n: 1 };
/** Assignments where the grader asked to save to Moodle without the question each time. Until the course is left. */
export const quietSave = new Set<string>();

export function endGrading() { quietSave.clear(); clearMarks(); submissionCache.clear(); reviews.clear(); quotes.clear(); }

let stop: (() => void) | null = null;
/** Forgets everything on logout and when another page of the site opens; other tabs of the same course keep it. */
export function watchGrading(courseId: string) {
  stop?.();
  const here = () => visibleRoutes().some((h) => h.split("?")[0] === `#/course/${encodeURIComponent(courseId)}`); // also beside another screen
  const leave = () => { if (!here()) { endGrading(); stop?.(); } };
  const lock = () => { if (!vault.isUnlocked()) endGrading(); };
  const closing = (e: BeforeUnloadEvent) => { if (unsavedMarks()) e.preventDefault(); };
  addEventListener("hashchange", leave); addEventListener("beforeunload", closing);
  const off = vault.subscribe(lock);
  stop = () => { removeEventListener("hashchange", leave); removeEventListener("beforeunload", closing); off(); stop = null; };
}
