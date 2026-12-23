/**
 * Personal course settings: a short name of your own, and hiding a course from everyday views.
 * Kept in the kv table (so backups carry them) under one key; the original Moodle name is never changed.
 * A synchronous cache, refreshed by useCoursePrefs at the top of the app, lets any component call courseName().
 */
import { useLiveQuery } from "dexie-react-hooks";
import { COLORS_AT, COLORS_KEY, db, getKV, setKV, type Course } from "../db/db";
import { notebookUrl } from "./notebook";
import { isTone, type CourseColors, type Tone } from "../components/ui/palette";

export const PREFS_KEY = "courses.prefs";
/** removed: the course was deleted by the student (its name then), and sync leaves it out. */
export type CoursePref = { alias?: string; hidden?: boolean; /** The semester the student put the course in ("2026A"). */ semester?: string; removed?: string; /** The student's own notebook elsewhere (https only), and what to call it. */ externalNotebookUrl?: string; /** Last change (ms): two devices merge course by course. */ at?: number; externalNotebookLabel?: string };
export type CoursePrefs = Record<string, CoursePref>;

let cache: CoursePrefs = {};
export const setPrefsCache = (p: CoursePrefs) => { cache = p ?? {}; };

/** The name to show: the student's own, else Moodle's. */
export function courseName(c: Pick<Course, "id" | "fullname"> | undefined | null, prefs: CoursePrefs = cache): string {
  if (!c) return "";
  return prefs[c.id]?.alias?.trim() || c.fullname;
}
export const isHidden = (id: string, prefs: CoursePrefs = cache) => !!prefs[id]?.hidden || !!prefs[id]?.removed;
export const visibleCourses = <T extends Pick<Course, "id">>(list: T[], prefs: CoursePrefs = cache) => list.filter((c) => !isHidden(c.id, prefs));

async function update(id: string, change: (p: CoursePref) => CoursePref) {
  const all = { ...(await getKV<CoursePrefs>(PREFS_KEY, {})) };
  const next = change({ ...all[id] });
  if (!next.alias?.trim()) delete next.alias;
  if (!next.hidden) delete next.hidden;
  if (!next.removed) delete next.removed;
  if (!next.semester) delete next.semester;
  if (!next.externalNotebookUrl) { delete next.externalNotebookUrl; delete next.externalNotebookLabel; }
  if (!next.externalNotebookLabel) delete next.externalNotebookLabel;
  all[id] = { ...next, at: Date.now() }; // kept even when empty, so clearing a setting reaches the other devices
  setPrefsCache(all);
  await setKV(PREFS_KEY, all);
}
export const setAlias = (id: string, alias: string) => update(id, (p) => ({ ...p, alias: alias.trim().slice(0, 80) }));
export const setNotebook = (id: string, url: string, label: string) => update(id, (p) => ({ ...p, externalNotebookUrl: notebookUrl(url), externalNotebookLabel: label.trim().slice(0, 40) }));
export const setHidden = (id: string, hidden: boolean) => update(id, (p) => ({ ...p, hidden }));
/** Move courses to a semester; null goes back to what was worked out. */
export async function setSemester(ids: string[], semester: string | null) {
  for (const id of ids) {
    await update(id, (p) => ({ ...p, semester: semester ?? undefined }));
    await db.courses.where("id").equals(id).modify((c) => {
      c.autoSemester ??= c.semester ?? "";
      const to = semester ?? c.autoSemester;
      if (to) c.semester = to; else delete c.semester;
    });
  }
}
export const setRemoved = (id: string, name: string | undefined) => update(id, (p) => ({ ...p, removed: name, hidden: false }));
/** The colors the student chose, in one place for every screen. App.tsx reads them into the palette. */
export { COLORS_KEY };
export async function setCourseColor(key: string, tone: Tone | null) {
  const all = { ...(await getKV<CourseColors>(COLORS_KEY, {})) };
  if (tone && isTone(tone)) all[key] = tone; else delete all[key];
  await db.transaction("rw", db.kv, async () => {
    await setKV(COLORS_AT, { ...(await getKV<Record<string, number>>(COLORS_AT, {})), [key]: Date.now() });
    await setKV(COLORS_KEY, all);
  });
}
/** Courses the student deleted, for "restore". */
export const removedCourses = (prefs: CoursePrefs = cache) => Object.entries(prefs).filter(([, p]) => p.removed).map(([id, p]) => ({ id, name: p.removed! }));

/** Subscribe once near the root: keeps the cache fresh and re-renders on change. */
export function useCoursePrefs(): CoursePrefs {
  const p = useLiveQuery(() => getKV<CoursePrefs>(PREFS_KEY, {}), []) ?? cache;
  setPrefsCache(p);
  return p;
}
