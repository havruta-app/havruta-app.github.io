import { useModulesOff } from "../modules";
import { courseName } from "../courses/prefs";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { PRESETS, heatmap, level, minutesByCourse, streak } from "../planner/focus";
import { Button, Card, Field, Input, Select, PageTitle } from "../components/ui";
import { MUTE_KEY, mmss, pauseFocus, resumeFocus, setFocusCourse, startFocus, stopFocus, useFocusRun } from "../planner/focusRun";
import { AppIcon } from "../components/ui/AppIcons";

export function FocusPage() {
  const off = useModulesOff();
  const { t, i18n } = useTranslation();
  const blockId = new URLSearchParams(location.hash.split("?")[1]).get("block") ?? undefined;
  const block = useLiveQuery(() => (blockId ? db.studyBlocks.get(blockId) : undefined), [blockId]);
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.studySessions.where("start").above(Date.now() - 91 * 86400e3).toArray(), []) ?? [];
  const [courseId, setCourseId] = useState("");
  const [preset, setPreset] = useState<string>(() => { const p = new URLSearchParams(location.hash.split("?")[1]).get("preset"); return p && PRESETS.some((x) => x.id === p) ? p : "50"; });
  const [custom, setCustom] = useState({ work: 40, rest: 8 });
  const { run, left: runLeft } = useFocusRun();
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTE_KEY) === "1");

  useEffect(() => { if (block?.courseId) setCourseId(block.courseId); }, [block?.courseId]);
  useEffect(() => { if (run) setCourseId(run.courseId ?? ""); }, [run?.startedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = PRESETS.find((x) => x.id === preset);
  const workMin = p ? p.work : Math.max(1, custom.work);
  const restMin = p ? p.rest : Math.max(1, custom.rest);
  const left = run ? runLeft : workMin * 60_000;
  const start = () => startFocus({ workMin, restMin, courseId: courseId || undefined, blockId });
  const pause = () => pauseFocus();
  const resume = () => resumeFocus();
  const stop = () => stopFocus();
  const pickCourse = (id: string) => { setCourseId(id); setFocusCourse(id); };

  const [mm, ss] = mmss(left).split(":");
  const total = (run?.phase === "rest" ? run.restMin : run?.workMin ?? workMin) * 60_000;
  const frac = Math.min(1, 1 - left / total);
  const R = 88, C = 2 * Math.PI * R;

  const days = heatmap(sessions, 91);
  const weekFrom = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay()); return d.getTime(); })();
  const week = minutesByCourse(sessions, weekFrom, Date.now() + 1);
  const name = (id: string) => (id ? courseName(courses.find((c) => c.id === id)) || "?" : t("focus.general"));
  const fmtH = (m: number) => (m >= 60 ? t("focus.hm", { h: Math.floor(m / 60), m: m % 60 }) : t("focus.m", { count: m }));
  const cells = ["bg-slate-100", "bg-emerald-200", "bg-emerald-400", "bg-emerald-600", "bg-emerald-800"];

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageTitle n="timer" tone="slate">{t("focus.title")}</PageTitle>
      {!off.includes("hours") && <a href="#/hours" className="inline-block text-sm text-brand-700 hover:underline"><AppIcon n="users" /> {t("hours.focusLink")}</a>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_260px]">
        <Card className="flex flex-col items-center gap-4">
          {block && <p className="text-sm text-violet-800"><AppIcon n="book" /> {block.title}</p>}
          <div className="relative h-52 w-52">
            <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90" aria-hidden>
              <circle cx="100" cy="100" r={R} className="fill-none stroke-slate-100" strokeWidth="12" />
              <circle cx="100" cy="100" r={R} className={`fill-none ${run?.phase === "rest" ? "stroke-emerald-500" : "stroke-brand-600"} transition-[stroke-dashoffset] duration-500`} strokeWidth="12" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xs text-slate-500">{run ? t(`focus.phase.${run.phase}`) : t("focus.ready")}</span>
              <span className="text-5xl font-extrabold tabular-nums" dir="ltr" role="timer" aria-live="off">{mm}:{ss}</span>
            </div>
          </div>
          <p className="sr-only" aria-live="polite">{run ? t(`focus.phase.${run.phase}`) : ""}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {!run && <Button onClick={start}><AppIcon n="play" /> {t("focus.start")}</Button>}
            {run?.endsAt && <Button variant="subtle" onClick={pause}><AppIcon n="pause" /> {t("focus.pause")}</Button>}
            {run && !run.endsAt && <Button onClick={resume}><AppIcon n="play" /> {t("focus.resume")}</Button>}
            {run && <Button variant="ghost" onClick={() => void stop()}><AppIcon n="stop" /> {t("focus.stop")}</Button>}
            <Button variant="ghost" aria-pressed={muted} onClick={() => { const m = !muted; setMuted(m); localStorage.setItem(MUTE_KEY, m ? "1" : "0"); }}>{muted ? <AppIcon n="volumeOff" /> : <AppIcon n="bell" />} <span className="sr-only">{t("focus.mute")}</span></Button>
          </div>
          {!run && typeof Notification !== "undefined" && Notification.permission === "default" && (
            <button type="button" className="text-xs text-brand-700 underline" onClick={() => void Notification.requestPermission()}>{t("focus.allowNotify")}</button>
          )}
        </Card>
        <Card className="space-y-3">
          <Field label={t("focus.mode")}>
            <Select value={preset} disabled={!!run} onChange={(e) => setPreset(e.target.value)}>
              {PRESETS.map((x) => <option key={x.id} value={x.id}>{t("focus.preset", { work: x.work, rest: x.rest })}</option>)}
              <option value="custom">{t("focus.custom")}</option>
            </Select>
          </Field>
          {preset === "custom" && (
            <div className="grid grid-cols-2 gap-2">
              <Field label={t("focus.work")}><Input type="number" min={1} max={180} disabled={!!run} value={custom.work} onChange={(e) => setCustom({ ...custom, work: Number(e.target.value) || 1 })} /></Field>
              <Field label={t("focus.rest")}><Input type="number" min={1} max={60} disabled={!!run} value={custom.rest} onChange={(e) => setCustom({ ...custom, rest: Number(e.target.value) || 1 })} /></Field>
            </div>
          )}
          <Field label={t("focus.course")}>
            <Select value={courseId} onChange={(e) => pickCourse(e.target.value)}>
              <option value="">{t("focus.general")}</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{courseName(c)}</option>)}
            </Select>
          </Field>
        </Card>
      </div>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="font-semibold"><AppIcon n="flame" /> {t("focus.streak", { count: streak(sessions) })}</h2>
          <span className="text-xs text-slate-500"><AppIcon n="lock" /> {t("focus.private")}</span>
        </div>
        <div className="overflow-x-auto">
          <div className="grid w-max grid-flow-col grid-rows-7 gap-1" dir="ltr" role="img" aria-label={t("focus.heatmap")}>
            {days.map((d) => <span key={d.key} title={`${new Date(`${d.key}T12:00`).toLocaleDateString(i18n.language)}: ${fmtH(d.minutes)}`} className={`h-3.5 w-3.5 rounded-sm ${cells[level(d.minutes)]}`} />)}
          </div>
        </div>
        <h3 className="text-sm font-semibold">{t("focus.thisWeek")}</h3>
        {Object.keys(week).length === 0 ? <p className="text-sm text-slate-500">{t("focus.noneYet")}</p> : (
          <ul className="space-y-1.5 text-sm">
            {Object.entries(week).sort((a, b) => b[1] - a[1]).map(([id, m]) => {
              const max = Math.max(...Object.values(week));
              return (
                <li key={id} className="flex items-center gap-2">
                  <span className="w-40 truncate">{name(id)}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-brand-600" style={{ width: `${(m / max) * 100}%` }} /></span>
                  <span className="w-16 text-end text-xs text-slate-600">{fmtH(m)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
