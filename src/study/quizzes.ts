/** Saved quizzes per course (generated, written by hand, or saved from a shared link). Kept in KV, so backups carry them. */
import { getKV, setKV } from "../db/db";
import type { QuizQ } from "./srs";

export interface SavedQuiz { id: string; title: string; qs: QuizQ[]; at: number }
const key = (courseId: string) => `study.savedQuizzes.${courseId}`;
export const MAX_SAVED = 50;

export const listQuizzes = (courseId: string) => getKV<SavedQuiz[]>(key(courseId), []);

/** Insert or replace by id, newest first; at most MAX_SAVED kept. */
export function upsertQuiz(list: SavedQuiz[], q: SavedQuiz): SavedQuiz[] {
  return [q, ...list.filter((x) => x.id !== q.id)].sort((a, b) => b.at - a.at).slice(0, MAX_SAVED);
}
export async function saveQuiz(courseId: string, q: Omit<SavedQuiz, "id" | "at"> & { id?: string }): Promise<SavedQuiz> {
  const saved: SavedQuiz = { id: q.id ?? crypto.randomUUID(), title: q.title.trim().slice(0, 120), qs: q.qs, at: Date.now() };
  await setKV(key(courseId), upsertQuiz(await listQuizzes(courseId), saved));
  return saved;
}
export async function deleteQuiz(courseId: string, id: string) {
  await setKV(key(courseId), (await listQuizzes(courseId)).filter((x) => x.id !== id));
}

/** Problems that stop a hand-written question from being saved; empty when it is fine. */
export function quizProblems(qs: QuizQ[]): number[] {
  return qs.flatMap((q, i) => {
    if (!q.q.trim()) return [i];
    if (q.options) {
      const opts = q.options.filter((o) => o.trim());
      return opts.length < 2 || typeof q.answer !== "number" || !q.options[q.answer]?.trim() ? [i] : [];
    }
    return String(q.answer).trim() ? [] : [i];
  });
}
