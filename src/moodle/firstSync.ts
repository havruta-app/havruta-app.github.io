/** The card shown once, after the first time this student's Moodle was really read. */
import { getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";

/** Travels in the backup: closed on one device is closed on the others. */
export const FIRST_SYNC = "welcome.firstSync";
export interface FirstSync { at: number; closed?: boolean }

/** Called when an account was read to the end. `others`: the student's other accounts. Someone who synced before never gets the card. */
export async function markFirstSync(account: { lastSyncOk?: number }, others: { lastSyncOk?: number }[], courses: number): Promise<boolean> {
  if (isDemo() || !courses || account.lastSyncOk || others.some((a) => a.lastSyncOk) || await getKV<FirstSync | null>(FIRST_SYNC, null)) return false;
  await setKV(FIRST_SYNC, { at: Date.now() } satisfies FirstSync);
  return true;
}
export const closeFirstSync = async () => setKV(FIRST_SYNC, { at: (await getKV<FirstSync | null>(FIRST_SYNC, null))?.at ?? Date.now(), closed: true } satisfies FirstSync);

export type Stat = { k: "courses"; count: number } | { k: "due"; count: number; name: string; at: number } | { k: "average"; n: number };
/** Only what is really known: a zero or a missing number is left out. */
export function firstStats(x: { courses: number; due: { name: string; due: number }[]; average: number | null }, now = Date.now()): Stat[] {
  const next = x.due.filter((d) => d.due * 1000 > now).sort((a, b) => a.due - b.due);
  return [
    ...(x.courses > 0 ? [{ k: "courses" as const, count: x.courses }] : []),
    ...(next.length ? [{ k: "due" as const, count: next.length, name: next[0].name, at: next[0].due }] : []),
    ...(x.average ? [{ k: "average" as const, n: x.average }] : []),
  ];
}
