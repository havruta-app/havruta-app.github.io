/**
 * "Exam hub" tab of a course: everything for the next exam on one screen.
 * Countdown to the next exams (from the calendar and the syllabus), the grade the student needs,
 * and one-tap launchers for the cheat sheet, flashcards (and cram mode), past exams, recordings and
 * syllabus progress. Reads only what is already on this device.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV } from "../db/db";
import { effectiveWeights, isLeaf, needOnExam, pct, standing } from "../grades/calc";
import { readiness, topicsFrom, type SyllabusState } from "../notes/syllabus";
import { findRecordings } from "../moodle/recordings";
import { useQuotaRules } from "./useQuota";
import { PostExam } from "./Appeal";
import { Card } from "./ui";
import { AskButton } from "../chat/AskButton";
import { AppIcon } from "./ui/AppIcons";

const HOUR = 3_600_000, DAY = 24 * HOUR;

export function untilParts(ms: number, now = Date.now()): { days: number; hours: number } | null {
  const d = ms - now;
  if (d <= 0) return null;
  return { days: Math.floor(d / DAY), hours: Math.floor((d % DAY) / HOUR) };
}

export default function ExamHub({ courseId, onTab }: { courseId: string; onTab: (tab: string, extra?: string) => void }) {
  const { t, i18n } = useTranslation();
  // The countdown ticks once a minute while the tab is open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(id); }, []);
  const exams = useLiveQuery(() => db.plannerItems.filter((p) => !p.deleted && p.kind === "exam" && p.courseId === courseId && p.due * 1000 > now - HOUR).toArray(), [courseId]) ?? [];
  const grades = useLiveQuery(() => db.grades.where("courseId").equals(courseId).toArray(), [courseId]) ?? [];
  const cards = useLiveQuery(() => db.flashcards.where("courseId").equals(courseId).toArray(), [courseId]) ?? [];
  const sections = useLiveQuery(() => db.sections.where("courseId").equals(courseId).toArray(), [courseId]) ?? [];
  const pinned = useLiveQuery(() => db.notes.where("courseId").equals(courseId).filter((n) => !n.deleted).count(), [courseId]) ?? 0;
  const rules = useQuotaRules(courseId);
  const [syl, setSyl] = useState<SyllabusState | null>(null);
  const [calc, setCalc] = useState<{ target?: number; magen?: boolean; manualWeight?: number; minExam?: number } | null>(null);
  useEffect(() => {
    void getKV<SyllabusState | null>(`syllabus.${courseId}`, null).then(setSyl);
    void getKV<typeof calc>(`grades.calc.${courseId}`, null).then(setCalc);
  }, [courseId]);

  // The next exams: calendar items first, else the exam date set in the syllabus.
  const upcoming = useMemo(() => {
    const list = exams.map((e) => ({ id: e.id, title: e.title, at: e.due * 1000 })).sort((a, b) => a.at - b.at);
    if (!list.length && syl?.examDate && syl.examDate > now) list.push({ id: "syllabus", title: t("examHub.examDay"), at: syl.examDate });
    return list.slice(0, 2);
  }, [exams, syl, now, t]);

  const need = useMemo(() => {
    if (!grades.length) return null;
    const w = effectiveWeights(grades);
    const cand = grades.filter((g) => isLeaf(g) && pct(g) === null && (w.get(g.itemId) ?? 0) > 0).sort((a, b) => (w.get(b.itemId) ?? 0) - (w.get(a.itemId) ?? 0))[0];
    const st = standing(grades, rules);
    const target = calc?.target ?? 55;
    const r = needOnExam({ items: grades, examItemId: cand?.itemId, examWeight: cand ? undefined : (calc?.manualWeight ?? 60) / 100, target, assumeOthers: Math.round(st.soFar ?? 80), magen: calc?.magen, minExam: calc?.minExam, rules });
    return r && { ...r, target };
  }, [grades, calc, rules]);

  const due = cards.filter((c) => c.due <= now).length;
  const recordings = useMemo(() => findRecordings(sections).length, [sections]);
  const ready = useMemo(() => (syl ? readiness(topicsFrom(sections, syl), syl, { examOnly: Object.values(syl.items).some((x) => x.exam) }) : null), [sections, syl]);
  const fmt = new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const tile = "flex min-h-24 flex-col items-start gap-1 rounded-2xl border border-slate-200 bg-white p-4 text-start shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-brand-600";

  return (
    <div data-tour="exam-hub" className="space-y-4">
      <Card className="space-y-3">
        <div className="flex items-center gap-2"><h2 className="min-w-0 flex-1 font-semibold"><AppIcon n="hourglass" /> {t("examHub.countdown")}</h2><AskButton place="exam" courseId={courseId} /></div>
        {upcoming.length === 0 ? (
          <p className="text-sm text-slate-600">{t("examHub.noExam")}{" "}
            <a className="text-brand-700 underline" href="#/schedule">{t("examHub.importExams")}</a>{" · "}
            <a className="text-brand-700 underline" href="#/calendar?quickAdd=1">{t("examHub.addExam")}</a>
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {upcoming.map((e, i) => {
              const p = untilParts(e.at, now);
              return (
                <div key={e.id} className={`rounded-xl p-3 ${i === 0 ? "bg-brand-50" : "bg-slate-50"}`}>
                  <div className="truncate text-sm font-medium">{e.title}</div>
                  <div className="text-xs text-slate-600">{fmt.format(e.at)}</div>
                  <div className="mt-1 text-2xl font-bold text-brand-800">
                    {p ? t("examHub.left", { days: p.days, hours: p.hours }) : t("examHub.now")}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <PostExam courseId={courseId} />

      <Card className="space-y-2">
        <h2 className="font-semibold"><AppIcon n="target" /> {t("examHub.need")}</h2>
        {!need ? <p className="text-sm text-slate-600">{t("examHub.noGrades")}</p> : (
          <p className="text-sm">
            {need.status === "done" ? t("examHub.needDone", { target: need.target })
              : need.status === "impossible" ? t("examHub.needImpossible", { target: need.target })
              : <span>{t("examHub.needOk", { target: need.target })} <b className="text-lg text-brand-800">{Math.ceil(need.required)}</b>{need.byMinExam ? ` (${t("examHub.minExam")})` : ""}</span>}
          </p>
        )}
        <button type="button" className="text-sm text-brand-700 underline" onClick={() => onTab("grades")}>{t("examHub.fullCalc")}</button>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <button type="button" className={tile} onClick={() => onTab("notes", "sheet=1")}>
          <span className="text-2xl" aria-hidden><AppIcon n="printer" /></span><span className="font-semibold">{t("examHub.sheet")}</span>
          <span className="text-xs text-slate-600">{t("examHub.sheetSub", { count: pinned })}</span>
        </button>
        <button type="button" className={tile} onClick={() => onTab("study")}>
          <span className="text-2xl" aria-hidden><AppIcon n="layers" /></span><span className="font-semibold">{t("examHub.cards")}</span>
          <span className="text-xs text-slate-600">{cards.length ? t("examHub.cardsSub", { due, count: cards.length }) : t("examHub.cardsNone")}</span>
        </button>
        <button type="button" className={tile} onClick={() => onTab("exams")}>
          <span className="text-2xl" aria-hidden><AppIcon n="layers" /></span><span className="font-semibold">{t("course.exams")}</span>
          <span className="text-xs text-slate-600">{t("examHub.examsSub")}</span>
        </button>
        {recordings > 0 && (
          <button type="button" className={tile} onClick={() => onTab("recordings")}>
            <span className="text-2xl" aria-hidden><AppIcon n="video" /></span><span className="font-semibold">{t("rec.tab")}</span>
            <span className="text-xs text-slate-600">{t("examHub.recSub", { count: recordings })}</span>
          </button>
        )}
        <button type="button" className={tile} onClick={() => onTab("notes", "view=syllabus")}>
          <span className="text-2xl" aria-hidden><AppIcon n="compass" /></span><span className="font-semibold">{t("examHub.syllabus")}</span>
          {ready && ready.total > 0 ? (
            <span className="w-full">
              <span className="block text-xs text-slate-600">{t("examHub.syllabusSub", { done: ready.done, total: ready.total })}</span>
              <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={ready.pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("examHub.syllabus")}>
                <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${ready.pct}%` }} />
              </span>
            </span>
          ) : <span className="text-xs text-slate-600">{t("examHub.syllabusNone")}</span>}
        </button>
      </div>
    </div>
  );
}
