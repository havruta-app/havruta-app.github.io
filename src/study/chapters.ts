/**
 * Lecture recordings: watched or not, where I stopped, and timestamped chapters.
 * Kept on this device (and in the user's own backup). Sharing sends times and titles; private notes only if asked.
 */
import { db } from "../db/db";
export { formatTime, jumpUrl, parseTime, publicUrl } from "./chapterLinks";

export type Watch = "new" | "mid" | "done";
export interface Mark { id: string; t: number; title: string; note?: string }
export interface RecState { s: Watch; /** Seconds: where to go on from. */ at?: number; /** The video's own address, when Moodle only links through a sign-in page. */ url?: string; marks: Mark[] }
export type RecStates = Record<string, RecState>;
/** One row per recording, so two devices that touched different lectures both keep their changes when they sync. */
export const recKey = (courseId: string, id: string) => `rec.s.${courseId}|${id}`;
export const EMPTY_REC: RecState = { s: "new", marks: [] };
export const MAX_MARKS = 100;

export const sortMarks = (m: Mark[]) => [...m].sort((a, b) => a.t - b.t);
/** Same time and title is the same chapter; what is already here always stays, and only the free places are filled. */
export function mergeMarks(mine: Mark[], add: Mark[]): Mark[] {
  const key = (m: Mark) => `${m.t}|${m.title.trim().toLowerCase()}`;
  const have = new Set(mine.map(key));
  const fresh = add.filter((m) => !have.has(key(m)) && !!have.add(key(m)));
  return sortMarks([...mine, ...fresh.slice(0, Math.max(0, MAX_MARKS - mine.length))]);
}
export function watchProgress(ids: string[], st: RecStates): { done: number; total: number; pct: number } {
  const done = ids.filter((id) => st[id]?.s === "done").length;
  return { done, total: ids.length, pct: ids.length ? Math.round((done / ids.length) * 100) : 0 };
}

export async function getRecStates(courseId: string): Promise<RecStates> {
  const pre = recKey(courseId, "");
  return Object.fromEntries((await db.kv.where("key").startsWith(pre).toArray()).map((r) => [r.key.slice(pre.length), r.value as RecState]));
}
export async function editRec(courseId: string, id: string, fn: (r: RecState) => RecState) {
  const key = recKey(courseId, id);
  await db.transaction("rw", db.kv, async () => {
    const row = await db.kv.get(key);
    await db.kv.put({ key, value: fn((row?.value as RecState | undefined) ?? EMPTY_REC), updatedAt: Date.now() });
  });
}
