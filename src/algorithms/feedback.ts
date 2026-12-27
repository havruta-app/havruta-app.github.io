/**
 * What the student accepted, corrected or dismissed, so the next guess is better. It stays on this device and inside
 * the sealed part of the student's own backup; nobody else ever sees it. Capped, and can be cleared in the settings.
 */
import { db, setKV } from "../db/db";

export type FeedbackTask = "date" | "mail" | "recording";
export interface Feedback {
  id: string; task: FeedbackTask; at: number;
  /** The text that was judged (cut short). */
  text: string;
  /** What Havruta said and what the student chose ("" = none). */
  said: string; want: string;
  /** Who sent the email, for mail. */
  from?: string;
}
export const FEEDBACK_MAX = 2000;

export async function learn(f: Omit<Feedback, "id" | "at">) {
  await db.algoFeedback.put({ ...f, text: f.text.slice(0, 240), id: crypto.randomUUID(), at: Date.now() });
  const extra = (await db.algoFeedback.count()) - FEEDBACK_MAX;
  if (extra > 0) await db.algoFeedback.bulkDelete(await db.algoFeedback.orderBy("at").limit(extra).primaryKeys());
}
/** When it was last cleared: older corrections in a backup or on another device stay gone (db/snapshot). */
export const CLEARED = "algo.cleared";
export async function forget(now = Date.now()) { await setKV(CLEARED, now); await db.algoFeedback.where("at").belowOrEqual(now).delete(); }
/** Course chosen by hand for each sender, the latest choice. A sender put in two courses says nothing. */
export async function sendersOf(): Promise<Map<string, string>> {
  const out = new Map<string, string>(), mixed = new Set<string>();
  for (const f of await db.algoFeedback.where("task").equals("mail").sortBy("at")) if (f.from && f.want) {
    if (out.has(f.from) && out.get(f.from) !== f.want) mixed.add(f.from);
    out.set(f.from, f.want);
  }
  for (const m of mixed) out.delete(m);
  return out;
}
