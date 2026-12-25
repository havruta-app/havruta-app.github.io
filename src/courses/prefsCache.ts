/** The small part of the course settings that the app's shell needs at start; everything else is in prefs.ts. */
import { useLiveQuery } from "dexie-react-hooks";
import { getKV } from "../db/db";

export const PREFS_KEY = "courses.prefs";
/** removed: the course was deleted by the student (its name then), and sync leaves it out. */
export type CoursePref = { alias?: string; hidden?: boolean; /** The semester the student put the course in ("2026A"). */ semester?: string; removed?: string; /** The student's own notebook elsewhere (https only), and what to call it. */ externalNotebookUrl?: string; /** Last change (ms): two devices merge course by course. */ at?: number; externalNotebookLabel?: string };
export type CoursePrefs = Record<string, CoursePref>;

let cache: CoursePrefs = {}, all: { fullname: string; semester?: string }[] = [];
export const cached = () => cache;
export const setPrefsCache = (p: CoursePrefs) => { cache = p ?? {}; };
/** All courses, whenever they change (App.tsx). */
export const setNames = (courses: typeof all) => { all = courses; };
export const allCourses = () => all;

/** Subscribe once near the root: keeps the cache fresh and re-renders on change. */
export function useCoursePrefs(): CoursePrefs {
  const p = useLiveQuery(() => getKV<CoursePrefs>(PREFS_KEY, {}), []) ?? cache;
  setPrefsCache(p);
  return p;
}
