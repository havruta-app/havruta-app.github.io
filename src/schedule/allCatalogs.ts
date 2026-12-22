/**
 * Admin only: search every institution's open catalog at once (latest semester of each).
 * Loads catalogs one after another, on demand; each is cached like in the timetable.
 */
import type { PlanCourse } from "./model";
import { codeForms } from "../mail/match";
import { bguIndex, bguSemesters } from "./bgu";
import { coursesOf, semesterKey, semesters } from "./technion";
import { tauCourses, tauSemesters } from "./tau";
import { STATIC_SOURCES, staticCourses, staticSemesters, type StaticSource } from "./static";

export type CatalogSource = "technion" | "tau" | "bgu" | StaticSource;
export const ALL_CATALOGS: CatalogSource[] = ["technion", "tau", "bgu", ...(Object.keys(STATIC_SOURCES) as StaticSource[])];
export interface Hit { source: CatalogSource; sem: string; code: string; name: string }

/** The latest teaching semester of a source and its course list. */
export async function latestCatalog(src: CatalogSource): Promise<{ sem: string; courses: PlanCourse[] }> {
  if (src === "technion") { const s = (await semesters())[0]; return { sem: semesterKey(s), courses: await coursesOf(s) }; }
  if (src === "tau") { const s = (await tauSemesters())[0]; return { sem: s.id, courses: await tauCourses(s.id) }; }
  if (src === "bgu") { const all = await bguSemesters(); const s = all.find((x) => !x.id.endsWith("-3")) ?? all[0]; return { sem: s.id, courses: await bguIndex(s.id) }; }
  const all = await staticSemesters(src); const s = all.find((x) => !x.id.endsWith(".3")) ?? all[0];
  return { sem: s.id, courses: await staticCourses(src, s.id) };
}

const norm = (s: string) => s.toLowerCase().replace(/["'׳״]/g, "").replace(/\s+/g, " ").trim();
export function matchCourses(courses: PlanCourse[], q: string, limit = 8): PlanCourse[] {
  const n = norm(q), digits = q.replace(/\D/g, "");
  if (n.length < 2) return [];
  const forms = digits.length >= 3 ? [digits, ...codeForms(digits)] : [];
  return courses.filter((c) => { const d = c.code.replace(/\D/g, ""); return forms.some((f) => d.includes(f)) || norm(c.name).includes(n); }).slice(0, limit);
}

/** Search all sources; `onHits` is called as each source answers. Returns sources that failed. */
export async function searchAll(q: string, onHits: (src: CatalogSource, hits: Hit[]) => void, sources = ALL_CATALOGS): Promise<CatalogSource[]> {
  const failed: CatalogSource[] = [];
  for (const src of sources) {
    try {
      const { sem, courses } = await latestCatalog(src);
      onHits(src, matchCourses(courses, q).map((c) => ({ source: src, sem, code: c.code, name: c.name })));
    } catch { failed.push(src); onHits(src, []); }
  }
  return failed;
}
