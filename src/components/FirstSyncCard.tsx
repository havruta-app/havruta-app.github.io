/** After the first real sync: what came in, in numbers, and three things worth doing next. Closed once, for good. */
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Course } from "../db/db";
import { closeFirstSync, firstStats } from "../moodle/firstSync";
import { timeLeftText, upcoming } from "../reminders";
import { averageOf, gradeRows, type ManualCourse } from "../grades/overview";
import type { CourseMeta } from "../grades/calc";
import { useAllQuotaRules } from "./useQuota";
import { useAllModels } from "./useScheme";
import { useHold } from "./settle";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const PhoneCalendarDialog = lazy(() => import("./PhoneCalendarDialog"));
const chip = "inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 hover:border-brand-400";

export default function FirstSyncCard({ courses }: { courses: Course[] }) {
  const { t, i18n } = useTranslation();
  const [calendar, setCalendar] = useState(false);
  const rules = useAllQuotaRules(), models = useAllModels();
  const learning = courses.filter((c) => c.role !== "staff");
  const ids = courses.map((c) => c.id).join();
  const got = useLiveQuery(async () => {
    const [due, grades, meta, manual, hidden] = await Promise.all([upcoming(21), db.grades.toArray(), getKV<Record<string, CourseMeta>>("grades.meta", {}), getKV<ManualCourse[]>("grades.manual", []), getKV<boolean>("grades.hidden", false)]);
    return { due: due.filter((d) => !d.personal), grades, meta, manual, hidden };
  }, [ids]);
  useHold(!got);
  if (!got) return null;
  const average = got.hidden ? null : averageOf(gradeRows(learning, got.grades, got.meta, rules, models), got.manual).average;
  const stats = firstStats({ courses: courses.length, due: got.due, average });
  if (!stats.length) return null;
  return (
    <section data-first-sync aria-labelledby="first-sync" className="card animate-fade-up rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <IconBadge n="checkCircle" tone="mint" size={40} />
        <div className="min-w-0 flex-1">
          <h2 id="first-sync" className="font-bold text-slate-900">{t("firstSync.title")}</h2>
          <ul className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-slate-700">
            {stats.map((s) => (
              <li key={s.k} data-stat={s.k} className="min-w-0 max-w-full break-words">
                {s.k === "courses" ? t("firstSync.courses", { count: s.count }) : s.k === "average" ? t("firstSync.average", { n: s.n.toFixed(1) })
                  : <>{t("firstSync.due", { count: s.count })} <span className="text-slate-500">({t("firstSync.next")} <bdi>{s.name}</bdi>, {timeLeftText(s.at - Date.now() / 1000, i18n.language)})</span></>}
              </li>
            ))}
          </ul>
        </div>
        <button type="button" onClick={() => void closeFirstSync()} className="-me-1 -mt-1 inline-flex min-h-11 shrink-0 items-center rounded-lg px-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 md:min-h-9">{t("common.close")}</button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => setCalendar(true)} className={chip}><AppIcon n="calendar" /> {t("firstSync.calendar")}</button>
        <a href="#/courses" className={chip}><AppIcon n="download" /> {t("firstSync.files")}</a>
        {learning.length > 0 && <a href="#/grades" className={chip}><AppIcon n="cap" /> {t("firstSync.degree")}</a>}
      </div>
      {calendar && <Suspense fallback={null}><PhoneCalendarDialog onClose={() => setCalendar(false)} /></Suspense>}
    </section>
  );
}
