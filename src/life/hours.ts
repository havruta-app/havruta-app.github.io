/**
 * Scholarship and volunteering hours. One row per program and per entry, so two devices can add at the same time;
 * the keys start with "private.", which means they are sealed inside backups.
 */
import { db, setKV } from "../db/db";

export interface Program { id: string; name: string; target: number; /** YYYY-MM-DD */ due?: string; createdAt: number }
export interface Entry { id: string; p: string; date: string; min: number; from?: string; to?: string; what: string; who?: string; /** The focus session it was made from. */ sid?: string }
const P = "private.hours.p.", E = "private.hours.e.";

export const PRESETS = [{ id: "perach", target: 120 }, { id: "impact", target: 130 }, { id: "social25", target: 25 }, { id: "social30", target: 30 }] as const;

const rows = async <T,>(prefix: string) => (await db.kv.where("key").startsWith(prefix).toArray()).map((r) => r.value as T | null).filter((x): x is T => !!x);
export const listPrograms = async () => (await rows<Program>(P)).sort((a, b) => a.createdAt - b.createdAt);
export const listEntries = async () => (await rows<Entry>(E)).sort((a, b) => b.date.localeCompare(a.date) || (b.from ?? "").localeCompare(a.from ?? ""));
export const saveProgram = (p: Program) => setKV(P + p.id, p);
export const saveEntry = (e: Entry) => setKV(E + e.id, e);
/** Deleting leaves an empty row, so another device's backup doesn't bring it back. */
export const removeEntry = (id: string) => setKV(E + id, null);
export async function removeProgram(id: string) {
  await db.transaction("rw", db.kv, async () => {
    for (const e of await listEntries()) if (e.p === id) await removeEntry(e.id);
    await setKV(P + id, null);
  });
}

/** Minutes between two times; past midnight counts into the next day. null when a time is missing or both are the same. */
export function minutesBetween(from: string, to: string): number | null {
  const at = (s: string) => { const m = s.match(/^([01]\d|2[0-3]):([0-5]\d)$/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const a = at(from), b = at(to);
  return a === null || b === null || a === b ? null : (b - a + 1440) % 1440;
}
/** "2", "2.5", "2,5" or "2:30" hours to minutes, up to a day. */
export function parseHours(s: string): number | null {
  const t = s.trim(), m = t.match(/^(\d{1,2}):([0-5]\d)$/);
  const min = m ? Number(m[1]) * 60 + Number(m[2]) : /^\d{1,2}([.,]\d{1,2})?$/.test(t) ? Math.round(Number(t.replace(",", ".")) * 60) : 0;
  return min > 0 && min <= 1440 ? min : null;
}
export const hoursText = (min: number) => String(Math.round((min / 60) * 100) / 100);

export interface Progress { done: number; left: number; pct: number; /** Hours a week to finish in time; null without a date, when done, or once the date has passed. */ pace: number | null; late: boolean }
export function progress(p: Program, entries: Entry[], now = new Date()): Progress {
  const done = entries.filter((e) => e.p === p.id).reduce((n, e) => n + e.min, 0), left = Math.max(0, p.target * 60 - done);
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const days = p.due ? Math.round((new Date(`${p.due}T00:00`).getTime() - start.getTime()) / 86400_000) + 1 : null; // the last day counts
  return { done, left, pct: Math.min(100, Math.floor((done / (p.target * 60)) * 100)), late: left > 0 && days !== null && days <= 0, pace: left > 0 && days !== null && days > 0 ? Math.ceil((left / 60 / Math.max(1, days / 7)) * 10) / 10 : null };
}
/** The end of June ahead: when most programs close the year. */
export function defaultDue(now = new Date()): string {
  return `${now.getMonth() > 5 ? now.getFullYear() + 1 : now.getFullYear()}-06-30`;
}
export const monthsOf = (entries: Entry[]) => [...new Set(entries.map((e) => e.date.slice(0, 7)))].sort().reverse();
