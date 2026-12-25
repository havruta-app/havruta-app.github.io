/** All grade rows and the weighted average, shared by the Grades page and the dashboard. Pure. */
import type { Course, Grade } from "../db/db";
import { courseFinal, transcript, trendBySemester, type Category, type CourseMeta } from "./calc";
import type { QuotaRules } from "./quota";
import { finalOf, type CourseGradeScheme } from "./scheme";

export interface ManualCourse { id: string; name: string; credits: number; grade: number | null; semester: string; category?: Category; degreeId?: string }

export function gradeRows(courses: Course[], grades: Grade[], meta: Record<string, CourseMeta>, rules: Record<string, QuotaRules>, models: Record<string, CourseGradeScheme> = {}) {
  return courses.map((c) => {
    const items = grades.filter((g) => g.courseId === c.id);
    const m = meta[c.id] ?? {}, { st, res, modelled, grade, sittings } = finalOf(m, items, rules[c.id], models[c.id]);
    const moodle = st.shown; // not Moodle's total while items are ungraded: some sites count them as 0
    return { c, st, m, moodle, res, modelled, model: models[c.id], grade, sittings, final: res.grade, isNew: items.some((g) => g.isNew), hasItems: items.length > 0 };
  });
}

const finals = (rows: ReturnType<typeof gradeRows>, manual: ManualCourse[]) => [
  ...rows.map((r) => ({ semester: r.c.semester, final: r.res, credits: r.m.credits ?? 0 })),
  ...manual.map((m) => ({ semester: m.semester, final: courseFinal({ manual: m.grade }, null), credits: m.credits })),
];
export const averageOf = (rows: ReturnType<typeof gradeRows>, manual: ManualCourse[]) => transcript(finals(rows, manual));
/** How much the overall average moved since the previous semester, or null when there is nothing to compare. */
export function averageChange(rows: ReturnType<typeof gradeRows>, manual: ManualCourse[]): number | null {
  const p = trendBySemester(finals(rows, manual)), last = p.at(-1), prev = p.at(-2);
  return last?.cumulative != null && prev?.cumulative != null ? last.cumulative - prev.cumulative : null;
}
