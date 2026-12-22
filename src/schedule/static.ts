/**
 * Institutions whose public catalogs Havruta collects itself into static files, already in the timetable's
 * format (a weekly GitHub Action, .github/workflows/schedule-data.yml, writes them to this repo's "data"
 * branch). Their sites don't allow browser requests from other sites, so the browser reads only our copy;
 * nothing is sent. Files: data/<src>/index.json {semesters:[{id "2027.1", label, count}]} and
 * data/<src>/<id>.json {courses: PlanCourse[]}.
 */
import { fetchJson, OURS } from "./source";
import { getKV, setKV } from "../db/db";
import type { PlanCourse } from "./model";

export const STATIC_SOURCES = {
  haifa: { institution: "il-haifa", site: "https://studapps.haifa.ac.il/catalog/" },
  huji: { institution: "il-huji", site: "https://shnaton.huji.ac.il/" },
  mta: { institution: "il-mta", site: "https://mtamn.mta.ac.il/yedion/fireflyweb.aspx?prgname=Enter_Search" },
  braude: { institution: "il-braude", site: "https://info.braude.ac.il/yedion/fireflyweb.aspx?prgname=Enter_Search" },
  yvc: { institution: "il-yvc", site: "https://yedion.yvc.ac.il/yedion/fireflyweb.aspx?appname=BSHITA&prgname=Enter_Search" },
  openu: { institution: "il-openu", site: "https://sheilta.apps.openu.ac.il/CoursesRegistration/pages/GroupsSearch.aspx" },
  afeka: { institution: "il-afeka", site: "https://yedionpub.afeka.ac.il/yedion/fireflyweb.aspx?prgname=Enter_Search" },
  colman: { institution: "il-colman", site: "https://wwwi.colman.ac.il/yedion/fireflyweb.aspx?prgname=Enter_Search" },
  runi: { institution: "il-runi", site: "https://yedion.runi.ac.il/yedion/fireflyweb.aspx?prgname=Enter_Search" },
  ono: { institution: "il-ono", site: "https://yedion.ono.ac.il/yedion/fireflyweb.aspx?prgname=Enter_Search" },
} as const;
export type StaticSource = keyof typeof STATIC_SOURCES;
export const isStaticSource = (s: string): s is StaticSource => Object.hasOwn(STATIC_SOURCES, s);
/** The source for a Moodle account added as "another site": its address is under the same college (moodle.braude.ac.il). */
export function staticSourceOfSite(siteUrl: string): StaticSource | null {
  let host = ""; try { host = new URL(siteUrl).hostname; } catch { return null; }
  const domain = (h: string) => h.split(".").slice(-3).join(".");
  return (Object.keys(STATIC_SOURCES) as StaticSource[]).find((s) => domain(new URL(STATIC_SOURCES[s].site).hostname) === domain(host)) ?? null;
}
export const isStaticSem = (s: string) => /^\d{4}\.\d$/.test(s);
/** In share links: "2026.1" is Haifa (older links), "huji:2027.1" any other. */
export const shareSem = (src: StaticSource, sem: string) => (src === "haifa" ? sem : `${src}:${sem}`);
export function parseShareSem(s: string): { src: StaticSource; sem: string } | null {
  const m = /^(?:([a-z]{2,8}):)?(\d{4}\.\d)$/.exec(s);
  if (!m) return null;
  const src = m[1] ?? "haifa";
  return isStaticSource(src) ? { src, sem: m[2] } : null;
}

export interface StaticSemester { id: string; label: string; count?: number; /** Teaching dates, where the institution publishes them. */ start?: string; end?: string }
const DAY_MS = 86400000;

async function cached<T>(key: string, url: string | string[], map: (j: unknown) => T, ttl = DAY_MS): Promise<T> {
  const hit = await getKV<{ at: number; v: T } | null>(key, null);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  try {
    const v = map(await fetchJson(url));
    await setKV(key, { at: Date.now(), v });
    return v;
  } catch (e) { if (hit) return hit.v; throw e; }
}

const valid = (c: unknown): c is PlanCourse => !!c && typeof (c as PlanCourse).code === "string" && typeof (c as PlanCourse).name === "string" && Array.isArray((c as PlanCourse).groups);
export const staticSemesters = (src: StaticSource) => cached<StaticSemester[]>(`sched.${src}.semesters`, `${OURS}/${src}/index.json`,
  (j) => ((j as { semesters?: StaticSemester[] }).semesters ?? []).filter((s) => isStaticSem(s.id)), DAY_MS / 24);
/** The course file is kept per its course count in the index, so a fresh upload is picked up within the hour. */
export const staticCourses = async (src: StaticSource, sem: string) => {
  if (!isStaticSem(sem)) throw new Error("bad semester");
  const count = (await staticSemesters(src).catch(() => [] as StaticSemester[])).find((s) => s.id === sem)?.count ?? 0;
  return cached<PlanCourse[]>(`sched.${src}.v1.${sem}.${count}`, `${OURS}/${src}/${sem}.json`, (j) => ((j as { courses?: unknown[] }).courses ?? []).filter(valid));
};
