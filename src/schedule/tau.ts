/**
 * Tel Aviv University course offering, from the public data of the tau-tools project (Arazim Project, MIT),
 * taken weekly from TAU's public course search. The browser fetches it; nothing is sent.
 * TAU lists lectures and tutorials as separate groups: registration takes one group of each kind.
 */
import { fetchJson, OURS } from "./source";
import { getKV, setKV } from "../db/db";
import { parseRange, type Group, type Lesson, type PlanCourse } from "./model";

const BASE = "https://tau-tools.vercel.app/data";
export const TAU_SOURCE_URL = "https://github.com/arazimproject/tau-tools";
const DAY_MS = 86400000;
const DAYS: Record<string, number> = { "א": 0, "ב": 1, "ג": 2, "ד": 3, "ה": 4, "ו": 5 };

export interface TauSemester { id: string; start?: string; end?: string }
interface RawLesson { day?: string; time?: string; building?: string; room?: string; type?: string }
interface RawGroup { group?: string; lecturer?: string; lessons?: RawLesson[] }
interface RawExam { moed?: string; date?: string; hour?: string }
interface RawCourse { name?: string; faculty?: string; exams?: RawExam[]; groups?: RawGroup[]; prerequisites?: unknown }

const clean = (s?: string) => String(s ?? "").replace(/\s+/g, " ").trim();
export const isTauSem = (s: string) => /^\d{4}[ab]$/.test(s);

function lessonsOf(g: RawGroup): Lesson[] {
  return (g.lessons ?? []).flatMap((l) => {
    const day = DAYS[clean(l.day)];
    const t = parseRange(clean(l.time).replace("-", " - "));
    if (day === undefined || !t) return [];
    const x: Lesson = { type: clean(l.type) || "שיעור", day, start: t[0], end: t[1] };
    const where = clean(`${l.building ?? ""} ${l.room ?? ""}`);
    if (where) x.where = where;
    if (g.lecturer) x.who = clean(g.lecturer);
    return [x];
  });
}

/** {kind: "all" | "any", courses: [...]} (nested, or wrapped in {parallel}) as "a ו- b" / "a או b". */
export function tauPrereq(x: unknown): string {
  if (typeof x === "string") return x;
  if (!x || typeof x !== "object") return "";
  const o = x as { kind?: string; courses?: unknown[]; parallel?: unknown };
  if (o.parallel) return tauPrereq(o.parallel);
  const parts = (o.courses ?? []).map((c) => { const s = tauPrereq(c); return typeof c === "object" && s.includes(" ") ? `(${s})` : s; }).filter(Boolean);
  return parts.join(o.kind === "any" ? " או " : " ו- ");
}

/** "13/02/2027" with the hour, as the timetable's exam text. */
const examText = (e?: RawExam) => (e?.date ? `${e.date}${e.hour ? ` ${e.hour}` : ""}` : undefined);

export function normalizeTau(code: string, c: RawCourse, cap = 400): PlanCourse {
  const raw = (c.groups ?? []).map((g) => ({ id: clean(g.group) || "?", lessons: lessonsOf(g) }));
  // Bucket groups by the kinds of lessons they hold; take one group per bucket.
  const buckets = new Map<string, typeof raw>();
  for (const g of raw) { const k = [...new Set(g.lessons.map((l) => l.type))].sort().join("|"); buckets.set(k, [...(buckets.get(k) ?? []), g]); }
  const timedKeys = [...buckets.keys()].filter((k) => k);
  const lists = timedKeys.length ? timedKeys.map((k) => buckets.get(k)!) : [raw];
  const groups: Group[] = [];
  const walk = (i: number, picked: typeof raw) => {
    if (groups.length >= cap) return;
    if (i === lists.length) { groups.push({ id: picked.map((g) => g.id).join("+"), lessons: picked.flatMap((g) => g.lessons) }); return; }
    for (const g of lists[i]) walk(i + 1, [...picked, g]);
  };
  if (raw.length) walk(0, []);
  const moed = (m: string) => examText((c.exams ?? []).find((e) => clean(e.moed) === m));
  const staff = [...new Set((c.groups ?? []).flatMap((g) => clean(g.lecturer).split(/\s*,\s*/)).filter(Boolean))].slice(0, 6).join(", ");
  const out: PlanCourse = { code, name: clean(c.name) || code, groups };
  if (c.faculty) out.faculty = clean(c.faculty);
  if (staff) out.staff = staff;
  const pre = tauPrereq(c.prerequisites);
  if (pre) out.prereq = pre;
  const a = moed("א"), b = moed("ב");
  if (a) out.examA = a;
  if (b) out.examB = b;
  return out;
}

async function cached<T>(key: string, url: string | string[], map: (j: unknown) => T): Promise<T> {
  const hit = await getKV<{ at: number; v: T } | null>(key, null);
  if (hit && Date.now() - hit.at < DAY_MS) return hit.v;
  try {
    const v = map(await fetchJson(url));
    await setKV(key, { at: Date.now(), v });
    return v;
  } catch (e) { if (hit) return hit.v; throw e; }
}

const iso = (s?: string) => { const d = s ? new Date(s) : null; return d && !isNaN(+d) ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : undefined; };
/** The four newest semesters, newest first. */
export const tauSemesters = () => cached<TauSemester[]>("sched.tau.semesters", [`${OURS}/tau/info.json`, `${BASE}/info.json`], (j) => {
  const s = (j as { semesters?: Record<string, { startDate?: string; endDate?: string }> }).semesters ?? {};
  return Object.entries(s).filter(([id]) => isTauSem(id)).sort(([a], [b]) => b.localeCompare(a)).slice(0, 4)
    .map(([id, v]) => ({ id, start: iso(v.startDate), end: iso(v.endDate) }));
});
export const tauCourses = (sem: string) => {
  if (!isTauSem(sem)) return Promise.reject(new Error("bad semester"));
  return cached<PlanCourse[]>(`sched.tau.v1.${sem}`, [`${OURS}/tau/courses-${sem}.json`, `${BASE}/courses-${sem}.json`],
    (j) => Object.entries(j as Record<string, RawCourse>).map(([code, c]) => normalizeTau(code, c)));
};
