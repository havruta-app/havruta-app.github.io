import { Suspense, lazy, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Grade } from "../db/db";
import { syncGrades } from "../moodle/sync";
import { effectiveWeights, isLeaf, pct, standing } from "../grades/calc";
import { applyQuota } from "../grades/quota";
import { useQuotaRules } from "./useQuota";
import { useAllModels } from "./useScheme";
import { QuotaEditor } from "./Quota";
import { GradeSchemeCard } from "./GradeSchemeCard";
import { MODULE_ICON } from "./look";
import { syncErrorText } from "./syncErrors";
import { Alert, Button, Card, formatDate } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const AppealDialog = lazy(() => import("./Appeal"));

export const gradeColor = (p: number | null) => (p === null ? "bg-slate-300" : p >= 85 ? "bg-emerald-500" : p >= 70 ? "bg-sky-500" : p >= 55 ? "bg-amber-500" : "bg-red-500");
const fmt = (n: number | null | undefined, digits = 0) => (n === null || n === undefined || Number.isNaN(n) ? "–" : n.toFixed(digits).replace(/\.0+$/, ""));
const text = (html?: string) => (html ? new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "" : "");

/** Students' grade report for one course, with the "what do I need on the exam" calculator. */
export function CourseGrades({ courseId }: { courseId: string }) {
  const { t, i18n } = useTranslation();
  const items = useLiveQuery(() => db.grades.where("courseId").equals(courseId).toArray(), [courseId]);
  const rules = useQuotaRules(courseId);
  const model = useAllModels()[courseId];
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

  const card = <GradeSchemeCard courseId={courseId} items={items} rules={rules} blur={blur} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="w-full text-xs text-slate-500 sm:w-auto sm:flex-1"><AppIcon n="lock" /> {t("grades.privateNote")}</p>
        <Button variant="subtle" className="!py-1 text-xs" onClick={() => setKV("grades.hidden", !hidden)}>{hidden ? <><AppIcon n="eye" /> {t("grades.show")}</> : <><AppIcon n="eyeOff" /> {t("grades.hide")}</>}</Button>
        <Button variant="subtle" className="!py-1 text-xs" onClick={refresh} disabled={busy}><span aria-hidden className={busy ? "inline-block animate-spin" : ""}><AppIcon n="refresh" /></span>{t("grades.refresh")}</Button>
      </div>
      {err && <Alert tone="error">{err}</Alert>}

      {/* Once the student set how the grade is made, that is the answer, so it comes first; before that, Moodle's own numbers do. */}
      {model && card}
      {!leaves.length ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <IconBadge n="chart" tone="mint" size={56} className="animate-float" />
          <p className="max-w-sm text-sm text-slate-500">{t("grades.emptyCourse")}</p>
        </div>
      ) : (
        <>
          {!model && <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label={t("grades.moodleTotal")} value={fmt(st.moodleTotal, 1)} blur={blur}
              note={st.graded < st.items && st.moodleTotal !== null ? t("grades.moodleTotalNote") : undefined} />
            <Stat label={t("grades.soFar")} value={st.graded ? fmt(st.soFar, 1) : "—"} blur={blur} hint={t("grades.soFarHint")}
              note={!st.graded ? t("grades.noneYet") : st.graded < st.items ? t("grades.basedOn", { x: st.graded, y: st.items, z: st.items - st.graded }) : undefined} />
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <div className="text-xs text-slate-500">{t("grades.gradedShare")}</div>
              <div className="mt-1 text-2xl font-extrabold text-brand-800">{fmt(st.gradedShare * 100)}%</div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-700 transition-all duration-700" style={{ width: `${Math.min(100, st.gradedShare * 100)}%` }} /></div>
            </div>
          </div>}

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
        </>
      )}
      {!model && card}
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
    <li className={`px-4 py-3 ${inCategory ? "ps-8" : ""} ${g.isNew ? "bg-amber-50" : ""}`}>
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
        {p !== null && <button type="button" className="act" onClick={() => setAppeal(true)}><AppIcon n="write" /> {t("appeal.short")}</button>}
        {fb && <button className="act" onClick={() => setOpen(!open)} aria-expanded={open}><AppIcon n="chat" /> {t("grades.feedback")}</button>}
      </div>
      {appeal && <Suspense fallback={null}><AppealDialog courseId={g.courseId} item={g.name || t("grades.item")} grade={p === null ? undefined : `${fmt(g.raw, 2)}/${fmt(g.max, 2)}`} onClose={() => setAppeal(false)} /></Suspense>}
      {open && fb && <p className={`prose-pre mt-2 animate-fade-up rounded-xl bg-slate-50 p-3 text-sm text-slate-700 ${blur}`}>{fb}</p>}
    </li>
  );
}
