/**
 * Ben-Gurion University course offering, from the public data files of the bgu-schedule student project
 * (taken daily from the university's public course file). The browser fetches them from GitHub; nothing is sent.
 * BGU registration: one group of each type (lecture, lab…), and for a group with tutorials, one of its tutorials.
 */
import { getKV, setKV } from "../db/db";
import { parseRange, type Group, type Lesson, type PlanCourse } from "./model";

const BASE = "https://raw.githubusercontent.com/Plan-Schedule/bgu-schedule/main/data";
export const BGU_SOURCE_URL = "https://github.com/Plan-Schedule/bgu-schedule";
const DAY_MS = 86400000;

export interface BguSemester { id: string; label: string; updated?: string }
interface RawMeeting { day: number; start: string; end: string; place?: string }
interface RawGroup { n: number; type: string; lecturer?: string | null; meetings: RawMeeting[]; subs?: RawGroup[] }
interface RawCourse { id: string; name: string; credits?: number; groups: RawGroup[] }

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
  return { code: c.id, name: c.name, points: c.credits || undefined, groups };
}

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

export const bguSemesters = () => cached<BguSemester[]>("sched.bgu.semesters", `${BASE}/semesters.json`, (j) => j as BguSemester[]);
/** The list for search: names and credits only; a course's groups load when it is added. */
export const bguIndex = (sem: string) => cached<PlanCourse[]>(`sched.bgu.idx.${sem}`, `${BASE}/${sem}/index.json`,
  (j) => ((j as { courses: { id: string; name: string; credits?: number }[] }).courses ?? []).map((c) => ({ code: c.id, name: c.name, points: c.credits || undefined, groups: [] })));
export async function bguCourse(sem: string, id: string): Promise<PlanCourse> {
  if (!/^[\d-]{5,15}$/.test(id) || !/^\d{4}-\d$/.test(sem)) throw new Error("bad id");
  const res = await fetch(`${BASE}/${sem}/c/${id}.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return normalizeBgu((await res.json()) as RawCourse);
}
