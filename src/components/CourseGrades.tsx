import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { grad } from "./ui/palette";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Grade } from "../db/db";
import { syncGrades } from "../moodle/sync";
import { GradeMatrix } from "./GradeMatrix";
import { effectiveWeights, isLeaf, needOnExam, pct, standing } from "../grades/calc";
import { applyQuota, type QuotaRules } from "../grades/quota";
import { useQuotaRules } from "./useQuota";
import { QuotaEditor } from "./Quota";
import { SchemeLine } from "./SchemeLine";
import { MODULE_ICON } from "./look";
import { syncErrorText } from "./syncErrors";
import { Alert, Button, Card, Input, Select, formatDate } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const AppealDialog = lazy(() => import("./Appeal"));

export const gradeColor = (p: number | null) => (p === null ? "bg-slate-300" : p >= 85 ? "bg-emerald-500" : p >= 70 ? "bg-sky-500" : p >= 55 ? "bg-amber-500" : "bg-red-500");
const fmt = (n: number | null | undefined, digits = 0) => (n === null || n === undefined || Number.isNaN(n) ? "–" : n.toFixed(digits).replace(/\.0+$/, ""));
const text = (html?: string) => (html ? new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "" : "");

/** Students' grade report for one course, with the "what do I need on the exam" calculator. */
export function CourseGrades({ courseId }: { courseId: string }) {
  const { t, i18n } = useTranslation();
  const schemeAt = useLiveQuery(async () => (await db.kv.get(`grades.scheme.${courseId}`))?.updatedAt ?? 0, [courseId]) ?? 0; // a scanned syllabus reloads the calculator
  const items = useLiveQuery(() => db.grades.where("courseId").equals(courseId).toArray(), [courseId]);
  const rules = useQuotaRules(courseId);
  const assignments = useLiveQuery(() => db.assignments.where("courseId").equals(courseId).toArray(), [courseId]) ?? [];
  const hidden = useLiveQuery(() => getKV<boolean>("grades.hidden", false), []) ?? false;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // New marks stay visible for this visit, and are cleared for the next one.
  useEffect(() => {
    const id = setTimeout(() => { void db.grades.where("courseId").equals(courseId).modify({ isNew: false }); }, 4000);
    return () => clearTimeout(id);
  }, [courseId]);

  async function refresh() {
    setBusy(true); setErr("");
    try {
      const c = await db.courses.get(courseId);
      const acc = c && (await db.accounts.get(c.accountId));
      if (acc) await syncGrades(acc);
    } catch (e) { setErr(syncErrorText(e, t)); } finally { setBusy(false); }
  }

  if (!items) return null;
  const blur = hidden ? "blur-sm select-none" : "";
  const st = standing(items, rules);
  const w = applyQuota(items, effectiveWeights(items), rules).weights;
  const leaves = items.filter((g) => isLeaf(g));
  const cats = new Map(items.filter((g) => g.itemtype === "category").map((g) => [g.iteminstance, g]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="w-full text-xs text-slate-500 sm:w-auto sm:flex-1"><AppIcon n="lock" /> {t("grades.privateNote")}</p>
        <Button variant="subtle" className="!py-1 text-xs" onClick={() => setKV("grades.hidden", !hidden)}>{hidden ? <><AppIcon n="eye" /> {t("grades.show")}</> : <><AppIcon n="eyeOff" /> {t("grades.hide")}</>}</Button>
        <Button variant="subtle" className="!py-1 text-xs" onClick={refresh} disabled={busy}><span aria-hidden className={busy ? "inline-block animate-spin" : ""}><AppIcon n="refresh" /></span>{t("grades.refresh")}</Button>
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      <SchemeLine courseId={courseId} />

      {!leaves.length ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-10 text-center">
          <IconBadge n="chart" tone="mint" size={56} className="animate-float" />
          <p className="max-w-sm text-sm text-slate-500">{t("grades.emptyCourse")}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label={t("grades.moodleTotal")} value={fmt(st.moodleTotal, 1)} blur={blur}
              note={st.graded < st.items && st.moodleTotal !== null ? t("grades.moodleTotalNote") : undefined} />
            <Stat label={t("grades.soFar")} value={st.graded ? fmt(st.soFar, 1) : "—"} blur={blur} hint={t("grades.soFarHint")}
              note={!st.graded ? t("grades.noneYet") : st.graded < st.items ? t("grades.basedOn", { x: st.graded, y: st.items, z: st.items - st.graded }) : undefined} />
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <div className="text-xs text-slate-500">{t("grades.gradedShare")}</div>
              <div className="mt-1 text-2xl font-extrabold text-brand-800">{fmt(st.gradedShare * 100)}%</div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-700 transition-all duration-700" style={{ width: `${Math.min(100, st.gradedShare * 100)}%` }} /></div>
            </div>
          </div>

          <Card className="!p-0">
            <ul className="divide-y divide-slate-100">
              {items.filter((g) => g.itemtype !== "course").map((g) => {
                if (g.itemtype === "category") {
                  return (
                    <li key={g.id} className="bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600">
                      <AppIcon n="folder" /> {g.name || t("grades.category")} {g.weight !== undefined && <span className="font-normal text-slate-400">· {fmt(g.weight * 100)}%</span>}
                    </li>
                  );
                }
                return <GradeRow key={g.id} g={g} weight={w.get(g.itemId)} dropped={st.dropped.has(g.itemId)} inCategory={cats.has(g.categoryid)} blur={blur} lang={i18n.language} />;
              })}
            </ul>
          </Card>

          <QuotaEditor courseId={courseId} items={items} assignments={assignments} />
          <ExamCalculator key={schemeAt} courseId={courseId} items={items} rules={rules} />
        </>
      )}
    </div>
  );
}

