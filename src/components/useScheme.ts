import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Grade } from "../db/db";
import type { CourseMeta } from "../grades/calc";
import { cleanScheme, modelKey, suggest, type CourseGradeScheme, type SyllabusWeights } from "../grades/scheme";
import { schemeKey } from "../study/schemeKey";

/** Every course's structure at once (averages). Only what the student set: a suggestion never moves the average. */
export const allModels = async (): Promise<Record<string, CourseGradeScheme>> =>
  Object.fromEntries((await db.kv.where("key").startsWith(modelKey("")).toArray()).flatMap((r) => { const m = cleanScheme(r.value); return m ? [[r.key.slice(modelKey("").length), m]] : []; }));
export const useAllModels = () => useLiveQuery(allModels, []) ?? NONE;
const NONE: Record<string, CourseGradeScheme> = {};

export async function loadScheme(courseId: string, items: Grade[]): Promise<{ model: CourseGradeScheme; saved: boolean }> {
  const saved = cleanScheme(await getKV<unknown>(modelKey(courseId), null));
  if (saved) return { model: saved, saved: true };
  const [syllabus, calc, meta] = await Promise.all([getKV<SyllabusWeights | null>(schemeKey(courseId), null), getKV<{ manualWeight?: number; magen?: boolean; minExam?: number } | null>(`grades.calc.${courseId}`, null), getKV<Record<string, CourseMeta>>("grades.meta", {})]);
  return { model: suggest({ items, syllabus, calc, meta: meta[courseId] }), saved: false };
}
export const useScheme = (courseId: string) => useLiveQuery(async () => loadScheme(courseId, await db.grades.where("courseId").equals(courseId).toArray()), [courseId]);
/** Reads the latest first, so two quick changes both stay. The first change saves the suggestion with it. */
export const updateScheme = (courseId: string, change: (s: CourseGradeScheme) => CourseGradeScheme) => db.transaction("rw", db.kv, db.grades, async () => {
  const { model } = await loadScheme(courseId, await db.grades.where("courseId").equals(courseId).toArray());
  await setKV(modelKey(courseId), change(model));
});
