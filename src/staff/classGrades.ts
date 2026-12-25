/** The class's grades from Moodle, as bare numbers per grade item. They go to the caller's memory only; user ids are dropped here. */
import type { Account, Course } from "../db/db";
import { clientFor } from "../moodle/sync";
import { toPercent } from "./stats";

export interface ItemStats { id: number; name: string; values: (number | null)[]; min: number; max: number }

/** Kept in memory while the page is open (staff/ram.ts). */
export interface ClassGrades { items: ItemStats[]; at: number }

export async function loadClassItems(course: Course, account: Account, totalLabel: string): Promise<ItemStats[]> {
  const c = await clientFor(account);
  // userid 0 = every student; Moodle allows it only to people who can see all grades in the course.
  const r = await c.gradeItems(course.moodleId, 0);
  const byItem = new Map<number, ItemStats>();
  for (const u of r.usergrades ?? []) for (const gi of u.gradeitems ?? []) {
    if (gi.itemtype === "category") continue;
    const s = byItem.get(gi.id) ?? { id: gi.id, name: gi.itemtype === "course" ? totalLabel : gi.itemname || `#${gi.id}`, values: [], min: gi.grademin ?? 0, max: gi.grademax ?? 100 };
    s.values.push(typeof gi.graderaw === "number" ? toPercent(gi.graderaw, gi.grademin ?? 0, gi.grademax ?? 100) : null);
    byItem.set(gi.id, s);
  }
  return [...byItem.values()];
}
export const noPermission = (e: unknown) => /nopermission|accessexception|required_capability/i.test(String(e));

/** An invented class for demo mode: 64 grades around 68. */
export const demoClass = (): number[] => Array.from({ length: 64 }, (_, i) => {
  const u = ((i * 37 + 11) % 64 + 0.5) / 64;
  return Math.round(Math.min(100, Math.max(12, 68 + 9.5 * Math.log(u / (1 - u)))));
});
