import { courseName } from "../courses/prefs";
import "./grades.css";
import { useSticky } from "../components/hooks";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Course } from "../db/db";
import { syncGrades } from "../moodle/sync";
import { courseFinal, type Attempt, type CourseMeta, type Outcome, type Term } from "../grades/calc";
import { useAllQuotaRules } from "../components/useQuota";
import { updateScheme, useAllModels } from "../components/useScheme";
import { SittingInputs } from "../components/SittingInputs";
import { CourseAvatar } from "../components/look";
import { gradeColor } from "../components/CourseGrades";
import { syncErrorText } from "../components/syncErrors";
import { Alert, Button, Card, Input, PageTitle } from "../components/ui";
import { Pill } from "../components/Tabs";
import { toast } from "../components/fx";
import { AskButton } from "../chat/AskButton";
import { GradeInsights } from "../components/GradeInsights";
import { averageOf, gradeRows, type ManualCourse } from "../grades/overview";
import { semLabel } from "../util/semester";
import { PRIMARY, degreeOf, inDegree, totalTarget, type DegreeTrack, type HasDegree } from "../grades/degrees";
import { useDegrees } from "../grades/degreeStore";
import { DegreeSwitch, DegreesButton } from "../components/Degrees";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
import { Duo } from "../components/ui/Duo";
import "../components/touches.css";

type Meta = CourseMeta;
const OUTCOMES: Outcome[] = ["numeric", "pass", "exempt", "fail", "pending"];
const TERMS: Term[] = ["a", "b", "c", "special"];

const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? "–" : n.toFixed(d).replace(/\.0$/, ""));

