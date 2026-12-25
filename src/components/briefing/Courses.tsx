/** The courses, each in its own color, and an exam that is close. */
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { classInWeek, db, getKV, type Course } from "../../db/db";
import { courseName, isHidden, setHidden, useCoursePrefs } from "../../courses/prefs";
import { isDone } from "../../moodle/submission";
import { courseLook } from "../look";
import { toast } from "../fx";
import { QuotaPills } from "../Quota";
import { SemesterFolds } from "../SemesterFolds";
import { AppIcon } from "../ui/AppIcons";
import { useHold } from "../settle";
import type { CourseMeta } from "../../grades/calc";
import { daysOn, startOfDay, linkCls, codeOf, type Lens, useCourseMap, urgency } from "./shared";
import { toMin, hm } from "./Agenda";
import { NO_META } from "./Grades";

export function CoursesStrip({ courses }: { courses: Course[] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const prefs = useCoursePrefs();
  const ids = courses.map((c) => c.id).join();
  const read = useLiveQuery(async () => {
    const [{ findRecordings }, slots, meta] = await Promise.all([import("../../moodle/recordings"), db.classes.toArray(), getKV<Record<string, CourseMeta>>("grades.meta", NO_META)]);
    const out: Record<string, { recs: number; pct: number | null; done: number; all: number; credits?: number; next: string }> = {};
    const now = new Date(), nowMin = toMin(hm(now));
    for (const c of courses) {
      const [block, sections, work] = await Promise.all([getKV<{ links: unknown[]; hasBlock: boolean } | null>(`recBlocks.${c.id}`, null), db.sections.where("courseId").equals(c.id).toArray(), db.assignments.where("courseId").equals(c.id).toArray()]);
      const known = c.role === "staff" ? [] : work.filter((a) => a.submissionStatus), done = known.filter((a) => isDone(a.submissionStatus)).length;
      // the next class this week, today's if it hasn't started
      let next = "";
      for (let n = 0; n < 7 && !next; n++) {
        const day = daysOn(startOfDay(now), n, 3);
        const slot = slots.filter((x) => !x.deleted && x.courseId === c.id && x.day === day.getDay() && classInWeek(x, day) && (n > 0 || toMin(x.start) > nowMin)).sort((a, b) => toMin(a.start) - toMin(b.start))[0];
        if (slot) next = `${t(`cal.kinds.${slot.kind}`)} · ${n === 0 ? t("brief.today") : n === 1 ? t("brief.tomorrow") : new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "long" }).format(day)} ${slot.start}`;
      }
      out[c.id] = { recs: findRecordings(sections).length + (block?.links.length ?? 0) + (block?.hasBlock ? 1 : 0), done, all: known.length, pct: known.length ? Math.round((done / known.length) * 100) : null, credits: meta[c.id]?.credits, next };
    }
    return out;
  }, [ids, lang]), info = read ?? {};
  useHold(!read);
  if (!courses.length) return null;
  const quick = "rounded-lg p-1.5 text-sm text-slate-500 transition hover:bg-slate-100 hover:text-brand-700";
  return (
    <section data-dash-courses className="space-y-2">
      <div className="flex items-center gap-2 px-1">
        <h2 className="flex-1 text-base font-bold text-slate-900">{t("brief.myCourses")}</h2>
        <a href="#/courses" className={linkCls}>{t("brief.allCourses")}</a>
      </div>
      <SemesterFolds place="today" courses={courses}>{(list) => <ul className="card rows rounded-2xl bg-white px-4 py-1 shadow-sm">
        {list.map((c) => {
          const base = `#/course/${encodeURIComponent(c.id)}`, x = info[c.id];
          return (
            <li key={c.id} style={courseLook(c).vars} className="row relative -mx-2 flex min-h-12 items-center gap-2 rounded-xl px-2">
              <a href={base} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 py-1.5">
                <span aria-hidden className="h-9 w-1 shrink-0 rounded-full" style={{ background: "var(--course-accent)" }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{courseName(c, prefs)}</span>
                  <span className="block truncate text-xs text-slate-500">{x?.next || codeOf(c) || t("local.badge")}</span>
                </span>
                <span className="empty:hidden max-sm:hidden xl:hidden"><QuotaPills courseId={c.id} compact /></span>
                {x?.pct != null && (
                  <span className="flex shrink-0 items-center gap-2" title={t("brief.handedIn", { done: x.done, count: x.all })}>
                    <span className="sr-only">{t("brief.handedIn", { done: x.done, count: x.all })}</span>
                    <span aria-hidden className="h-1 w-12 overflow-hidden rounded-full bg-slate-200 sm:w-24 xl:w-12"><span className="block h-full rounded-full bg-[var(--course-accent)]" style={{ width: `${x.pct}%` }} /></span>
                    <span aria-hidden className="w-9 text-end text-xs text-slate-600">{x.pct}%</span>
                  </span>
                )}
              </a>
              <span className="course-quick">
                {!c.id.startsWith("local:") && <a href={`${base}?tab=materials`} className={quick} title={t("course.materials")} aria-label={t("course.materials")}><AppIcon n="folderOpen" /></a>}
                {!!x?.recs && <a href={`${base}?tab=recordings`} className={quick} title={t("rec.tab")} aria-label={t("rec.tab")}><AppIcon n="video" /></a>}
                {!c.id.startsWith("local:") && <a href={`${base}?tab=forums`} className={quick} title={t("forums.tab")} aria-label={t("forums.tab")}><AppIcon n="megaphone" /></a>}
                <button type="button" className={quick} title={t("brief.hideCourse")} aria-label={`${t("brief.hideCourse")}: ${courseName(c, prefs)}`}
                  onClick={async () => { await setHidden(c.id, true); toast(t("brief.courseHidden"), 4000, { label: t("dnd.undo"), run: () => void setHidden(c.id, false) }); }}><AppIcon n="eyeOff" /></button>
              </span>
              <span aria-hidden className="shrink-0 text-slate-400"><AppIcon n="next" /></span>
            </li>
          );
        })}
      </ul>}</SemesterFolds>
    </section>
  );
}

/** An exam today or tomorrow outranks everything else on this screen. */
export function ExamStrip({ sees }: { sees: Lens["sees"] }) {
  const { t } = useTranslation(), prefs = useCoursePrefs(), courses = useCourseMap();
  const found = useLiveQuery(async () => {
    const from = startOfDay().getTime() / 1000;
    return (await db.plannerItems.where("due").between(from, daysOn(startOfDay(), 2).getTime() / 1000).toArray()).filter((p) => p.kind === "exam" && !p.deleted && p.status !== "done").sort((a, b) => a.due - b.due);
  }, []), list = found ?? [];
  useHold(!found);
  const x = list.find((p) => !p.courseId || (sees(p.courseId) && !isHidden(p.courseId, prefs)));
  if (!x) return null;
  const c = x.courseId ? courses.get(x.courseId) : undefined, u = urgency(x.due);
  return (
    <section data-exam-strip className="flex items-center gap-x-3 rounded-2xl bg-amber-50 px-3.5 py-1.5 ring-1 ring-amber-200">
      <span className="font-display text-base sm:text-lg font-bold text-amber-900">{t(u.key === "today" ? "brief.today" : "brief.tomorrow")}</span>
      <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-2"><span className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">{x.title}</span>{c && courseName(c, prefs) !== x.title && <span className="block truncate text-xs text-slate-600">{courseName(c, prefs)}</span>}</span>
      <a href={c ? `#/course/${encodeURIComponent(c.id)}?tab=examhub` : "#/calendar"} className="inline-flex min-h-10 items-center rounded-xl bg-navy px-3.5 text-sm font-semibold text-white md:min-h-9">{t("brief.review")}</a>
    </section>
  );
}