function Stat({ label, value, blur, hint, note }: { label: string; value: string; blur: string; hint?: string; note?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" title={hint}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-extrabold tabular-nums text-brand-800 ${blur}`}>{value}</div>
      {note && <p className="mt-1 text-xs leading-snug text-slate-500">{note}</p>}
    </div>
  );
}

function GradeRow({ g, weight, dropped, inCategory, blur, lang }: { g: Grade; weight?: number; dropped: boolean; inCategory: boolean; blur: string; lang: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const p = pct(g);
  const fb = text(g.feedback);
  const [appeal, setAppeal] = useState(false);
  return (
    <li className={`px-4 py-3 ${inCategory ? "ps-8" : ""} ${g.isNew ? "bg-amber-50/60" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden className="text-lg"><AppIcon n={MODULE_ICON[g.itemmodule ?? ""] ?? "pencil"} /></span>
        <span className="min-w-0 flex-1 font-medium">{g.name || t("grades.item")}</span>
        {dropped && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600" title={t("quota.droppedHint")}>{t("quota.dropped")}</span>}
        {g.isNew && <span className="animate-pop rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-[#3d2c05]">{t("grades.new")}</span>}
        <span className={`tabular-nums font-bold ${p === null ? "text-slate-400" : dropped ? "text-slate-500 line-through" : "text-slate-900"} ${blur}`}>
          {p === null ? (g.hidden ? t("grades.hiddenByTeacher") : "–") : `${fmt(g.raw, 2)}/${fmt(g.max, 2)}`}
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full rounded-full transition-all duration-700 ${gradeColor(p)} ${blur}`} style={{ width: `${p ?? 0}%` }} />
        </div>
        <span className={`w-12 text-end text-xs tabular-nums text-slate-500 ${blur}`}>{p === null ? "" : `${fmt(p)}%`}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
        {weight !== undefined && <span><AppIcon n="scale" /> {t("grades.weight", { w: fmt(weight * 100, 1) })}</span>}
        {g.average && <span className={blur}><AppIcon n="users" /> {t("grades.classAvg", { avg: g.average })}</span>}
        {g.rank && g.numusers ? <span className={blur}><AppIcon n="medal" /> {t("grades.rank", { rank: g.rank, of: g.numusers })}</span> : null}
        {g.graded && <span><AppIcon n="calendar" /> {formatDate(g.graded * 1000, lang)}</span>}
        {p !== null && <button type="button" className="text-brand-700 hover:underline" onClick={() => setAppeal(true)}><AppIcon n="write" /> {t("appeal.short")}</button>}
        {fb && <button className="text-brand-700 hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}><AppIcon n="chat" /> {t("grades.feedback")}</button>}
      </div>
      {appeal && <Suspense fallback={null}><AppealDialog courseId={g.courseId} item={g.name || t("grades.item")} grade={p === null ? undefined : `${fmt(g.raw, 2)}/${fmt(g.max, 2)}`} onClose={() => setAppeal(false)} /></Suspense>}
      {open && fb && <p className={`prose-pre mt-2 animate-fade-up rounded-xl bg-slate-50 p-3 text-sm text-slate-700 ${blur}`}>{fb}</p>}
    </li>
  );
}

function ExamCalculator({ courseId, items, rules }: { courseId: string; items: Grade[]; rules: QuotaRules }) {
  const { t } = useTranslation();
  const w = useMemo(() => effectiveWeights(items), [items]);
  const st = useMemo(() => standing(items, rules), [items, rules]);
  const candidates = items.filter((g) => isLeaf(g) && pct(g) === null && (w.get(g.itemId) ?? 0) > 0).sort((a, b) => (w.get(b.itemId) ?? 0) - (w.get(a.itemId) ?? 0));
  const [exam, setExam] = useState<string>(candidates[0] ? String(candidates[0].itemId) : "manual");
  const [manualWeight, setManualWeight] = useState(60);
  const [target, setTarget] = useState(55);
  const [assume, setAssume] = useState(Math.round(st.soFar ?? 80));
  const [magen, setMagen] = useState(false);
  const [minExam, setMinExam] = useState(0);
  const [tryExam, setTryExam] = useState(80);

  useEffect(() => {
    void getKV<{ target?: number; magen?: boolean; manualWeight?: number; minExam?: number } | null>(`grades.calc.${courseId}`, null).then((s) => {
      if (!s) return;
      if (s.target !== undefined) setTarget(s.target);
      if (s.magen !== undefined) setMagen(s.magen);
      if (s.manualWeight !== undefined) setManualWeight(s.manualWeight);
      if (s.minExam !== undefined) setMinExam(s.minExam);
    });
  }, [courseId]);
  // Saved only once something changed, so opening the page doesn't count as an answer.
  const written = useRef(JSON.stringify({ target, magen, manualWeight, minExam }));
  useEffect(() => { const v = { target, magen, manualWeight, minExam }, j = JSON.stringify(v); if (j === written.current) return; written.current = j; void setKV(`grades.calc.${courseId}`, v); }, [courseId, target, magen, manualWeight, minExam]);

  const r = needOnExam({ items, examItemId: exam === "manual" ? undefined : Number(exam), examWeight: exam === "manual" ? manualWeight / 100 : undefined, target, assumeOthers: assume, magen, minExam, rules });
  const otherPending = items.some((g) => isLeaf(g) && pct(g) === null && String(g.itemId) !== exam && (w.get(g.itemId) ?? 0) > 0);

  return (
    <Card className="space-y-4 border-brand-100" style={grad("bottom", "brand-50", "white")}>
      <div>
        <h3 className="text-lg font-bold"><AppIcon n="target" /> {t("grades.calcTitle")}</h3>
        <p className="text-sm text-slate-600">{t("grades.calcIntro")}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">{t("grades.whichExam")}</span>
          <Select value={exam} onChange={(e) => setExam(e.target.value)}>
            {candidates.map((g) => <option key={g.itemId} value={g.itemId}>{g.name} · {fmt((w.get(g.itemId) ?? 0) * 100)}%</option>)}
            <option value="manual">{t("grades.examNotInMoodle")}</option>
          </Select>
        </label>
        {exam === "manual" && (
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">{t("grades.examWeight")}</span>
            <Input type="number" min={1} max={100} value={manualWeight} onChange={(e) => setManualWeight(Number(e.target.value))} />
          </label>
        )}
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">{t("grades.target")}</span>
          <div className="flex gap-1.5">
            <Input type="number" min={0} max={100} value={target} onChange={(e) => setTarget(Number(e.target.value))} className="w-24" />
            {[55, 70, 85, 90].map((v) => <button key={v} type="button" onClick={() => setTarget(v)} className={`rounded-lg px-2 text-xs ${target === v ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`}>{v}</button>)}
          </div>
        </label>
        {otherPending && (
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">{t("grades.assume")}</span>
            <Input type="number" min={0} max={100} value={assume} onChange={(e) => setAssume(Number(e.target.value))} />
          </label>
        )}
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={magen} onChange={(e) => setMagen(e.target.checked)} />
        <span><span className="font-medium">{t("grades.magen")}</span> <span className="text-slate-500">{t("grades.magenHint")}</span></span>
      </label>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{t("grades.minExam")}</span>
        <Input type="number" min={0} max={100} value={minExam || ""} placeholder="–" onChange={(e) => setMinExam(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} className="!w-20 text-center" />
        <span className="text-xs text-slate-500">{t("grades.minExamHint")}</span>
      </label>

      {!r ? <Alert tone="warn">{t("grades.noWeight")}</Alert> : (
        <>
          <div key={`${r.status}-${Math.round(r.required)}`} className={`animate-pop rounded-2xl p-5 text-center ${r.status === "done" ? "bg-emerald-50 text-emerald-900" : r.status === "impossible" ? "bg-red-50 text-red-900" : "bg-white ring-1 ring-brand-100"}`}>
            {r.status === "done" ? <p className="text-lg font-bold"><AppIcon n="party" /> {t("grades.alreadyThere", { target })}</p>
              : r.status === "impossible" ? <p className="text-lg font-bold"><AppIcon n="info" /> {t("grades.impossible", { need: fmt(r.required, 1), target })}</p>
              : <>
                  <p className="text-sm text-slate-600">{t("grades.youNeed", { target })}</p>
                  <p className="text-5xl font-extrabold tabular-nums text-brand-800">{fmt(Math.ceil(r.required * 10) / 10, 1)}</p>
                  <p className="text-xs text-slate-500">{t("grades.examShare", { w: fmt(r.examWeight * 100) })}</p>
                  {r.byMinExam && <p className="mt-1 text-xs font-medium text-amber-800">{t("grades.byMinExam", { min: minExam })}</p>}
                </>}
          </div>
          <div className="space-y-1">
            <label className="flex items-center justify-between text-sm">
              <span>{t("grades.ifIGet")} <b className="tabular-nums">{tryExam}</b></span>
              <span>{t("grades.finalWouldBe")} <b className={`tabular-nums ${r.finalFor(tryExam) >= target ? "text-emerald-700" : "text-red-700"}`}>{fmt(r.finalFor(tryExam), 1)}</b></span>
            </label>
            <input type="range" min={0} max={100} value={tryExam} onChange={(e) => setTryExam(Number(e.target.value))} className="w-full accent-brand-700" aria-label={t("grades.ifIGet")} />
            {minExam > 0 && tryExam < minExam && <p className="text-xs font-medium text-red-700">{t("grades.belowMin")}</p>}
          </div>
          <GradeMatrix base={{ items, examItemId: exam === "manual" ? undefined : Number(exam), examWeight: exam === "manual" ? manualWeight / 100 : undefined, magen, minExam, rules }} />
          <p className="text-xs text-slate-500">{t("grades.calcNote")}</p>
        </>
      )}
    </Card>
  );
}
