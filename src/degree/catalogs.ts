/** The course lists behind the degree tree. Prerequisites are published only by the Technion and Tel Aviv; elsewhere the tree has names and the student's own lines. */
import type { PlanCourse } from "../schedule/model";
import { coursesOf, semesters } from "../schedule/technion";
import { tauCourses, tauSemesters } from "../schedule/tau";

export const HAS_PREREQS: Record<string, "technion" | "tau"> = { "il-technion": "technion", "il-tau": "tau" };
export type CatalogOf = (typeof HAS_PREREQS)[string];

/** The two newest semesters together: many courses are given once a year. */
export async function degreeCatalog(src: CatalogOf): Promise<PlanCourse[]> {
  const lists = src === "technion"
    ? await Promise.allSettled((await semesters()).filter((s) => s.semester !== 202).slice(0, 2).map(coursesOf))
    : await Promise.allSettled((await tauSemesters()).slice(0, 2).map((s) => tauCourses(s.id)));
  const got = lists.flatMap((l) => (l.status === "fulfilled" ? [l.value] : []));
  if (!got.length) throw new Error("CATALOG");
  const out = new Map<string, PlanCourse>();
  for (const list of got) for (const c of list) if (!out.has(c.code) || (!out.get(c.code)!.prereq && c.prereq)) out.set(c.code, c);
  return [...out.values()];
}
