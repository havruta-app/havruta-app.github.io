/**
 * Technion course offering, from the public files of the technion-sap-info-fetcher project
 * (the same registration data other Technion planners use). Fetched by the browser from GitHub and kept
 * in this browser for a day; nothing is sent anywhere.
 */
import { fetchJson, OURS } from "./source";
import { getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";
import { parseRange, type Lesson, type PlanCourse } from "./model";

const BASE = "https://raw.githubusercontent.com/michael-maltsev/technion-sap-info-fetcher/gh-pages";
const DAYS: Record<string, number> = { "ראשון": 0, "שני": 1, "שלישי": 2, "רביעי": 3, "חמישי": 4, "שישי": 5 };
const DAY_MS = 86400000;

export interface Semester { year: number; semester: number; start: string; end: string }
export const semesterKey = (s: Semester) => `${s.year}_${s.semester}`;

type Raw = { general: Record<string, string>; schedule: Record<string, string | number>[] };

/** Raw registration rows → courses with groups. Sport courses and the like are kept: students plan them too. */
export function normalize(raw: Raw[]): PlanCourse[] {
  return raw.map((c) => {
    const g = c.general;
    const groups = new Map<string, Lesson[]>();
    for (const s of c.schedule) {
      const id = String(s["קבוצה"]);
      const t = parseRange(String(s["שעה"] ?? ""));
      const day = DAYS[String(s["יום"] ?? "").trim()];
      const list = groups.get(id) ?? [];
      if (t && day != null) {
        const l: Lesson = { type: String(s["סוג"] ?? "").trim(), day, start: t[0], end: t[1] };
        const where = [s["בניין"], s["חדר"]].filter((x) => x != null && x !== "" && x !== 0).join(" ");
        if (where) l.where = where;
        if (s["מרצה/מתרגל"]) l.who = String(s["מרצה/מתרגל"]);
        if (!list.some((x) => x.day === l.day && x.start === l.start && x.type === l.type)) list.push(l);
      }
      groups.set(id, list);
    }
    return {
      code: g["מספר מקצוע"], name: g["שם מקצוע"], points: Number(g["נקודות"]) || undefined,
      examA: g["מועד א"] || undefined, examB: g["מועד ב"] || undefined,
      groups: [...groups].map(([id, lessons]) => ({ id, lessons })),
      prereq: g["מקצועות קדם"] || undefined,
      noCredit: [g["מקצועות ללא זיכוי נוסף"], g["מקצועות ללא זיכוי נוסף (מוכלים)"], g["מקצועות ללא זיכוי נוסף (מכילים)"]].join(" ").match(/\d{5,8}/g) ?? undefined,
      faculty: g["פקולטה"] || undefined,
      syllabus: g["סילבוס"] ? g["סילבוס"].slice(0, 700) : undefined,
      staff: g["אחראים"] || undefined,
    };
  });
}

async function cached<T>(key: string, url: string | string[], map: (j: unknown) => T): Promise<T> {
  const hit = await getKV<{ at: number; v: T } | null>(key, null);
  if (hit && Date.now() - hit.at < DAY_MS) return hit.v;
  try {
    const v = map(await fetchJson(url));
    await setKV(key, { at: Date.now(), v });
    return v;
  } catch (e) {
    if (hit) return hit.v; // offline: the last copy is better than nothing
    throw e;
  }
}

/** Demo mode reads a small built-in catalog instead of the network. */
const demo = () => import("../demo/catalog");
export const semesters = () => isDemo() ? demo().then((m) => [m.DEMO_SEMESTER]) : cached<Semester[]>("sched.technion.semesters", [`${OURS}/technion/last_semesters.json`, `${BASE}/last_semesters.json`], (j) => j as Semester[]);
export const coursesOf = (s: Semester) => isDemo() ? demo().then((m) => m.demoCatalog()) : cached<PlanCourse[]>(`sched.technion.v2.${semesterKey(s)}`, [`${OURS}/technion/courses_${semesterKey(s)}.json`, `${BASE}/courses_${semesterKey(s)}.json`], (j) => normalize(j as Raw[]));

export const SOURCE_URL = "https://github.com/michael-maltsev/technion-sap-info-fetcher";
