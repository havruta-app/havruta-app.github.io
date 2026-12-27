/** The answers log and the student's own fit of the model. All of it stays on the device and in the student's own backup. */
import { db, getKV, setKV, type Flashcard } from "../db/db";
import { ENOUGH } from "./fit";
import type { Fit } from "./fit";
import { logOf, RETENTION, WEIGHTS, type ReviewLog, type Settings } from "./fsrs";
import type { Grade } from "../study/srs";

export const PREFS = "cards.fsrs", LOGS_MAX = 10_000;
export interface Prefs { retention?: number; w?: number[]; /** Answers already used for a fit, and whether it helped. */ seen?: number; at?: number; off?: boolean }
const sane = (w?: number[]) => (Array.isArray(w) && w.length === WEIGHTS.length && w.every((x) => Number.isFinite(x)) ? w : null);
export const settingsOf = (p: Prefs): Settings => ({ retention: Math.min(0.97, Math.max(0.7, p.retention ?? RETENTION)), w: (!p.off && sane(p.w)) || WEIGHTS });
export const getPrefs = () => getKV<Prefs>(PREFS, {});
export const savePrefs = async (p: Partial<Prefs>) => setKV(PREFS, { ...(await getPrefs()), ...p });

export async function logAnswer(c: Flashcard, g: Grade, ms: number): Promise<ReviewLog> {
  const l = logOf(c, g, ms); await db.reviewLogs.put(l);
  const extra = (await db.reviewLogs.count()) - LOGS_MAX;
  if (extra > 0) await db.reviewLogs.bulkDelete(await db.reviewLogs.orderBy("at").limit(extra).primaryKeys());
  return l;
}
/** After a session: a new fit once there are a hundred answers, and again after each fifty more. Off the main thread. */
export async function personalize(): Promise<Fit | null> {
  const p = await getPrefs(), n = await db.reviewLogs.count();
  if (p.off || n < ENOUGH || n - (p.seen ?? 0) < 50 || typeof Worker === "undefined") return null;
  const logs = await db.reviewLogs.toArray();
  const r = await new Promise<Fit | null>((done) => {
    const w = new Worker(new URL("./fsrsOptimizer.worker.ts", import.meta.url), { type: "module" }), end = (x: Fit | null) => { clearTimeout(late); w.terminate(); done(x); };
    const late = setTimeout(() => end(null), 30_000);
    w.onmessage = (e: MessageEvent<Fit | null>) => end(e.data); w.onerror = () => end(null); w.postMessage(logs);
  });
  await savePrefs({ seen: n, at: Date.now(), ...(r ? { w: r.better ? r.w : undefined } : {}) });
  return r;
}
