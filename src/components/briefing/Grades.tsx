/** The average, the last grades and study hours. */
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Grade } from "../../db/db";
import { courseName, isHidden, useCoursePrefs } from "../../courses/prefs";
import { isDone } from "../../moodle/submission";
import { decodeEntities } from "../../util/text";
import { pct } from "../../grades/calc";
import { AppIcon } from "../ui/AppIcons";
import { useHold } from "../settle";
import { ld } from "../ui/palette";
import { averageChange, averageOf, gradeRows, type ManualCourse } from "../../grades/overview";
import { inDegree } from "../../grades/degrees";
import type { CourseMeta } from "../../grades/calc";
import { useAllQuotaRules } from "../useQuota";
import { useAllModels } from "../useScheme";
import { dayKey } from "../../planner/focus";
import { daysOn, startOfDay, DAY, type Lens, Widget, linkCls, Empty, varsOf } from "./shared";

/** The weighted average as a ring in the spectrum colors; it fills once. */
function Ring({ value, blur }: { value: number | null; blur: string }) {
  const R = 40, C = 2 * Math.PI * R;
  return (
    <div className="gpa relative mx-auto h-24 w-24">
      <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90" aria-hidden>
        <defs><linearGradient id="gpa" x1="1" y1="0" x2="0" y2="1"><stop stopColor="#f5b82e" /><stop offset=".5" style={{ stopColor: ld("#0ea5e9", "#38bdf8") }} /><stop offset="1" style={{ stopColor: ld("#7c4df0", "#a78bfa") }} /></linearGradient></defs>
        <circle cx="48" cy="48" r={R} fill="none" strokeWidth="7" className="stroke-slate-200" />
        {value != null && <circle cx="48" cy="48" r={R} fill="none" stroke="url(#gpa)" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(C * Math.min(100, value)) / 100} ${C}`} className={`ring-in ${blur}`} />}
      </svg>
      <span className={`absolute inset-0 grid place-items-center font-display text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 ${blur}`}>{value == null ? "–" : value.toFixed(1)}</span>
    </div>
  );
}

/** Hours in the focus timer, last seven days, today last. */
function StudyBars() {
  const { t, i18n } = useTranslation();
  const days = useMemo(() => Array.from({ length: 7 }, (_, n) => daysOn(startOfDay(), n - 6, 12)), []);
  const sessions = useLiveQuery(() => db.studySessions.where("start").above(days[0].getTime() - DAY * 500).toArray(), [days]) ?? [];
  const hours = days.map((d) => sessions.filter((x) => dayKey(x.start) === dayKey(d.getTime())).reduce((n, x) => n + x.minutes, 0) / 60);
  const total = hours.reduce((a, b) => a + b, 0), max = Math.max(1, ...hours);
  if (!total) return null;
  const day = (d: Date) => new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { weekday: "narrow" }).format(d);
  const n1 = (h: number) => (h ? h.toFixed(1).replace(/\.0$/, "") : "");
  return (
    <a href="#/focus" className="flex min-w-0 flex-col" aria-label={`${t("brief.studyHours")}: ${t("brief.hoursTotal", { n: n1(total) })}`}>
      <span className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 text-xs"><span className="font-medium text-slate-700">{t("brief.studyHours")}</span><span className="tabular-nums text-slate-500">{t("brief.hoursTotal", { n: n1(total) })}</span></span>
      <span aria-hidden className="grid h-24 flex-1 grid-cols-7 items-stretch gap-1 border-b border-slate-200 pt-1">
        {hours.map((h, n) => (
          <span key={n} className="flex min-w-0 flex-col items-center justify-end gap-1 text-[11px] tabular-nums text-slate-500">
            <span className={n === 6 ? "font-semibold text-slate-900" : ""}>{n1(h)}</span>
            <span className="w-full max-w-6 rounded-t-md bg-slate-200" style={{ background: h ? (n === 6 ? "linear-gradient(#fbbf24, #38bdf8)" : ld("#c9d8f3", "#2b4270")) : undefined, height: `max(3px, calc((100% - 1.4rem) * ${(h / max).toFixed(3)}))` }} />
          </span>
        ))}
      </span>
      <span aria-hidden data-study-days className="mt-1 grid grid-cols-7 gap-1 text-[11px] leading-4 text-slate-500">{days.map((d, n) => <span key={n} className={`min-w-0 text-center ${n === 6 ? "font-bold text-slate-900" : ""}`}>{day(d)}</span>)}</span>
    </a>
  );
}

export const NO_META = {}, NO_MANUAL: ManualCourse[] = [];
export function GradesWidget({ lens }: { lens: Lens }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const rules = useAllQuotaRules(), models = useAllModels();
  const hidden = useLiveQuery(() => getKV<boolean>("grades.hidden", false), []) ?? false;
  const blur = hidden ? "blur-sm select-none" : "";
  const raw = useLiveQuery(async () => {
    const [courses, grades, meta, manual, assignments] = await Promise.all([db.courses.filter((c) => c.role !== "staff").toArray(), db.grades.toArray(),
      getKV<Record<string, CourseMeta>>("grades.meta", NO_META), getKV<ManualCourse[]>("grades.manual", NO_MANUAL), db.assignments.where("duedate").between(1, Date.now() / 1000).toArray()]);
    return { courses, grades, meta, manual, assignments };
  }, []);
  useHold(!raw);
  // More than one degree: the one chosen for the page, and in "all" the one studied now. The tag switches to the next one.
  const { tracks, active } = lens;
  const [peek, setPeek] = useState("");
  const track = tracks.find((d) => d.id === (lens.all ? peek : lens.view)) ?? active, next = track && tracks[(tracks.indexOf(track) + 1) % tracks.length];
  const v = useMemo(() => {
    if (!raw) return null;
    const only = track ? inDegree(raw.courses, tracks, track.id) : raw.courses, manual = track ? inDegree(raw.manual, tracks, track.id) : raw.manual;
    const rows = gradeRows(only, raw.grades, raw.meta, rules, models), byId = new Map(only.map((c) => [c.id, c]));
    const known = raw.assignments.filter((a) => a.submissionStatus && byId.has(a.courseId));
    return {
      avg: averageOf(rows, manual), change: averageChange(rows, manual), byId,
      rate: known.length ? Math.round((known.filter((a) => isDone(a.submissionStatus)).length / known.length) * 100) : null,
      latest: raw.grades.filter((g) => (!track || byId.has(g.courseId)) && g.itemtype !== "course" && g.itemtype !== "category" && g.raw != null && !isHidden(g.courseId, prefs)).sort((a, b) => (b.graded ?? 0) - (a.graded ?? 0)).slice(0, 3),
    };
  }, [raw, rules, models, prefs, track, tracks]);
  const pill = (p: number) => p >= 85 ? "pill-ok" : p >= 60 ? "pill-info" : p >= 55 ? "pill-warn" : "pill-urgent";
  const change = v?.change != null && Math.abs(v.change) >= 0.05 ? v.change : null;
  const changePill = (cls: string) => change != null && <span className={`rounded-full px-3 py-1 text-xs font-medium ${change > 0 ? "pill-ok" : "pill-quiet"} ${blur} ${cls}`}><bdi dir="ltr">{change > 0 ? "+" : "−"}{Math.abs(change).toFixed(1)}</bdi> {t("brief.vsLast")}</span>;
  const stat = (n: ReactNode, label: string, dim = "") => <div className="min-w-0 flex-1 px-1"><div className={`font-semibold tabular-nums text-slate-900 ${dim}`}>{n}</div><div className="text-[11px] leading-tight text-slate-500">{label}</div></div>;
  return (
    <Widget icon="trend" tone="mint" title={t("brief.progress")}
      action={<span className="flex shrink-0 items-center gap-2">
        {changePill("hidden sm:block xl:hidden")}
        <a href="#/grades" className={linkCls}>{t("brief.allGrades")}</a>
      </span>}>
      {!v || (!v.latest.length && v.avg.average == null) ? <Empty icon="trend" text={t("brief.noGrades")} /> : (
        <>
          <div className="gpa-row">
            <div className="flex min-w-0 flex-col justify-center gap-1.5 text-center">
              <div><Ring value={v.avg.average} blur={blur} /><div className="mt-1 text-xs text-slate-500">{t("grades.weightedAvg")}</div>
                {track && next && <button type="button" data-dash-degree onClick={() => { if (lens.all) setPeek(next.id); else void lens.setView(next.id); }} title={t("degrees.next", { name: next.name })} aria-label={`${track.name}. ${t("degrees.next", { name: next.name })}`} className="mx-auto mt-1 inline-flex min-h-8 max-w-full items-center gap-1 rounded-full bg-violet-50 px-2.5 text-xs font-medium text-violet-800"><AppIcon n="cap" /> <span className="truncate">{track.name}</span> <AppIcon n="next" /></button>}{changePill("mx-auto w-fit sm:hidden xl:block")}</div>
              <div className="flex">
                {stat(v.avg.earnedCredits || "–", t("brief.credits"))}
                {v.rate != null && stat(`${v.rate}%`, t("brief.onTime"))}
              </div>
            </div>
            <StudyBars />
          </div>
          {v.latest.length > 0 && (
            <ul className="rows mt-2.5 border-t border-slate-100 pt-1">
              {v.latest.map((g: Grade) => {
                const p = pct(g), c = v.byId.get(g.courseId);
                return (
                  <li key={g.id} style={varsOf(c)}>
                    <a href={`#/course/${encodeURIComponent(g.courseId)}?tab=grades`} className="row -mx-2 flex items-center gap-2.5 px-2 py-1.5 text-sm">
                      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: "var(--course-accent)" }} />
                      <span className="min-w-0 flex-1 truncate text-slate-800">{decodeEntities(g.name)}<span className="ms-1.5 text-xs text-slate-500">· {courseName(c, prefs)}</span></span>
                      {g.isNew && <span className="pill-warn shrink-0 rounded-full px-2 text-[11px] font-semibold">{t("grades.new")}</span>}
                      <span className={`min-w-10 shrink-0 rounded-full px-2.5 py-0.5 text-center text-sm font-semibold tabular-nums ${p == null ? "pill-quiet" : pill(p)} ${blur}`}>{p == null ? "–" : Math.round(p)}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Widget>
  );
}
