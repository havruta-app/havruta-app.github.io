/**
 * My degree tree (#/degree): the courses from Moodle, by semester, with what each one needs and what opens next.
 * It builds itself; the student corrects what Moodle can't know (passed, not passed, not a course of the degree).
 */
import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";
import type { CourseMeta } from "../grades/calc";
import { finalOf } from "../grades/scheme";
import { allModels } from "../components/useScheme";
import { degreeOf } from "../grades/degrees";
import { useDegrees } from "../grades/degreeStore";
import { courseName, useCoursePrefs } from "../courses/prefs";
import { currentCourses, semKey } from "../courses/arrange";
import { codeForms, courseCodeOf } from "../mail/match";
import type { PlanCourse } from "../schedule/model";
import DegreeTree from "../schedule/DegreeTree";
import { accountLabel } from "../moodle/institutions";
import { degreeCatalog, HAS_PREREQS } from "../degree/catalogs";
import { semesterGraph, uniqueOwn, type Own } from "../degree/plan";
import { Alert, Button, Card, PageTitle } from "../components/ui";
import { Pill } from "../components/Tabs";
import { AppIcon } from "../components/ui/AppIcons";

const MARKS = "degree.marks", PLAN = "schedule.plan", OWN = "own";
/** What the student said about a course, by its code: passed, not passed, or not a course of the degree. */
type Marks = Record<string, "done" | "no" | "hide">;
interface Plan { codes?: string[]; source?: string; done?: string[]; extra?: { from: string; to: string }[] }
const NONE: PlanCourse[] = [], NO_LINES: { from: string; to: string }[] = [];

