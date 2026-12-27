/**
 * "Course starter pack": the setup of a course (weights, rules, exam dates, topics, links) for classmates.
 * Never anything personal: no grades, notes, progress or names; staff addresses found in a syllabus stay out too.
 */
import { db, getKV, setKV, type Course } from "../db/db";
import { groupsOf, quotaKey, type QuotaRules } from "../grades/quota";
import type { CourseMeta } from "../grades/calc";
import type { SyllabusState } from "../notes/syllabus";
import { cleanDraft, kindOfPart, termOf, type ExamFound, type QuotaFound } from "../study/syllabusParse";
import { cleanScheme, examWeight, modelKey, type CourseGradeScheme } from "../grades/scheme";
import i18n from "i18next";
import { applySyllabus, schemeKey, type Scheme } from "../study/syllabusApply";
import { cleanLinks, type PackLink, type SharedStarter } from "./payload";

export const linksKey = (courseId: string) => `course.links.${courseId}`;
const localDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA");
const localTime = (ms: number) => new Date(ms).toTimeString().slice(0, 5);

export async function buildStarter(course: Course, inst?: string, now = Date.now()): Promise<SharedStarter> {
  const id = course.id;
  const [scheme, rules, syl, meta, grades, sections, exams, links, saved] = await Promise.all([
    getKV<Scheme | null>(schemeKey(id), null), getKV<QuotaRules>(quotaKey(id), {}), getKV<SyllabusState | null>(`syllabus.${id}`, null),
    getKV<Record<string, CourseMeta>>("grades.meta", {}), db.grades.where("courseId").equals(id).toArray(), db.sections.where("courseId").equals(id).toArray(),
    db.plannerItems.filter((p) => !p.deleted && p.kind === "exam" && p.courseId === id && p.due * 1000 > now).toArray(), getKV<PackLink[]>(linksKey(id), []), getKV<unknown>(modelKey(id), null),
  ]);
  const model = cleanScheme(saved);
  const groups = groupsOf(grades);
  const quotas = Object.entries(rules).flatMap(([key, r]): QuotaFound[] => {
    const kind = key === "mod:assign" ? "homework" : key === "mod:quiz" ? "quiz" : kindOfPart(groups.find((g) => g.key === key)?.name ?? "");
    return kind ? [{ kind, ...r }] : [];
  });
  const dates: ExamFound[] = [];
  // Sittings that say which one they are go first; the rest take the letters left. A midterm quiz is not a sitting.
  const known = (e: (typeof exams)[number]) => (["a", "b", "c"] as const).find((x) => e.id === `syl:${id}:${x}`) ?? termOf(e.title);
  for (const e of exams.filter((x) => known(x) || !["quiz", "midterm"].includes(kindOfPart(x.title) ?? "")).sort((a, b) => Number(!known(a)) - Number(!known(b)) || a.due - b.due)) {
    const term = known(e) ?? (["a", "b", "c"] as const).find((x) => !dates.some((d) => d.term === x));
    if (term && !dates.some((d) => d.term === term)) dates.push({ term, date: localDay(e.due * 1000), ...(e.allDay ? {} : { time: localTime(e.due * 1000) }) });
  }
  if (!dates.length && syl?.examDate && syl.examDate > now) dates.push({ term: "a", date: localDay(syl.examDate) });
  // Topics the student listed; when there are only a few, the course units come first.
  const own = syl?.custom.map((c) => c.title) ?? [], units = sections.filter((s) => s.modules.length).map((s) => s.name);
  const topics = own.length >= 5 ? own : [...new Set([...units, ...own])];
  const d = cleanDraft({ ...(model ? partsOf(model) : { weights: scheme?.weights ?? [], magen: scheme?.magen, minExam: scheme?.minExam }), quotas, exams: dates, topics });
  const { staff: _s, books: _b, ...rest } = d;
  return { v: 1, t: "starter", title: course.fullname.slice(0, 120), course: course.fullname.slice(0, 120), code: course.courseCode?.slice(0, 40), inst: inst?.slice(0, 80), credits: meta[id]?.credits, ...(model?.finalExam.sittingPolicy === "best" ? { policy: "best" as const } : {}), ...rest, links: cleanLinks(links) };
}

/** Weights and rules only: typed grades, sittings and which Moodle item goes where stay on the device. */
const partsOf = (m: CourseGradeScheme) => ({
  weights: [...m.components.map((c) => ({ name: c.label || i18n.t(`scheme.kind.${c.kind}`) || c.kind, kind: c.kind, pct: c.weight, magen: c.rule === "protective" })), { name: i18n.t("scan.kinds.exam") || "Exam", kind: "exam", pct: examWeight(m) }],
  magen: m.components.some((c) => c.rule === "protective"), minExam: m.finalExam.minExamGrade,
});

/** Add a pack to a course. What the student already set (weights, rules, dates, credits) wins; grades are never touched. */
export async function importStarter(p: SharedStarter, courseId: string, examTitle: (term: string) => string, now = Date.now()) {
  const had = cleanScheme(await getKV<unknown>(modelKey(courseId), null));
  const skipped = await applySyllabus(courseId, { weights: p.weights, magen: p.magen, minExam: p.minExam, quotas: p.quotas, exams: p.exams, topics: p.topics, staff: [], books: [], links: [] }, examTitle, now, { keep: true });
  const model = had ? null : cleanScheme(await getKV<unknown>(modelKey(courseId), null));
  if (model && p.policy) await setKV(modelKey(courseId), { ...model, finalExam: { ...model.finalExam, sittingPolicy: p.policy } });
  if (p.credits) {
    await db.transaction("rw", db.kv, async () => {
      const all = await getKV<Record<string, CourseMeta>>("grades.meta", {});
      if (all[courseId]?.credits === undefined) await setKV("grades.meta", { ...all, [courseId]: { ...all[courseId], credits: p.credits } });
    });
  }
  if (p.links.length) await addLinks(courseId, p.links);
  const c = await db.courses.get(courseId);
  if (p.code && c && !c.courseCode && !c.courseKey) await db.courses.update(courseId, { courseCode: p.code });
  return skipped;
}
export async function addLinks(courseId: string, links: PackLink[]) {
  await db.transaction("rw", db.kv, async () => { await setKV(linksKey(courseId), cleanLinks([...(await getKV<PackLink[]>(linksKey(courseId), [])), ...links])); });
}