/** All courses I take, with a weighted average by credits. Everything here stays on the device. */
export function GradesPage() {
  const { t } = useTranslation();
  const courses = useLiveQuery(() => db.courses.filter((c) => c.role !== "staff").toArray(), []);
  const grades = useLiveQuery(() => db.grades.toArray(), []);
  const meta = useLiveQuery(() => getKV<Record<string, Meta>>("grades.meta", {}), []) ?? {};
  const rules = useAllQuotaRules(), models = useAllModels();
  const manual = useLiveQuery(() => getKV<ManualCourse[]>("grades.manual", []), []) ?? [];
  const hidden = useLiveQuery(() => getKV<boolean>("grades.hidden", false), []) ?? false;
  const [picked, setSem] = useSticky("grades.sem", "all");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const blur = hidden ? "blur-sm select-none" : "";

  // With more than one degree everything below is about the chosen one; "all" shows a summary of each, never one mixed average.
  const { tracks, multi, active, view, setView } = useDegrees();
  const track = tracks.find((d) => d.id === view), overview = multi && !track;
  const allRows = useMemo(() => gradeRows(courses ?? [], grades ?? [], meta, rules, models), [courses, grades, meta, rules, models]);
  const rows = useMemo(() => (track ? allRows.filter((r) => degreeOf(r.c, tracks) === track.id) : allRows), [allRows, track, tracks]);
  const mine = inDegree(manual, tracks, view);

  const semesters = [...new Set([...rows.map((r) => r.c.semester ?? ""), ...mine.map((m) => m.semester)].filter(Boolean))].sort().reverse();
  const sem = semesters.includes(picked) ? picked : "all";
  const inSem = (s?: string) => sem === "all" || s === sem;
  const visible = rows.filter((r) => inSem(r.c.semester));
  const visibleManual = mine.filter((m) => inSem(m.semester));
  const avg = averageOf(visible, visibleManual);
  const missingCredits = visible.filter((r) => (r.res.inAverage || r.res.earnsCredits) && !(r.m.credits! > 0)).length;

  const setMeta = async (id: string, patch: Meta) => {
    const all = await getKV<Record<string, Meta>>("grades.meta", {});
    await setKV("grades.meta", { ...all, [id]: { ...all[id], ...patch } });
  };

  const setManual = async (id: string, patch: Partial<ManualCourse>) => {
    const all = await getKV<ManualCourse[]>("grades.manual", []);
    await setKV("grades.manual", all.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  async function refresh() {
    setBusy(true); setErr("");
    try {
      let n = 0;
      for (const a of await db.accounts.toArray()) n += await syncGrades(a);
      toast(n ? t("grades.refreshedNew", { count: n }) : t("grades.refreshed"));
    } catch (e) { setErr(syncErrorText(e, t)); } finally { setBusy(false); }
  }

  const [edit, setEdit] = useState("");
  const nameOfDegree = (x: HasDegree) => (multi ? tracks.find((d) => d.id === degreeOf(x, tracks))?.name : undefined);

  if (!courses) return null;
  return (
    <div className="mx-auto max-w-4xl space-y-3 sm:space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <PageTitle n="chart" tone="amber">{t("grades.title")}</PageTitle>
          </div>
        <span className="max-sm:hidden"><AskButton place="grades" /></span>
        <Button variant="subtle" onClick={() => setKV("grades.hidden", !hidden)}><AppIcon n={hidden ? "eye" : "eyeOff"} /> <span className="max-sm:sr-only">{t(hidden ? "grades.show" : "grades.hide")}</span></Button>
        <Button variant="subtle" onClick={refresh} disabled={busy}><span aria-hidden className={busy ? "inline-block animate-spin" : ""}><AppIcon n="refresh" /></span><span className="max-sm:sr-only">{t("grades.refresh")}</span></Button>
        <p className="basis-full text-xs text-slate-500"><AppIcon n="lock" /> {t("grades.privateNote")}</p>
      </div>
      {err && <Alert tone="error">{err}</Alert>}

      <div className="flex flex-wrap items-center gap-2"><DegreeSwitch tracks={tracks} view={view} onView={(v) => { setSem("all"); void setView(v); }} /><DegreesButton multi={multi} /></div>

      {semesters.length > 1 && (
        <div role="group" className="seg w-fit max-w-full"><Pill at={sem} />
          {["all", ...semesters].map((s) => (
            <button key={s} type="button" aria-pressed={sem === s} onClick={() => setSem(s)} className={`relative min-h-9 flex-none whitespace-nowrap rounded-lg px-3 text-xs font-medium transition ${sem === s ? "text-slate-900" : "text-slate-600 hover:text-slate-900"}`}>
              {s === "all" ? t("grades.allSemesters") : semLabel(s, t)}
            </button>
          ))}
        </div>
      )}

      {overview ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {tracks.map((d) => <DegreeCard key={d.id} d={d} blur={blur} rows={visible.filter((r) => degreeOf(r.c, tracks) === d.id)} manual={visibleManual.filter((m) => degreeOf(m, tracks) === d.id)} onOpen={() => { setSem("all"); void setView(d.id); }} />)}
        </div>
      ) : (
      <section data-tour="grades" className="print-plain hero relative overflow-hidden rounded-2xl p-4 text-white shadow-lg sm:px-6">
        {/* The gauge has a place of its own beside the number, and moves under it when there is no room (large text). */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div>
            <div className="text-sm text-white/80">{t("grades.weightedAvg")}{track && <span data-hero-degree> · {track.name}</span>}</div>
            <div key={fmt(avg.average, 2)} data-hero-avg className={`animate-pop text-5xl font-extrabold leading-tight tracking-tight sm:text-6xl sm:leading-none ${blur}`}>{fmt(avg.average, 2)}</div>
          </div>
          <dl className="hero-facts">
            {[["earnedCredits", avg.earnedCredits], ["countedShort", avg.averageCredits]].map(([k, v]) => <div key={k}><dt>{t(`grades.${k}`)}</dt><dd>{fmt(v as number)}</dd></div>)}
          </dl>
          {avg.average != null && <AvgGauge value={avg.average} className={`w-28 shrink-0 sm:w-40 ${blur}`} />}
        </div>
        {missingCredits > 0 && <p className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-xs"><AppIcon n="bulb" /> {t("grades.missingCredits", { count: missingCredits })}</p>}
      </section>
      )}

      {!rows.length && !manual.length ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <Duo mood="welcome" size={84} />
          <p className="max-w-sm text-sm text-slate-500">{t("grades.empty")}</p>
          <a href="#/connect" className="mt-1 inline-flex min-h-9 items-center rounded-lg bg-brand-700 px-3 text-xs font-semibold text-white hover:bg-brand-800"><AppIcon n="building" /> {t("palette.act.connect")}</a>
        </div>
      ) : (
        (overview ? tracks : [undefined]).map((d) => {
        const list = d ? visible.filter((r) => degreeOf(r.c, tracks) === d.id) : visible, typed = d ? visibleManual.filter((m) => degreeOf(m, tracks) === d.id) : visibleManual;
        return !list.length && !typed.length ? null : (
        <section key={d?.id ?? "one"} className="space-y-3">
        {d && <h2 className="pt-1 text-lg font-bold text-slate-900"><AppIcon n="cap" /> {d.name}</h2>}
        <ul className="space-y-2">
          {list.map((r, i) => (
            <li key={r.c.id} data-grade-row className="animate-fade-up card rounded-2xl bg-white px-4 py-3 shadow-sm" style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
              <div className="flex items-center gap-3">
                <CourseAvatar course={r.c} size={36} />
                <div className="min-w-0 flex-1">
                  <a href={`#/course/${encodeURIComponent(r.c.id)}?tab=grades`} className="font-semibold hover:text-brand-700">{courseName(r.c)}</a>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    {r.c.semester && <span>{semLabel(r.c.semester, t)}</span>}
                    {r.m.credits! > 0 ? <span>{t("grades.creditsN", { n: r.m.credits })}</span>
                      : <button type="button" onClick={() => setEdit(r.c.id)} className="rounded-full bg-amber-50 px-2 font-medium text-amber-800 hover:underline">{t("grades.addCredits")}</button>}
                    {r.m.outcome && r.m.outcome !== "numeric" && <span className="rounded-full bg-emerald-50 px-2 text-emerald-800">{t(`grades.outcome.${r.m.outcome}`)}</span>}
                    {r.res.attemptId && <span className="rounded-full bg-amber-50 px-2 text-amber-800">{t("grades.countsTag", { term: t(`grades.term.${r.m.attempts?.find((a) => a.id === r.res.attemptId)?.term ?? "a"}`) })}</span>}
                    {r.isNew && <span className="animate-pop rounded-full bg-amber-400 px-2 font-bold text-[#3d2c05]">{t("grades.new")}</span>}
                    {r.modelled && <span className={`rounded-full px-2 ${r.grade!.failedMinExam ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{t(r.grade!.failedMinExam ? "scheme.failedMin" : "scheme.byModel")}</span>}
                    {r.res.attemptId || r.modelled ? null : r.m.manual != null ? <span className="rounded-full bg-violet-50 px-2 text-violet-800"><AppIcon n="write" /> {t("grades.manualTag")}</span>
                      : r.moodle !== null ? <span className="rounded-full bg-sky-50 px-2 text-sky-800">{r.st.graded < r.st.items ? t("grades.basedOn", { x: r.st.graded, y: r.st.items, z: r.st.items - r.st.graded }) : t("grades.fromMoodle")}</span>
                      : r.st.soFar !== null ? <span className={blur}>{t("grades.soFarShort", { v: fmt(r.st.soFar), share: fmt(r.st.gradedShare * 100, 0) })}</span>
                      : <span>{t("grades.noGradeYet")}</span>}
                  </div>
                </div>
                <div className={`text-end ${blur}`}>
                  <div className="text-2xl font-extrabold tabular-nums text-brand-800">{fmt(r.final ?? null)}</div>
                </div>
                <button type="button" data-grade-edit onClick={() => setEdit(edit === r.c.id ? "" : r.c.id)} aria-expanded={edit === r.c.id} aria-controls={`grade-${r.c.id}`} aria-label={`${t("grades.edit")}: ${courseName(r.c)}`} title={t("grades.edit")}
                  className="-me-1.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"><AppIcon n="chevron" className={`transition-transform ${edit === r.c.id ? "rotate-180" : ""}`} /></button>
              </div>
              {r.final != null && <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${gradeColor(r.final)} ${blur}`} style={{ width: `${r.final}%` }} /></div>}
              {edit === r.c.id && <div id={`grade-${r.c.id}`} className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
                <label className="flex items-center gap-1.5">
                  {t("grades.credits")}
                  <Input type="number" min={0} max={20} step={0.5} defaultValue={r.m.credits ?? ""} placeholder="–" className="!w-20 !py-1 text-center"
                    onBlur={(e) => setMeta(r.c.id, { credits: e.target.value === "" ? undefined : Number(e.target.value) })} />
                </label>
                <label className="flex items-center gap-1.5">
                  {t("grades.manualFinal")}
                  <Input type="number" min={0} max={100} defaultValue={r.m.manual ?? ""} placeholder={fmt(r.modelled ? r.final ?? null : r.moodle, 0)} className={`!w-20 !py-1 text-center ${blur}`}
                    onBlur={(e) => setMeta(r.c.id, { manual: e.target.value === "" ? null : Number(e.target.value) })} />
                </label>
                <label className="flex items-center gap-1.5">
                  {t("grades.outcomeLabel")}
                  <select value={r.m.outcome ?? "numeric"} onChange={(e) => setMeta(r.c.id, { outcome: e.target.value as Outcome })} className="h-10 rounded-lg border border-slate-300 bg-white px-2 md:h-9">
                    {OUTCOMES.map((o) => <option key={o} value={o}>{t(`grades.outcome.${o}`)}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={r.m.include !== false} onChange={(e) => setMeta(r.c.id, { include: e.target.checked })} />
                  {t("grades.include")}
                </label>
                {(r.m.outcome ?? "numeric") === "numeric" && (r.model ? <div className="w-full"><SittingInputs exam={r.model.finalExam} moodle={r.sittings} blur={blur} onChange={(p) => void updateScheme(r.c.id, (s) => ({ ...s, finalExam: { ...s.finalExam, ...p } }))} /></div> : <Sittings id={r.c.id} m={r.m} blur={blur} onChange={(patch) => setMeta(r.c.id, patch)} />)}
                <a href={`#/course/${encodeURIComponent(r.c.id)}?tab=grades`} className="act ms-auto">{t("grades.details")} <AppIcon n="next" /></a>
              </div>}
            </li>
          ))}
          {typed.map((m) => <ManualRow key={m.id} m={m} blur={blur} />)}
        </ul>
        </section>
        );
        })
      )}

      <GradeInsights key={view} blur={blur} track={track} overview={overview} onCategory={(id, category) => (id.startsWith("m:") ? setManual(id.slice(2), { category }) : setMeta(id, { category }))} rows={[
        ...visible.map((r) => ({ id: r.c.id, name: courseName(r.c), semester: r.c.semester, credits: r.m.credits ?? 0, final: r.res, rule: r.m.attemptRule, category: r.m.category, outcome: r.m.outcome, degree: nameOfDegree(r.c) })),
        ...visibleManual.map((m) => ({ id: `m:${m.id}`, name: m.name, semester: m.semester, credits: m.credits, final: courseFinal({ manual: m.grade }, null), category: m.category, degree: nameOfDegree(m) })),
      ]} />

      <AddManualCourse defaultSemester={sem !== "all" ? sem : semesters[0] ?? ""} degree={(track ?? active)?.id} />
      <NotifySetting />
    </div>
  );
}

/** One degree in the overview: its own average and progress. */
function DegreeCard({ d, rows, manual, blur, onOpen }: { d: DegreeTrack; rows: ReturnType<typeof gradeRows>; manual: ManualCourse[]; blur: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const a = averageOf(rows, manual), target = totalTarget(d);
  return (
    <button type="button" onClick={onOpen} data-degree-card={d.id} className="card lift rounded-2xl bg-white p-4 text-start shadow-sm">
      <span className="flex items-center gap-2"><IconBadge n="cap" tone="violet" size={32} /><span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{d.name}</span><span className="text-xs font-medium text-brand-700">{t("degrees.open")}</span></span>
      <span className="mt-3 flex items-end justify-between gap-3">
        <span><span className={`block text-3xl font-extrabold tabular-nums text-slate-900 ${blur}`}>{fmt(a.average, 2)}</span><span className="text-xs text-slate-500">{t("grades.weightedAvg")}</span></span>
        <span className="text-end text-xs text-slate-600"><span className="block tabular-nums">{target ? t("analytics.degreeOf", { earned: fmt(a.earnedCredits), target, pct: Math.round((a.earnedCredits / target) * 100) }) : t("analytics.degreeNoTarget", { earned: fmt(a.earnedCredits) })}</span>{t("degrees.summary", { count: rows.length + manual.length })}</span>
      </span>
      {target > 0 && <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-violet-700" style={{ width: `${Math.min(100, (a.earnedCredits / target) * 100)}%` }} /></span>}
    </button>
  );
}

/** Exam sittings (מועד א׳/ב׳/ג׳): which one counts is chosen per course. */
function Sittings({ m, blur, onChange }: { id: string; m: Meta; blur: string; onChange: (p: Meta) => void }) {
  const { t } = useTranslation();
  const list = m.attempts ?? [];
  const save = (attempts: Attempt[]) => onChange({ attempts });
  return (
    <details className="w-full rounded-xl bg-slate-50 px-3 py-2" open={list.length > 0 || undefined}>
      <summary className="cursor-pointer font-medium text-slate-700"><AppIcon n="clipboard" /> {t("grades.sittings")}{list.length ? ` (${list.length})` : ""}</summary>
      <div className="mt-2 space-y-2">
        {list.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2">
            <select aria-label={t("grades.sittingTerm")} value={a.term} onChange={(e) => save(list.map((x) => (x.id === a.id ? { ...x, term: e.target.value as Term } : x)))} className="h-10 rounded-lg border border-slate-300 bg-white px-2 md:h-9">
              {TERMS.map((x) => <option key={x} value={x}>{t(`grades.term.${x}`)}</option>)}
            </select>
            <Input type="number" min={0} max={100} aria-label={t("grades.grade")} defaultValue={a.score ?? ""} placeholder={t("grades.grade")} className={`!w-20 !py-1 text-center ${blur}`}
              onBlur={(e) => save(list.map((x) => (x.id === a.id ? { ...x, score: e.target.value === "" ? null : Number(e.target.value) } : x)))} />
            <Input type="date" aria-label={t("grades.sittingDate")} defaultValue={a.date ? new Date(a.date).toISOString().slice(0, 10) : ""} className="!w-36 !py-1"
              onBlur={(e) => save(list.map((x) => (x.id === a.id ? { ...x, date: e.target.value ? new Date(e.target.value).getTime() : undefined } : x)))} />
            <button type="button" onClick={() => save(list.filter((x) => x.id !== a.id))} className="rounded px-1.5 text-red-600 hover:bg-red-50" aria-label={t("grades.remove")}><AppIcon n="x" /></button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => save([...list, { id: crypto.randomUUID(), term: TERMS[Math.min(list.length, 2)] }])}><AppIcon n="plus" /> {t("grades.addSitting")}</Button>
          {list.length > 1 && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={m.attemptRule === "best"} onChange={(e) => onChange({ attemptRule: e.target.checked ? "best" : "last" })} />
              {t("grades.bestCounts")}
            </label>
          )}
        </div>
        <p className="text-slate-500">{m.attemptRule === "best" ? t("grades.ruleBest") : t("grades.ruleLast")}</p>
      </div>
    </details>
  );
}

/** "2026A" → "סמסטר א׳ 2026–27" */
function ManualRow({ m, blur }: { m: ManualCourse; blur: string }) {
  const { t } = useTranslation();
  const remove = async () => setKV("grades.manual", (await getKV<ManualCourse[]>("grades.manual", [])).filter((x) => x.id !== m.id));
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-dashed border-violet-200 bg-violet-50 p-4">
      <span className="text-2xl" aria-hidden><AppIcon n="write" /></span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{m.name}</div>
        <div className="text-xs text-slate-500">{t("grades.manualCourse")} · {t("grades.creditsN", { n: m.credits })}</div>
      </div>
      <div className={`text-2xl font-extrabold tabular-nums text-brand-800 ${blur}`}>{fmt(m.grade)}</div>
      <button onClick={remove} className="rounded-lg px-2 py-1 text-xs text-red-600 hover:bg-red-50" aria-label={t("grades.remove")}><AppIcon n="x" /></button>
    </li>
  );
}

function AddManualCourse({ defaultSemester, degree }: { defaultSemester: string; degree?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [credits, setCredits] = useState("");
  const [grade, setGrade] = useState("");
  if (!open) return <Button variant="subtle" className="w-full" onClick={() => setOpen(true)}><AppIcon n="plus" /> {t("grades.addManual")}</Button>;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="write" /> {t("grades.addManual")}</h2>
      <p className="text-xs text-slate-500">{t("grades.addManualHint")}</p>
      <form className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_100px_100px_auto]" onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        const list = await getKV<ManualCourse[]>("grades.manual", []);
        await setKV("grades.manual", [...list, { id: crypto.randomUUID(), name: name.trim(), credits: Number(credits) || 0, grade: grade === "" ? null : Number(grade), semester: defaultSemester, ...(degree && degree !== PRIMARY ? { degreeId: degree } : {}) }]);
        setName(""); setCredits(""); setGrade(""); setOpen(false);
      }}>
        <Input placeholder={t("grades.courseName")} value={name} onChange={(e) => setName(e.target.value)} required />
        <Input type="number" min={0} step={0.5} placeholder={t("grades.credits")} value={credits} onChange={(e) => setCredits(e.target.value)} />
        <Input type="number" min={0} max={100} placeholder={t("grades.grade")} value={grade} onChange={(e) => setGrade(e.target.value)} />
        <Button type="submit">{t("grades.add")}</Button>
      </form>
    </Card>
  );
}

function NotifySetting() {
  const { t } = useTranslation();
  const on = useLiveQuery(() => getKV<boolean>("grades.notify", true), []) ?? true;
  return (
    <label className="flex items-start gap-2 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
      <input type="checkbox" className="mt-1" checked={on} onChange={(e) => setKV("grades.notify", e.target.checked)} />
      <span><span className="font-medium"><AppIcon n="bell" /> {t("grades.notifyToggle")}</span><br /><span className="text-xs text-slate-500">{t("grades.notifyHint")}</span></span>
    </label>
  );
}

export type { Course };

/** A half-ring that fills to the average (out of 100); it sweeps in when the number changes. */
function AvgGauge({ value, className = "" }: { value: number; className?: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(Math.max(0, Math.min(100, value)))); return () => cancelAnimationFrame(id); }, [value]);
  const len = Math.PI * 50; // half circumference, r = 50
  return (
    <svg viewBox="0 0 120 66" data-gauge className={className} aria-hidden>
      <linearGradient id="spec" gradientUnits="userSpaceOnUse" x1="10" x2="110" y1="0" y2="0"><stop stopColor="#a78bfa" /><stop offset=".5" stopColor="#38bdf8" /><stop offset="1" stopColor="#fbbf24" /></linearGradient>
      <path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="10" strokeLinecap="round" />
      <path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke="url(#spec)" strokeWidth="10" strokeLinecap="round"
        strokeDasharray={len} strokeDashoffset={len * (1 - shown / 100)} style={{ transition: "stroke-dashoffset 1.1s cubic-bezier(0.2, 0.7, 0.2, 1)" }} />
    </svg>
  );
}
