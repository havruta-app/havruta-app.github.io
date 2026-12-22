import { courseName } from "../courses/prefs";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Course } from "../db/db";
import { syncGrades } from "../moodle/sync";
import { courseFinal, standing, transcript, type Attempt, type CourseMeta, type Outcome, type Term, type Category } from "../grades/calc";
import { useAllQuotaRules } from "../components/useQuota";
import { CourseAvatar } from "../components/look";
import { gradeColor } from "../components/CourseGrades";
import { syncErrorText } from "../components/syncErrors";
import { Alert, Button, Card, Input } from "../components/ui";
import { toast } from "../components/fx";
import { GradeInsights } from "../components/GradeInsights";

type Meta = CourseMeta;
const OUTCOMES: Outcome[] = ["numeric", "pass", "exempt", "fail", "pending"];
const TERMS: Term[] = ["a", "b", "c", "special"];
interface ManualCourse { id: string; name: string; credits: number; grade: number | null; semester: string; category?: Category }

const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? "–" : n.toFixed(d).replace(/\.0$/, ""));

/** All courses I take, with a weighted average by credits. Everything here stays on the device. */
export function GradesPage() {
  const { t } = useTranslation();
  const courses = useLiveQuery(() => db.courses.filter((c) => c.role !== "staff").toArray(), []);
  const grades = useLiveQuery(() => db.grades.toArray(), []);
  const meta = useLiveQuery(() => getKV<Record<string, Meta>>("grades.meta", {}), []) ?? {};
  const rules = useAllQuotaRules();
  const manual = useLiveQuery(() => getKV<ManualCourse[]>("grades.manual", []), []) ?? [];
  const hidden = useLiveQuery(() => getKV<boolean>("grades.hidden", false), []) ?? false;
  const [sem, setSem] = useState("all");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const blur = hidden ? "blur-sm select-none" : "";

  const rows = useMemo(() => (courses ?? []).map((c) => {
    const items = (grades ?? []).filter((g) => g.courseId === c.id);
    const st = standing(items, rules[c.id]);
    const m = meta[c.id] ?? {};
    const moodle = st.shown; // not Moodle's total while items are ungraded: some sites count them as 0
    const res = courseFinal(m, moodle);
    return { c, st, m, moodle, res, final: res.grade, isNew: items.some((g) => g.isNew), hasItems: items.length > 0 };
  }), [courses, grades, meta, rules]);

  const semesters = [...new Set([...(courses ?? []).map((c) => c.semester ?? ""), ...manual.map((m) => m.semester)].filter(Boolean))].sort().reverse();
  const inSem = (s?: string) => sem === "all" || s === sem;
  const visible = rows.filter((r) => inSem(r.c.semester));
  const visibleManual = manual.filter((m) => inSem(m.semester));
  const avg = transcript([
    ...visible.map((r) => ({ final: r.res, credits: r.m.credits ?? 0 })),
    ...visibleManual.map((m) => ({ final: courseFinal({ manual: m.grade }, null), credits: m.credits })),
  ]);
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

  if (!courses) return null;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[14rem] flex-1">
          <h1 className="text-2xl font-extrabold text-brand-800">📊 {t("grades.title")}</h1>
          <p className="text-xs text-slate-500">🔒 {t("grades.privateNote")}</p>
        </div>
        <Button variant="subtle" onClick={() => setKV("grades.hidden", !hidden)}>{hidden ? `👁 ${t("grades.show")}` : `🙈 ${t("grades.hide")}`}</Button>
        <Button onClick={refresh} disabled={busy}><span aria-hidden className={busy ? "inline-block animate-spin" : ""}>🔄</span>{t("grades.refresh")}</Button>
      </div>
      {err && <Alert tone="error">{err}</Alert>}

      {semesters.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {["all", ...semesters].map((s) => (
            <button key={s} onClick={() => setSem(s)} className={`rounded-full px-3 py-1 text-xs ${sem === s ? "bg-brand-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
              {s === "all" ? t("grades.allSemesters") : semLabel(s, t)}
            </button>
          ))}
        </div>
      )}

      <section className="print-plain relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-800 via-brand-700 to-brand-600 p-6 text-white shadow-lg">
        {avg.average != null && <AvgGauge value={avg.average} className={`absolute end-6 top-6 hidden w-36 sm:block ${blur}`} />}
        <div className="text-sm text-white/80">{t("grades.weightedAvg")}</div>
        <div key={fmt(avg.average, 2)} className={`animate-pop text-6xl font-extrabold tabular-nums ${blur}`}>{fmt(avg.average, 2)}</div>
        <div className="mt-1 text-sm text-white/80">{t("grades.creditsCounted", { credits: fmt(avg.averageCredits) })}</div>
        <div className="mt-3 inline-flex items-baseline gap-2 rounded-xl bg-white/10 px-3 py-1.5 text-sm"><span className="text-white/80">{t("grades.earnedCredits")}</span><span className="text-xl font-bold tabular-nums">{fmt(avg.earnedCredits)}</span></div>
        {missingCredits > 0 && <p className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-xs">💡 {t("grades.missingCredits", { count: missingCredits })}</p>}
      </section>

      {!rows.length && !manual.length ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-10 text-center">
          <span className="animate-float text-4xl" aria-hidden>📊</span>
          <p className="max-w-sm text-sm text-slate-500">{t("grades.empty")}</p>
          <a href="#/connect" className="mt-1 inline-flex min-h-9 items-center rounded-lg bg-brand-700 px-3 text-xs font-semibold text-white hover:bg-brand-800">🏛️ {t("palette.act.connect")}</a>
        </div>
      ) : (
        <ul className="space-y-3">
          {visible.map((r, i) => (
            <li key={r.c.id} className="animate-fade-up rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
              <div className="flex items-start gap-3">
                <CourseAvatar course={r.c} size={42} />
                <div className="min-w-0 flex-1">
                  <a href={`#/course/${encodeURIComponent(r.c.id)}?tab=grades`} className="font-semibold hover:text-brand-700">{courseName(r.c)}</a>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    {r.c.semester && <span>{semLabel(r.c.semester, t)}</span>}
                    {r.m.outcome && r.m.outcome !== "numeric" && <span className="rounded-full bg-emerald-50 px-2 text-emerald-800">{t(`grades.outcome.${r.m.outcome}`)}</span>}
                    {r.res.attemptId && <span className="rounded-full bg-amber-50 px-2 text-amber-800">{t("grades.countsTag", { term: t(`grades.term.${r.m.attempts?.find((a) => a.id === r.res.attemptId)?.term ?? "a"}`) })}</span>}
                    {r.isNew && <span className="animate-pop rounded-full bg-amber-400 px-2 font-bold text-[#3d2c05]">{t("grades.new")}</span>}
                    {r.res.attemptId ? null : r.m.manual != null ? <span className="rounded-full bg-violet-50 px-2 text-violet-800">✍️ {t("grades.manualTag")}</span>
                      : r.moodle !== null ? <span className="rounded-full bg-sky-50 px-2 text-sky-800">{r.st.graded < r.st.items ? t("grades.basedOn", { x: r.st.graded, y: r.st.items, z: r.st.items - r.st.graded }) : t("grades.fromMoodle")}</span>
                      : r.st.soFar !== null ? <span className={blur}>{t("grades.soFarShort", { v: fmt(r.st.soFar), share: fmt(r.st.gradedShare * 100, 0) })}</span>
                      : <span>{t("grades.noGradeYet")}</span>}
                  </div>
                </div>
                <div className={`text-end ${blur}`}>
                  <div className="text-3xl font-extrabold tabular-nums text-brand-800">{fmt(r.final ?? null)}</div>
                </div>
              </div>
              {r.final != null && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${gradeColor(r.final)} ${blur}`} style={{ width: `${r.final}%` }} /></div>}
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5">
                  {t("grades.credits")}
                  <Input type="number" min={0} max={20} step={0.5} defaultValue={r.m.credits ?? ""} placeholder="–" className="!w-20 !py-1 text-center"
                    onBlur={(e) => setMeta(r.c.id, { credits: e.target.value === "" ? undefined : Number(e.target.value) })} />
                </label>
                <label className="flex items-center gap-1.5">
                  {t("grades.manualFinal")}
                  <Input type="number" min={0} max={100} defaultValue={r.m.manual ?? ""} placeholder={fmt(r.moodle, 0)} className={`!w-20 !py-1 text-center ${blur}`}
                    onBlur={(e) => setMeta(r.c.id, { manual: e.target.value === "" ? null : Number(e.target.value) })} />
                </label>
                <label className="flex items-center gap-1.5">
                  {t("grades.outcomeLabel")}
                  <select value={r.m.outcome ?? "numeric"} onChange={(e) => setMeta(r.c.id, { outcome: e.target.value as Outcome })} className="rounded-lg border border-slate-300 bg-white px-1.5 py-1">
                    {OUTCOMES.map((o) => <option key={o} value={o}>{t(`grades.outcome.${o}`)}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={r.m.include !== false} onChange={(e) => setMeta(r.c.id, { include: e.target.checked })} />
                  {t("grades.include")}
                </label>
                {(r.m.outcome ?? "numeric") === "numeric" && <Sittings id={r.c.id} m={r.m} blur={blur} onChange={(patch) => setMeta(r.c.id, patch)} />}
                <a href={`#/course/${encodeURIComponent(r.c.id)}?tab=grades`} className="ms-auto font-medium text-brand-700 hover:underline">{t("grades.details")} <span className="ltr:hidden">←</span><span className="rtl:hidden">→</span></a>
              </div>
            </li>
          ))}
          {visibleManual.map((m) => <ManualRow key={m.id} m={m} blur={blur} />)}
        </ul>
      )}

      <GradeInsights blur={blur} onCategory={(id, category) => (id.startsWith("m:") ? setManual(id.slice(2), { category }) : setMeta(id, { category }))} rows={[
        ...visible.map((r) => ({ id: r.c.id, name: courseName(r.c), semester: r.c.semester, credits: r.m.credits ?? 0, final: r.res, rule: r.m.attemptRule, category: r.m.category, outcome: r.m.outcome })),
        ...visibleManual.map((m) => ({ id: `m:${m.id}`, name: m.name, semester: m.semester, credits: m.credits, final: courseFinal({ manual: m.grade }, null), category: m.category })),
      ]} />

      <AddManualCourse defaultSemester={sem !== "all" ? sem : semesters[0] ?? ""} />
      <NotifySetting />
    </div>
  );
}

