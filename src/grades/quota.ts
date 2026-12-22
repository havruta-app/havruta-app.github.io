/**
 * Syllabus rules for a group of items: "hand in 9 of 11" and "the 2 lowest don't count".
 * Moodle rarely knows them, so the student sets them and every calculation here respects them.
 */
import type { Assignment, Grade } from "../db/db";
import { isDone } from "../moodle/submission";
import { isLeaf, pct } from "./calc";

/** `total`: how many there will be in the whole semester ("9 of 11"), since Moodle only shows what was published. */
export interface QuotaRule { required?: number; total?: number; dropLowest?: number }
export type QuotaRules = Record<string, QuotaRule>;
export const quotaKey = (courseId: string) => `grades.quota.${courseId}`;

export interface Group { key: string; name: string; mod?: string; items: Grade[] }

/** Where a rule can apply: Moodle's own categories, or the loose assignments / quizzes of a flat gradebook. */
export function groupsOf(items: Grade[]): Group[] {
  const top = items.find((g) => g.itemtype === "course")?.iteminstance;
  const cats = new Map(items.filter((g) => g.itemtype === "category" && g.iteminstance !== undefined && g.iteminstance !== top).map((g) => [g.iteminstance!, g]));
  const out = new Map<string, Group>();
  for (const g of items) {
    if (!isLeaf(g)) continue;
    const cat = g.categoryid !== undefined ? cats.get(g.categoryid) : undefined;
    const key = cat ? `cat:${cat.iteminstance}` : g.itemmodule === "assign" || g.itemmodule === "quiz" ? `mod:${g.itemmodule}` : "";
    if (!key) continue;
    if (!out.has(key)) out.set(key, { key, name: cat?.name ?? "", mod: cat ? undefined : g.itemmodule, items: [] });
    out.get(key)!.items.push(g);
  }
  return [...out.values()].filter((x) => x.items.length > 1);
}

export interface Applied { weights: Map<number, number>; dropped: Set<number> }

/**
 * Takes the lowest K of each group out and spreads their weight over the rest of the group.
 * An explicit 0 is a grade and can be dropped; an empty grade is not a 0. With `assume` (a projection of
 * the final grade) empty items count as that grade; without it only graded items are compared.
 * At least one item of a group always stays, and items Moodle itself already dropped use up the quota.
 */
export function applyQuota(items: Grade[], weights: Map<number, number>, rules: QuotaRules = {}, opts: { assume?: number; exam?: number } = {}): Applied {
  const out = new Map(weights), dropped = new Set<number>();
  for (const g of groupsOf(items)) {
    const k0 = Math.floor(rules[g.key]?.dropLowest ?? 0);
    if (!(k0 > 0)) continue;
    const members = g.items.filter((x) => x.itemId !== opts.exam);
    const already = members.filter((x) => x.moodleDropped).length;
    const pool = members.filter((x) => weights.get(x.itemId) !== 0)
      .map((x) => ({ id: x.itemId, p: pct(x) ?? opts.assume ?? null, real: pct(x) !== null })).filter((x) => x.p !== null)
      // On a tie an empty item goes first: a grade already earned is shown as counting.
      .sort((a, b) => a.p! - b.p! || Number(a.real) - Number(b.real));
    const k = Math.min(k0 - already, pool.length - 1);
    if (k <= 0) continue;
    const gone = new Set(pool.slice(0, k).map((x) => x.id));
    const all = members.reduce((s, x) => s + (weights.get(x.itemId) ?? 0), 0);
    const left = members.reduce((s, x) => s + (gone.has(x.itemId) ? 0 : weights.get(x.itemId) ?? 0), 0);
    for (const x of members) {
      if (gone.has(x.itemId)) { dropped.add(x.itemId); if (weights.has(x.itemId)) out.set(x.itemId, 0); }
      else if (left > 0 && weights.has(x.itemId)) out.set(x.itemId, (weights.get(x.itemId)! * all) / left);
    }
  }
  return { weights: out, dropped };
}

export interface QuotaStatus {
  key: string; name: string; mod?: string;
  total: number; submitted: number; required: number;
  /** Not handed in and still possible. */
  open: number;
  /** How many of the open ones can be skipped and still meet the requirement. */
  canSkip: number;
  /** "tight" and "missed" only when the semester's total is known: more may still be published. */
  state: "met" | "ok" | "tight" | "missed";
}

/** Progress towards "hand in N of M". Submission comes from Moodle's status; a grade above 0 also proves it. */
export function quotaStatus(items: Grade[], assignments: Assignment[], rules: QuotaRules = {}, nowSec = Date.now() / 1000): QuotaStatus[] {
  const byInstance = new Map(assignments.map((a) => [a.assignId, a]));
  const groups = new Map(groupsOf(items).map((g) => [g.key, g]));
  const out: QuotaStatus[] = [];
  for (const [key, rule] of Object.entries(rules)) {
    const required = Math.floor(rule.required ?? 0);
    if (!(required > 0)) continue;
    const g = groups.get(key);
    let list: { done: boolean; open: boolean }[], known = true; // known: we can tell which ones are still open
    if (g) {
      list = g.items.map((x) => {
        const a = x.itemmodule === "assign" && x.iteminstance !== undefined ? byInstance.get(x.iteminstance) : undefined;
        const p = pct(x);
        if (!a && p === null) known = false; // a quiz with no grade: closed or still ahead, the gradebook does not say
        const done = isDone(a?.submissionStatus) || (p !== null && (a ? p > 0 : true));
        return { done, open: !done && p === null && (!a?.duedate || a.duedate > nowSec) };
      });
    } else if (key === "mod:assign") {
      list = assignments.map((a) => ({ done: isDone(a.submissionStatus), open: !isDone(a.submissionStatus) && (!a.duedate || a.duedate > nowSec) }));
    } else continue;
    const submitted = list.filter((x) => x.done).length, ahead = Math.max(0, (rule.total ?? 0) - list.length);
    const open = list.filter((x) => x.open).length + ahead;
    const canSkip = submitted + open - required, sure = known && (rule.total ?? 0) > 0;
    out.push({ key, name: g?.name ?? "", mod: g ? g.mod : "assign", total: Math.max(list.length, rule.total ?? 0), submitted, required, open, canSkip: known ? Math.max(0, canSkip) : 0,
      state: submitted >= required ? "met" : !sure ? "ok" : canSkip < 0 ? "missed" : canSkip === 0 ? "tight" : "ok" });
  }
  return out;
}
