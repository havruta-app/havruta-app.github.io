/**
 * University of Haifa course offering. Haifa's public catalog does not allow browser requests from other sites,
 * so a weekly GitHub Action (.github/workflows/haifa-data.yml) copies it to static files on this repo's
 * "haifa-data" branch, already in the timetable's format. The browser fetches them; nothing is sent.
 */
import { getKV, setKV } from "../db/db";
import type { PlanCourse } from "./model";

const BASE = "https://raw.githubusercontent.com/havruta-app/havruta-app.github.io/haifa-data/haifa";
export const HAIFA_SOURCE_URL = "https://studapps.haifa.ac.il/catalog/";
const DAY_MS = 86400000;

export interface HaifaSemester { id: string; label: string; count?: number }
export const isHaifaSem = (s: string) => /^\d{4}\.\d$/.test(s);

async function cached<T>(key: string, url: string, map: (j: unknown) => T): Promise<T> {
  const hit = await getKV<{ at: number; v: T } | null>(key, null);
  if (hit && Date.now() - hit.at < DAY_MS) return hit.v;
  try {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const v = map(await res.json());
    await setKV(key, { at: Date.now(), v });
    return v;
  } catch (e) { if (hit) return hit.v; throw e; }
}

const valid = (c: unknown): c is PlanCourse => !!c && typeof (c as PlanCourse).code === "string" && typeof (c as PlanCourse).name === "string" && Array.isArray((c as PlanCourse).groups);
export const haifaSemesters = () => cached<HaifaSemester[]>("sched.haifa.semesters", `${BASE}/index.json`,
  (j) => ((j as { semesters?: HaifaSemester[] }).semesters ?? []).filter((s) => isHaifaSem(s.id)));
export const haifaCourses = (sem: string) => {
  if (!isHaifaSem(sem)) return Promise.reject(new Error("bad semester"));
  return cached<PlanCourse[]>(`sched.haifa.v1.${sem}`, `${BASE}/${sem}.json`, (j) => ((j as { courses?: unknown[] }).courses ?? []).filter(valid));
};