export default function DegreePage() {
  const { t, i18n } = useTranslation();
  const prefs = useCoursePrefs(), deg = useDegrees();
  const data = useLiveQuery(async () => {
    const [courses, accounts, grades, meta, marks, plan, models] = await Promise.all([db.courses.toArray(), db.accounts.toArray(), db.grades.toArray(), getKV<Record<string, CourseMeta>>("grades.meta", {}), getKV<Marks>(MARKS, {}), getKV<Plan | null>(PLAN, null), allModels()]);
    return { courses: courses.filter((c) => c.role !== "staff"), accounts, grades, meta, marks, plan, models };
  }, []);
  const [place, setPlace] = useState(""), [by, setBy] = useState<"semester" | "needs">("semester");

  // One tree for each place of study; a second year's Moodle of the same university joins the first.
  const shown = useMemo(() => (data?.courses ?? []).filter((c) => !prefs[c.id]?.removed && (!deg.multi || deg.view === "all" || degreeOf(c, deg.tracks) === deg.view)), [data, prefs, deg.multi, deg.view, deg.tracks]);
  const instOf = useMemo(() => { const m = new Map((data?.accounts ?? []).map((a) => [a.id, a.institutionId])); return (accountId: string) => (isDemo() ? "il-technion" : m.get(accountId) ?? OWN); }, [data]);
  const places = useMemo(() => {
    const n = new Map<string, number>(); for (const c of shown) n.set(instOf(c.accountId), (n.get(instOf(c.accountId)) ?? 0) + 1);
    return [...n].sort((a, b) => (a[0] === OWN ? 1 : b[0] === OWN ? -1 : b[1] - a[1])).map(([id]) => id);
  }, [shown, instOf]);
  const real = places.filter((p) => p !== OWN), here = places.includes(place) ? place : places[0] ?? "";
  const source = HAS_PREREQS[here];

  const [catalog, setCatalog] = useState<PlanCourse[] | null>(null), [failed, setFailed] = useState(false), [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true; setFailed(false); setCatalog(source ? null : NONE);
    if (source) degreeCatalog(source).then((c) => live && setCatalog(c), () => { if (live) { setCatalog(NONE); setFailed(true); } });
    return () => { live = false; };
  }, [source, again]);

  const built = useMemo(() => {
    if (!data || !catalog) return null;
    // Courses of the other degrees stay in the calculation: a prerequisite passed there still counts.
    const all = data.courses.filter((c) => !prefs[c.id]?.removed && (instOf(c.accountId) === here || (real.length === 1 && instOf(c.accountId) === OWN)));
    const now = new Set(currentCourses(all).map((c) => c.id)), index = new Map(catalog.map((c) => [c.code.replace(/\D/g, "") || c.code, c]));
    const degree = new Map<string, string>(), idOf = new Map<string, string>(), hidden: { code: string; name: string }[] = [], own: Own[] = [];
    for (const c of all) {
      const forms = codeForms(courseCodeOf(c)), known = forms.map((f) => index.get(f)).find(Boolean), code = known?.code ?? forms.find((f) => f.length === 8) ?? forms[0] ?? c.id;
      const mark = data.marks[code];
      if (mark === "hide") { if (!deg.multi || deg.view === "all" || degreeOf(c, deg.tracks) === deg.view) hidden.push({ code, name: courseName(c, prefs) }); continue; }
      const m = data.meta[c.id] ?? {}, { res: end, modelled } = finalOf(m, data.grades.filter((g) => g.courseId === c.id), undefined, data.models[c.id]), past = !now.has(c.id);
      const lost = past && (m.outcome === "fail" || (end.grade !== null && !end.earnsCredits && (modelled || !!(m.manual ?? m.attempts?.length))));
      const status = mark === "done" ? "done" : mark === "no" ? (past ? "failed" : "current") : lost ? "failed" : past || end.earnsCredits && (modelled || !!(m.manual ?? m.attempts?.length ?? m.outcome)) ? "done" : "current";
      own.push({ code, name: courseName(c, prefs), semester: semKey(c), status }); idOf.set(code, c.id);
      if (deg.multi) degree.set(code, degreeOf(c, deg.tracks));
    }
    const list = uniqueOwn(own), have = new Set(list.map((o) => o.code));
    for (const code of data.plan?.done ?? []) if (!have.has(code)) { have.add(code); list.push({ code, name: index.get(code)?.name ?? code, semester: "", status: "done" }); }
    if (data.plan?.source === source) for (const code of data.plan?.codes ?? []) { const c = index.get(code.replace(/\D/g, "")); if (c && !have.has(c.code)) { have.add(c.code); list.push({ code: c.code, name: c.name, semester: "", status: "planned" }); } }
    return { own: list, hidden, degree, idOf };
  }, [data, catalog, prefs, here, real.length, instOf, deg.multi, deg.view, deg.tracks, source]);

  const extra = data?.plan?.extra ?? NO_LINES;
  const setPlan = async (p: Partial<Plan>) => { const cur = await getKV<Plan | null>(PLAN, null); await setKV(PLAN, { ...(cur ?? { source: "manual", sem: "", codes: [], manual: [], locked: {} }), ...p }); };
  const mark = async (code: string, m: Marks[string] | null) => { const cur = { ...(await getKV<Marks>(MARKS, {})) }; if (m) cur[code] = m; else delete cur[code]; await setKV(MARKS, cur); };
  const other = useMemo(() => (deg.multi && deg.view !== "all" ? (code: string) => { const d = built?.degree.get(code); return d && d !== deg.view ? d : undefined; } : undefined), [deg.multi, deg.view, built]);
  const graph = useMemo(() => (built && by === "semester" ? semesterGraph({ own: built.own, catalog: catalog ?? NONE, extra, other }) : undefined), [built, by, catalog, extra, other]);
  const basket = useMemo((): PlanCourse[] => (built?.own ?? []).filter((o) => o.status !== "done").map((o) => ({ ...(catalog?.find((c) => c.code === o.code) ?? { code: o.code, groups: [] }), name: o.name })), [built, catalog]);
  const passed = useMemo(() => new Set((built?.own ?? []).filter((o) => o.status === "done").map((o) => o.code)), [built]);
  const has = useMemo(() => (code: string) => passed.has(code), [passed]);
  const degrees = useMemo(() => (deg.multi && deg.active ? { tracks: deg.tracks, view: deg.view, onView: (v: string) => void deg.setView(v), of: (code: string) => built?.degree.get(code) } : undefined), [deg.multi, deg.tracks, deg.view, built]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data || !deg.ready) return null;
  const mine = (built?.own ?? []).filter((o) => !other?.(o.code)), count = (...s: Own["status"][]) => mine.filter((o) => s.includes(o.status)).length;
  const nameOf = (p: string) => (p === OWN ? t("degree.ownCourses") : accountLabelOf(p));
  const accountLabelOf = (id: string) => { const a = data.accounts.find((x) => x.institutionId === id); return a ? accountLabel(a, i18n.language).replace(/\s*\b20\d\d(\/\d+)?$/, "") : id; };
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <PageTitle n="nodes" tone="violet">{t("degree.title")}</PageTitle>
        <p className="mt-1 text-sm text-slate-600">{t("degree.intro")}</p>
      </div>
      {places.length > 1 && !(real.length === 1) && <Seg label={t("degree.place")} value={here} onChange={setPlace} items={places.map((p) => ({ id: p, label: nameOf(p) }))} />}
      {!shown.length && !degrees ? <Card><p className="text-sm text-slate-600">{t("degree.empty")}</p><Button className="mt-2" onClick={() => { location.hash = "#/connect"; }}>{t("degree.connect")}</Button></Card>
        : !built ? <div className="h-64 animate-pulse rounded-2xl bg-slate-100" /> : <>
          <div className="flex flex-wrap items-center gap-2 text-sm" data-degree-counts>
            <span className="pill-ok rounded-full px-2.5 py-1 text-xs font-medium"><AppIcon n="check" /> {t("degree.done", { count: count("done") })}</span>
            <span className="pill-info rounded-full px-2.5 py-1 text-xs font-medium"><AppIcon n="book" /> {t("degree.now", { count: count("current") })}</span>
            {count("planned") > 0 && <span className="pill-quiet rounded-full px-2.5 py-1 text-xs font-medium"><AppIcon n="grid" /> {t("degree.planned", { count: count("planned") })}</span>}
            {count("failed") > 0 && <span className="pill-warn rounded-full px-2.5 py-1 text-xs font-medium"><AppIcon n="refresh" /> {t("degree.failed", { count: count("failed") })}</span>}
            {source && <span className="ms-auto"><Seg label={t("degree.layout")} value={by} onChange={(v) => setBy(v as "semester" | "needs")} items={[{ id: "semester", label: t("degree.bySemester") }, { id: "needs", label: t("degree.byNeeds") }]} /></span>}
          </div>
          {failed && <Alert tone="warn">{t("degree.noCatalog")} <button type="button" className="font-medium underline" onClick={() => setAgain((n) => n + 1)}>{t("degree.retry")}</button></Alert>}
          {!source && <Alert tone="info">{t("degree.noPrereqs")}</Alert>}
          <DegreeTree basket={basket} catalog={catalog ?? NONE} has={has} extra={extra} onExtra={(e) => void setPlan({ extra: e })} degrees={degrees} graph={graph}
            actions={(code) => {
              const o = built.own.find((x) => x.code === code); if (!o || o.status === "planned") return null;
              const id = built.idOf.get(code), m = data.marks[code];
              return <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={t("degree.fix")}>
                {id && <a className="act" href={`#/course/${encodeURIComponent(id)}`}><AppIcon n="book" /> {t("degree.open")}</a>}
                {o.status === "done" ? <button type="button" className="act" onClick={() => void (id ? mark(code, "no") : setPlan({ done: (data.plan?.done ?? []).filter((x) => x !== code) }))}><AppIcon n="x" /> {t("degree.notPassed")}</button>
                  : <button type="button" className="act" onClick={() => void mark(code, "done")}><AppIcon n="check" /> {t("degree.passed")}</button>}
                {m && m !== "hide" && <button type="button" className="act" onClick={() => void mark(code, null)}><AppIcon n="undo" /> {t("degree.auto")}</button>}
                {id && <button type="button" className="act" onClick={() => void mark(code, "hide")}><AppIcon n="eye" /> {t("degree.notMine")}</button>}
              </div>;
            }} />
          {built.hidden.length > 0 && <details className="text-sm text-slate-600"><summary className="cursor-pointer">{t("degree.hidden", { count: built.hidden.length })}</summary>
            <ul className="mt-1 space-y-1">{built.hidden.map((h) => <li key={h.code} className="flex items-center gap-2"><span dir="auto">{h.name}</span><button type="button" className="act" onClick={() => void mark(h.code, null)}>{t("degree.back")}</button></li>)}</ul></details>}
        </>}
    </div>
  );
}

function Seg({ label, value, onChange, items }: { label: string; value: string; onChange: (v: string) => void; items: { id: string; label: string }[] }) {
  return <div role="group" aria-label={label} className="no-print seg w-fit max-w-full text-sm"><Pill at={value} />
    {items.map((x) => <button key={x.id} type="button" aria-pressed={value === x.id} onClick={() => onChange(x.id)} className={`relative min-h-9 max-w-[14rem] shrink-0 truncate rounded-lg px-3 font-medium transition ${value === x.id ? "text-slate-900" : "text-slate-600 hover:text-slate-900"}`}>{x.label}</button>)}</div>;
}
