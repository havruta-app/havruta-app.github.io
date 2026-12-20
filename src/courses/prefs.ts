/**
 * Personal course settings: a short name of your own, and hiding a course from everyday views.
 * Kept in the kv table (so backups carry them) under one key; the original Moodle name is never changed.
 * A synchronous cache, refreshed by useCoursePrefs at the top of the app, lets any component call courseName().
 */
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV, type Course } from "../db/db";

export const PREFS_KEY = "courses.prefs";
/** removed: the course was deleted by the student (its name then), and sync leaves it out. */
export type CoursePref = { alias?: string; hidden?: boolean; removed?: string };
export type CoursePrefs = Record<string, CoursePref>;

let cache: CoursePrefs = {};
export const setPrefsCache = (p: CoursePrefs) => { cache = p ?? {}; };

/** The name to show: the student's own, else Moodle's. */
export function courseName(c: Pick<Course, "id" | "fullname"> | undefined | null, prefs: CoursePrefs = cache): string {
  if (!c) return "";
  return prefs[c.id]?.alias?.trim() || c.fullname;
}
export const isHidden = (id: string, prefs: CoursePrefs = cache) => !!prefs[id]?.hidden || !!prefs[id]?.removed;
export const isRemoved = (id: string, prefs: CoursePrefs = cache) => !!prefs[id]?.removed;
export const visibleCourses = <T extends Pick<Course, "id">>(list: T[], prefs: CoursePrefs = cache) => list.filter((c) => !isHidden(c.id, prefs));

async function update(id: string, change: (p: CoursePref) => CoursePref) {
  const all = { ...(await getKV<CoursePrefs>(PREFS_KEY, {})) };
  const next = change({ ...all[id] });
  if (!next.alias?.trim()) delete next.alias;
  if (!next.hidden) delete next.hidden;
  if (!next.removed) delete next.removed;
  if (Object.keys(next).length) all[id] = next; else delete all[id];
  setPrefsCache(all);
  await setKV(PREFS_KEY, all);
}
export const setAlias = (id: string, alias: string) => update(id, (p) => ({ ...p, alias: alias.trim().slice(0, 80) }));
export const setHidden = (id: string, hidden: boolean) => update(id, (p) => ({ ...p, hidden }));
export const setRemoved = (id: string, name: string | undefined) => update(id, (p) => ({ ...p, removed: name, hidden: false }));
/** Courses the student deleted, for "restore". */
export const removedCourses = (prefs: CoursePrefs = cache) => Object.entries(prefs).filter(([, p]) => p.removed).map(([id, p]) => ({ id, name: p.removed! }));

/** Subscribe once near the root: keeps the cache fresh and re-renders on change. */
export function useCoursePrefs(): CoursePrefs {
  const p = useLiveQuery(() => getKV<CoursePrefs>(PREFS_KEY, {}), []) ?? cache;
  setPrefsCache(p);
  return p;
}
