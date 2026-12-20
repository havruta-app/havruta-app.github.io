/**
 * Ben-Gurion University course offering: Havruta's own weekly copy of the university's public course search
 * (tools/fetch-bgu.mjs); the bgu-schedule student project's files are the fallback. The browser fetches them from GitHub; nothing is sent.
 * BGU registration: one group of each type (lecture, lab…), and for a group with tutorials, one of its tutorials.
 */
import { fetchJson, OURS } from "./source";
import { getKV, setKV } from "../db/db";
import { parseRange, type Group, type Lesson, type PlanCourse } from "./model";

const BASE = "https://raw.githubusercontent.com/Plan-Schedule/bgu-schedule/main/data";
export const BGU_SOURCE_URL = "https://github.com/Plan-Schedule/bgu-schedule";
const DAY_MS = 86400000;

export interface BguSemester { id: string; label: string; updated?: string }
interface RawMeeting { day: number; start: string; end: string; place?: string }
interface RawGroup { n: number; type: string; lecturer?: string | null; meetings: RawMeeting[]; subs?: RawGroup[] }
interface RawCourse { id: string; name: string; credits?: number | null; groups: RawGroup[]; exams?: { A?: string; B?: string }; prereq?: string; dept?: string; summary?: string }

const clean = (s: string) => String(s ?? "").replace(/\s+/g, " ").trim();
const lessonsOf = (g: RawGroup): Lesson[] => g.meetings.flatMap((m) => {
  const t = parseRange(`${m.start} - ${m.end}`);
  if (!t || m.day < 1 || m.day > 7) return [];
  const l: Lesson = { type: clean(g.type), day: m.day - 1, start: t[0], end: t[1] };
  if (m.place) l.where = m.place;
  if (g.lecturer) l.who = g.lecturer;
  return [l];
});
function byType<T extends { type: string }>(xs: T[]): T[][] {
  const m = new Map<string, T[]>(); for (const x of xs) { const k = clean(x.type); m.set(k, [...(m.get(k) ?? []), x]); } return [...m.values()];
}
function cartesian<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>((acc, l) => acc.flatMap((a) => l.map((x) => [...a, x])), [[]]);
}
/** Keep groups with hours when some have them (groups with no hours are usually placeholders). */
const timed = <T extends { meetings: RawMeeting[] }>(l: T[]) => { const x = l.filter((g) => g.meetings.length); return x.length ? x : l; };

/** Every registration the university would accept, as one group each ("1+11" = lecture 1 with tutorial 11). */
export function normalizeBgu(c: RawCourse, cap = 400): PlanCourse {
  const groups: Group[] = [];
  for (const prim of cartesian(byType(c.groups).map(timed))) {
    const subLists = prim.flatMap((p) => byType(p.subs ?? []).map(timed));
    for (const subs of cartesian(subLists)) {
      if (groups.length >= cap) break;
      const picks = [...prim, ...subs];
      groups.push({ id: picks.map((g) => g.n).join("+"), lessons: picks.flatMap(lessonsOf) });
    }
  }
  const out: PlanCourse = { code: c.id, name: c.name, points: c.credits || undefined, groups };
  // extra details from Havruta's own collector (tools/fetch-bgu.mjs)
  if (c.exams?.A) out.examA = c.exams.A;
  if (c.exams?.B) out.examB = c.exams.B;
  if (c.prereq) out.prereq = c.prereq;
  if (c.dept) out.faculty = c.dept;
  if (c.summary) out.syllabus = c.summary.slice(0, 700);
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

export const bguSemesters = () => cached<BguSemester[]>("sched.bgu.semesters", [`${OURS}/bgu/semesters.json`, `${BASE}/semesters.json`], (j) => j as BguSemester[]);
/** The list for search: names and credits only; a course's groups load when it is added. */
export const bguIndex = (sem: string) => cached<PlanCourse[]>(`sched.bgu.idx.${sem}`, [`${OURS}/bgu/${sem}/index.json`, `${BASE}/${sem}/index.json`],
  (j) => ((j as { courses: { id: string; name: string; credits?: number }[] }).courses ?? []).map((c) => ({ code: c.id, name: c.name, points: c.credits || undefined, groups: [] })));
export async function bguCourse(sem: string, id: string): Promise<PlanCourse> {
  if (!/^[\d-]{5,15}$/.test(id) || !/^\d{4}-\d$/.test(sem)) throw new Error("bad id");
  return normalizeBgu((await fetchJson([`${OURS}/bgu/${sem}/c/${id}.json`, `${BASE}/${sem}/c/${id}.json`])) as RawCourse);
}
