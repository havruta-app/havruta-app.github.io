import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { getKV, setKV, type Grade } from "../db/db";
import { isLeaf } from "../grades/calc";
import type { QuotaRules } from "../grades/quota";
import { COMPONENT_KINDS, courseGrade, examScore, examWeight, gradeOf, part, PRESETS, SITTINGS, solveRequiredFinalExam, sumOf, withAssumed, withParts, type Bucket, type ComponentKind, type CourseGradeScheme, type GradeComponent } from "../grades/scheme";
import { GradeMatrix } from "./GradeMatrix";
import { Num, Pair, SittingInputs } from "./SittingInputs";
import { updateScheme, useScheme } from "./useScheme";
import { Alert, Button, Card, Select } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const ICON: Record<ComponentKind, string> = { homework: "pencil", midterm: "clipboard", lab: "flask", project: "folder", quiz: "check", other: "copy" };
const show = (n: number | null | undefined, d = 0) => (n === null || n === undefined ? "–" : n.toFixed(d).replace(/\.0+$/, ""));

/** How this course's grade is made, what it comes to, and what is needed on the exam. */
export function GradeSchemeCard({ courseId, items, rules, blur }: { courseId: string; items: Grade[]; rules: QuotaRules; blur: string }) {
  const { t } = useTranslation();
  const got = useScheme(courseId);
  const now = useMemo(() => (got ? gradeOf(got.model, items, rules) : null), [got, items, rules]);
  if (!got || !now) return null;
  const s = got.model, set = (f: (x: CourseGradeScheme) => CourseGradeScheme) => void updateScheme(courseId, f);
  const setPart = (id: string, p: Partial<GradeComponent>) => set((x) => ({ ...x, components: x.components.map((c) => (c.id === id ? { ...c, ...p } : c)) }));
  const add = (k: ComponentKind) => set((x) => { const c = part(k, Math.min(k === "midterm" ? 20 : 10, examWeight(x)), k === "midterm" ? "protective" : "mandatory", x.components.map((y) => y.id)); const at = k === "homework" ? 0 : k === "midterm" ? x.components.filter((y) => y.kind === "homework").length : x.components.length; return { ...x, components: [...x.components.slice(0, at), c, ...x.components.slice(at)] }; });
  const nameOf = (c: GradeComponent) => c.label || t(`scheme.kind.${c.kind}`);
  const sum = sumOf(s.components), wE = examWeight(s), leaves = items.filter(isLeaf);
  const same = (p: (typeof PRESETS)[number]) => p.parts.length === s.components.length && p.parts.every(([k, w, r], i) => s.components[i].kind === k && s.components[i].weight === w && s.components[i].rule === r);
  const fresh = !got.saved && !s.components.length;

  return (
    <div data-scheme-card><Card className="space-y-4">
      <div className="flex items-start gap-3">
        <IconBadge n="scale" tone="violet" size={40} />
        <div className="min-w-0 flex-1"><h3 className="text-lg font-bold">{t("scheme.title")}</h3><p className="text-sm text-slate-600">{t("scheme.intro")}</p></div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t("scheme.presets")}>
        {PRESETS.map((p) => { const on = got.saved && same(p); return (
          <button key={p.id} type="button" aria-pressed={on} onClick={() => set((x) => withParts(x, p.parts.map(([kind, weight, rule]) => ({ kind, weight, rule }))))}
            className={`min-h-10 rounded-xl px-3 py-1.5 text-start text-xs font-medium transition ${on ? "bg-brand-700 text-white" : "bg-slate-50 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"}`}>{t(`scheme.preset.${p.id}`)}</button>); })}
      </div>
      {!got.saved && !fresh && <div data-scheme-suggested className="flex flex-wrap items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900"><AppIcon n="info" /><span className="min-w-48 flex-1">{t("scheme.suggested")}</span><Button className="!py-1.5 text-sm" onClick={() => set((x) => x)}>{t("scheme.confirm")}</Button></div>}

      <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl ring-1 ring-slate-200">
        {s.components.map((c) => <Row key={c.id} c={c} name={nameOf(c)} bucket={now.buckets[c.id]} blur={blur} set={(p) => setPart(c.id, p)} remove={() => set((x) => ({ ...x, components: x.components.filter((y) => y.id !== c.id) }))} />)}
        <li className="flex flex-wrap items-center gap-2 px-3 py-2">
          {(["homework", "midterm"] as const).filter((k) => !s.components.some((c) => c.kind === k)).map((k) => <Button key={k} variant="subtle" className="!py-1.5 text-sm" onClick={() => add(k)}><AppIcon n="plus" /> {t(`scheme.add.${k}`)}</Button>)}
          <Select aria-label={t("scheme.add.other")} value="" onChange={(e) => { if (e.target.value) add(e.target.value as ComponentKind); }} className="!w-auto !py-1.5 text-sm">
            <option value="">{t("scheme.add.other")}</option>
            {COMPONENT_KINDS.filter((k) => k !== "midterm" && k !== "homework").map((k) => <option key={k} value={k}>{t(`scheme.kind.${k}`)}</option>)}
          </Select>
        </li>
        <li data-part="exam" className="space-y-3 bg-slate-50 px-3 py-3">
          <div className="flex items-center gap-2"><AppIcon n="cap" /><span className="flex-1 font-semibold">{t("scheme.final")}</span>
            <span data-base-weight className={`rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${sum > 100 ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{t("scheme.base", { w: show(wE, 1) })}</span></div>
          <SittingInputs exam={s.finalExam} moodle={Object.fromEntries(SITTINGS.flatMap((k) => (now.buckets[k]?.score != null ? [[k, now.buckets[k].score!]] : [])))} blur={blur} onChange={(p) => set((x) => ({ ...x, finalExam: { ...x.finalExam, ...p } }))} />
          <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">{t("scheme.min")}<Num className="w-16" label={t("scheme.min")} value={s.finalExam.minExamGrade} onChange={(n) => set((x) => ({ ...x, finalExam: { ...x.finalExam, minExamGrade: n || undefined } }))} /></label>
        </li>
      </ul>
      {sum > 100 && <Alert tone="error">{t("scheme.over", { sum: show(sum, 1) })}</Alert>}

      {!fresh && <Breakdown s={s} g={now.grade} nameOf={nameOf} blur={blur} taken={SITTINGS.filter((k) => now.finalExam.sittings[k] !== undefined).map((k) => ({ k, v: now.finalExam.sittings[k]! }))} />}
      {leaves.length > 0 && <Placement s={s} leaves={leaves} bucketOf={now.bucketOf} loose={now.loose.length} nameOf={nameOf} set={set} />}
      {!fresh && wE > 0 && sum <= 100 && <Need courseId={courseId} s={s} parts={now.parts} nameOf={nameOf} />}
    </Card></div>
  );
}

function Row({ c, name, bucket, blur, set, remove }: { c: GradeComponent; name: string; bucket?: Bucket; blur: string; set: (p: Partial<GradeComponent>) => void; remove: () => void }) {
  const { t } = useTranslation();
  const auto = bucket?.score, counted = bucket ? bucket.graded - bucket.dropped.size : 0;
  return (
    <li data-part={c.kind} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3">
      <span className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1"><AppIcon n={ICON[c.kind]} />
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold" dir="auto">{name}</span>
          <span className="block text-xs text-slate-600">{c.source === "manual" ? (auto != null ? <span className={blur}>{t("scheme.typedOver", { v: show(auto, 1) })}</span> : t("scheme.typed"))
            : auto == null ? t("scheme.noScore") : bucket!.dropped.size ? t("scheme.bestOf", { n: counted, of: bucket!.graded }) : t("scheme.fromMoodle", { count: counted })}</span></span>
        <button type="button" onClick={remove} aria-label={t("scheme.remove", { name })} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-red-700 sm:order-last"><AppIcon n="x" /></button></span>
      <label className="flex items-center gap-1.5 text-xs text-slate-600">{t("scheme.score")}<Num className={`w-16 ${blur}`} label={`${t("scheme.score")}: ${name}`} value={c.source === "manual" ? c.manualScore : undefined} hint={auto} onChange={(n) => set(n === undefined ? { source: "moodle", manualScore: undefined } : { source: "manual", manualScore: n })} /></label>
      <label className="flex items-center gap-1 text-xs text-slate-600"><Num className="w-14" label={`${t("scheme.weight")}: ${name}`} value={c.weight} onChange={(n) => set({ weight: n ?? 0 })} />%</label>
      <Pair label={`${t("scheme.rule")}: ${name}`} value={c.rule} onChange={(rule) => set({ rule })} items={[{ id: "protective", label: t("scheme.protective"), title: t("scheme.protectiveHint") }, { id: "mandatory", label: t("scheme.mandatory"), title: t("scheme.mandatoryHint") }]} />
    </li>
  );
}

function Breakdown({ s, g, nameOf, blur, taken }: { s: CourseGradeScheme; g: ReturnType<typeof courseGrade>; nameOf: (c: GradeComponent) => string; blur: string; taken: { k: string; v: number }[] }) {
  const { t } = useTranslation();
  const used = taken.length ? (s.finalExam.sittingPolicy === "best" ? taken.reduce((a, b) => (b.v > a.v ? b : a)) : taken[taken.length - 1]) : null;
  const chip = "rounded-full px-2.5 py-1 text-xs";
  return (
    <div data-testid="scheme" aria-live="polite" className={`space-y-2 rounded-2xl p-4 ${g.failedMinExam ? "bg-red-50 text-red-900" : "bg-brand-50 text-slate-800"}`}>
      <p className="flex items-baseline gap-2"><span className="text-sm">{t(g.final !== null ? "scheme.estimate" : "scheme.soFar")}</span><b className={`text-3xl font-extrabold tabular-nums ${blur}`} data-final>{show(g.final ?? g.partial)}</b></p>
      <p className={`flex flex-wrap gap-1.5 ${blur}`}>
        {g.parts.map((p, i) => { const c = s.components[i], off = g.exam !== null && !p.activated && p.score !== null; return (
          <span key={p.id} data-chip={c.kind} className={`${chip} ${off ? "bg-white/60 text-slate-600" : p.score === null ? "bg-amber-50 text-amber-900" : "bg-white text-slate-800"}`}>
            <b>{nameOf(c)} {show(p.score, 1)}</b> · {p.score === null ? t("scheme.missing", { w: p.baseWeight }) : off ? t(g.failedMinExam ? "scheme.offMin" : "scheme.off") : <>{p.effectiveWeight}% {t(`scheme.${p.rule}`)}{p.rule === "protective" && g.exam !== null && <> <AppIcon n="check" /></>}</>}</span>); })}
        <span data-chip="exam" className={`${chip} bg-white`}><b>{used ? `${t(`scheme.sitting.${used.k}`)} ${show(used.v, 1)}` : t("scheme.final")}</b> · {show(g.examEffectiveWeight, 1)}%</span>
      </p>
      {g.failedMinExam ? <p className="text-sm font-semibold">{t("scheme.failed", { min: s.finalExam.minExamGrade })}</p> : g.missing.length > 0 && <p className="text-xs">{t("scheme.partial")}</p>}
    </div>
  );
}

function Placement({ s, leaves, bucketOf, loose, nameOf, set }: { s: CourseGradeScheme; leaves: Grade[]; bucketOf: Record<number, string>; loose: number; nameOf: (c: GradeComponent) => string; set: (f: (x: CourseGradeScheme) => CourseGradeScheme) => void }) {
  const { t } = useTranslation();
  const missing = (["homework", "midterm"] as const).filter((k) => !s.components.some((c) => c.kind === k));
  const move = (id: number, to: string) => set((x) => {
    const placed = { ...x.placed };
    if (to === "auto") delete placed[id]; else placed[id] = to;
    const kind = missing.find((k) => k === to);
    return { ...x, placed, components: kind && !x.components.some((c) => c.id === kind) ? [...x.components, part(kind, 0, "protective")] : x.components };
  });
  return (
    <details data-placement className="rounded-2xl px-3 py-2 ring-1 ring-slate-200">
      <summary className="cursor-pointer py-1 text-sm font-semibold">{t("scheme.place")}{loose > 0 && s.components.length > 0 && <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">{t("scheme.loose", { count: loose })}</span>}</summary>
      <p className="mt-1 text-xs text-slate-600">{t("scheme.placeHint")}</p>
      <ul className="mt-2 divide-y divide-slate-100">{leaves.map((g) => (
        <li key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"><span className="min-w-40 flex-1 break-words" dir="auto">{g.name || t("grades.item")}</span>
          <Select aria-label={`${t("scheme.place")}: ${g.name}`} value={s.placed?.[g.itemId] ? bucketOf[g.itemId] : "auto"} onChange={(e) => move(g.itemId, e.target.value)} className="!w-auto max-w-full !py-1.5 text-sm">
            <option value="auto">{t("scheme.auto", { to: bucketOf[g.itemId] === "ignore" ? t("scheme.ignore") : placeName(bucketOf[g.itemId], s, nameOf, t) })}</option>
            {s.components.map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}
            {missing.map((k) => <option key={k} value={k}>{t(`scheme.kind.${k}`)}</option>)}
            {SITTINGS.map((k) => <option key={k} value={k}>{t(`scheme.sitting.${k}`)}</option>)}
            <option value="ignore">{t("scheme.ignore")}</option>
          </Select></li>))}</ul>
    </details>
  );
}
const placeName = (to: string, s: CourseGradeScheme, nameOf: (c: GradeComponent) => string, t: (k: string) => string) => { const c = s.components.find((x) => x.id === to); return c ? nameOf(c) : t(`scheme.sitting.${to}`); };

function Need({ courseId, s, parts, nameOf }: { courseId: string; s: CourseGradeScheme; parts: ReturnType<typeof gradeOf>["parts"]; nameOf: (c: GradeComponent) => string }) {
  const { t } = useTranslation();
  const [target, setTarget] = useState(55), [assume, setAssume] = useState(80), [tryExam, setTry] = useState(80);
  useEffect(() => { void getKV<{ target?: number } | null>(`grades.calc.${courseId}`, null).then((c) => { if (c?.target !== undefined) setTarget(c.target); }); }, [courseId]);
  const pick = (n: number) => { setTarget(n); void getKV<object>(`grades.calc.${courseId}`, {}).then((c) => setKV(`grades.calc.${courseId}`, { ...c, target: n })); };
  const open = parts.some((p) => p.score === null && p.weight > 0), full = withAssumed(parts, open ? assume : null), min = s.finalExam.minExamGrade;
  const r = solveRequiredFinalExam(full, target, min), would = courseGrade(full, tryExam, min);
  if (!r) return null;
  const exact = r.requiredExam === null ? null : Math.min(100, Math.ceil(r.requiredExam * 10 - 1e-6) / 10);
  const notes = full.flatMap((p, i) => { const c = s.components[i]; return p.rule !== "protective" || p.score === null || !p.weight ? [] : [t(r.activatedProtectiveIds.includes(p.id) ? "scheme.helps" : "scheme.wont", { name: nameOf(c), v: show(p.score, 1) })]; });
  return (
    <section className="space-y-4 border-t border-slate-100 pt-4" aria-label={t("grades.calcTitle")} data-need>
      <h3 className="text-lg font-bold"><AppIcon n="target" /> {t("grades.calcTitle")}</h3>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3 text-sm">
        <div className="space-y-1"><span className="font-medium text-slate-700">{t("grades.target")}</span>
          <span className="flex gap-1.5"><Num className="w-16" label={t("grades.target")} value={target} onChange={(n) => pick(n ?? 0)} />
            {[55, 70, 85, 90].map((v) => <button key={v} type="button" aria-pressed={target === v} onClick={() => pick(v)} className={`min-h-10 min-w-10 rounded-xl px-2 text-sm ${target === v ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`}>{v}</button>)}</span></div>
        {open && <label className="flex flex-col gap-1"><span className="font-medium text-slate-700">{t("scheme.assume")}</span><Num className="w-16" label={t("scheme.assume")} value={assume} onChange={(n) => setAssume(n ?? 0)} /></label>}
      </div>
      <div className={`rounded-2xl p-5 text-center ${r.status === "impossible" ? "bg-red-50 text-red-900" : r.status === "guaranteed" ? "bg-emerald-50 text-emerald-900" : "bg-slate-50"}`} data-required={exact ?? "none"}>
        {r.status === "impossible" ? <p className="font-bold">{t("scheme.impossible", { target, best: show(r.best, 1) })}</p>
          : r.status === "guaranteed" && !exact ? <p className="font-bold"><AppIcon n="party" /> {t("grades.alreadyThere", { target })}</p>
          : <><p className="text-sm">{t("grades.youNeed", { target })}</p><p className="text-5xl font-extrabold tabular-nums text-brand-800">{show(exact, 1)}</p>
            {r.byMinExam && <p className="mt-1 text-sm font-medium">{t("grades.byMinExam", { min })}</p>}
            <p className="mt-1 text-xs text-slate-600">{[t("grades.examShare", { w: show(r.effectiveFinalWeight, 1) }), ...notes].join(" · ")}</p></>}
      </div>
      <div className="space-y-1">
        <label className="flex items-center justify-between gap-3 text-sm"><span>{t("grades.ifIGet")} <b className="tabular-nums">{tryExam}</b></span><span>{t("grades.finalWouldBe")} <b className={`tabular-nums ${!would.failedMinExam && would.final! >= target ? "text-emerald-700" : "text-red-700"}`}>{show(would.final, 1)}</b></span></label>
        <input type="range" min={0} max={100} value={tryExam} onChange={(e) => setTry(Number(e.target.value))} className="w-full accent-brand-700" aria-label={t("grades.ifIGet")} />
        {would.failedMinExam && <p className="text-xs font-medium text-red-700">{t("grades.belowMin")}</p>}
      </div>
      <GradeMatrix parts={parts} minExam={min} />
      <p className="text-xs text-slate-600">{t("grades.calcNote")}</p>
    </section>
  );
}
/** The exam grade needed, for other screens (the exam tab). */
export function needOf(s: CourseGradeScheme, items: Grade[], rules: QuotaRules, target: number, assume = 80) {
  const g = gradeOf(s, items, rules);
  return { taken: examScore(g.finalExam) !== null, need: solveRequiredFinalExam(withAssumed(g.parts, assume), target, s.finalExam.minExamGrade) };
}