/** Exam sittings (מועד א׳/ב׳/ג׳): which one counts is chosen per course. */
function Sittings({ m, blur, onChange }: { id: string; m: Meta; blur: string; onChange: (p: Meta) => void }) {
  const { t } = useTranslation();
  const list = m.attempts ?? [];
  const save = (attempts: Attempt[]) => onChange({ attempts });
  return (
    <details className="w-full rounded-xl bg-slate-50 px-3 py-2" open={list.length > 0 || undefined}>
      <summary className="cursor-pointer font-medium text-slate-700">📝 {t("grades.sittings")}{list.length ? ` (${list.length})` : ""}</summary>
      <div className="mt-2 space-y-2">
        {list.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2">
            <select aria-label={t("grades.sittingTerm")} value={a.term} onChange={(e) => save(list.map((x) => (x.id === a.id ? { ...x, term: e.target.value as Term } : x)))} className="rounded-lg border border-slate-300 bg-white px-1.5 py-1">
              {TERMS.map((x) => <option key={x} value={x}>{t(`grades.term.${x}`)}</option>)}
            </select>
            <Input type="number" min={0} max={100} aria-label={t("grades.grade")} defaultValue={a.score ?? ""} placeholder={t("grades.grade")} className={`!w-20 !py-1 text-center ${blur}`}
              onBlur={(e) => save(list.map((x) => (x.id === a.id ? { ...x, score: e.target.value === "" ? null : Number(e.target.value) } : x)))} />
            <Input type="date" aria-label={t("grades.sittingDate")} defaultValue={a.date ? new Date(a.date).toISOString().slice(0, 10) : ""} className="!w-36 !py-1"
              onBlur={(e) => save(list.map((x) => (x.id === a.id ? { ...x, date: e.target.value ? new Date(e.target.value).getTime() : undefined } : x)))} />
            <button type="button" onClick={() => save(list.filter((x) => x.id !== a.id))} className="rounded px-1.5 text-red-600 hover:bg-red-50" aria-label={t("grades.remove")}>✕</button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => save([...list, { id: crypto.randomUUID(), term: TERMS[Math.min(list.length, 2)] }])}>＋ {t("grades.addSitting")}</Button>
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
function semLabel(s: string, t: TFunction) {
  const m = /^(\d{4})([ABS])$/.exec(s);
  if (!m) return s === "unknown" ? t("grades.sem.unknown") : s;
  const y = Number(m[1]);
  return t(`grades.sem.${m[2]}`, { from: y, to: String(y + 1).slice(2) });
}

function ManualRow({ m, blur }: { m: ManualCourse; blur: string }) {
  const { t } = useTranslation();
  const remove = async () => setKV("grades.manual", (await getKV<ManualCourse[]>("grades.manual", [])).filter((x) => x.id !== m.id));
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-dashed border-violet-200 bg-violet-50/40 p-4">
      <span className="text-2xl" aria-hidden>✍️</span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{m.name}</div>
        <div className="text-xs text-slate-500">{t("grades.manualCourse")} · {t("grades.creditsN", { n: m.credits })}</div>
      </div>
      <div className={`text-2xl font-extrabold tabular-nums text-brand-800 ${blur}`}>{fmt(m.grade)}</div>
      <button onClick={remove} className="rounded-lg px-2 py-1 text-xs text-red-600 hover:bg-red-50" aria-label={t("grades.remove")}>✕</button>
    </li>
  );
}

function AddManualCourse({ defaultSemester }: { defaultSemester: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [credits, setCredits] = useState("");
  const [grade, setGrade] = useState("");
  if (!open) return <Button variant="subtle" className="w-full" onClick={() => setOpen(true)}>＋ {t("grades.addManual")}</Button>;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">✍️ {t("grades.addManual")}</h2>
      <p className="text-xs text-slate-500">{t("grades.addManualHint")}</p>
      <form className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_100px_100px_auto]" onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        const list = await getKV<ManualCourse[]>("grades.manual", []);
        await setKV("grades.manual", [...list, { id: crypto.randomUUID(), name: name.trim(), credits: Number(credits) || 0, grade: grade === "" ? null : Number(grade), semester: defaultSemester }]);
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
      <span><span className="font-medium">🔔 {t("grades.notifyToggle")}</span><br /><span className="text-xs text-slate-500">{t("grades.notifyHint")}</span></span>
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
    <svg viewBox="0 0 120 66" className={className} aria-hidden>
      <path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="10" strokeLinecap="round" />
      <path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke="rgb(253 230 138)" strokeWidth="10" strokeLinecap="round"
        strokeDasharray={len} strokeDashoffset={len * (1 - shown / 100)} style={{ transition: "stroke-dashoffset 1.1s cubic-bezier(0.2, 0.7, 0.2, 1)" }} />
    </svg>
  );
}
