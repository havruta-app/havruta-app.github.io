/** Trying a factor on the class. Grades are held in memory only (staff/ram.ts): nothing is written to storage, logs or the network. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Account, Course } from "../db/db";
import { isDemo } from "../demo/mode";
import { parseCsv } from "../lib/csv";
import { demoClass, loadClassItems, noPermission, type ClassGrades } from "../staff/classGrades";
import { useRam } from "../staff/ram";
import { LoadedAt } from "./LoadedAt";
import { applyFactor, buckets, compileExpr, DEFAULT_OPTS, gradeColumns, kpis, moodleFormula, saved, type Curve, type FactorOpts } from "../staff/factor";
import { toast } from "./fx";
import { Alert, Button, Card, errMsg, Input, Select } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const KINDS = ["none", "add", "mul", "sqrt", "linear", "expr"] as const;
type Kind = (typeof KINDS)[number];
type Set = { name: string; values: number[]; min?: number; max?: number };

export default function FactorLab({ course, account }: { course: Course; account?: Account }) {
  const { t } = useTranslation();
  const id = course.id;
  // What the class snapshot loaded is here too, and the other way round.
  const [cls, setCls] = useRam<ClassGrades | null>(`class:${id}`, null);
  /** A file, or the demo class. */
  const [own, setOwn] = useRam<Set[] | null>(`factor.own:${id}`, () => (isDemo() ? [{ name: t("factor.demoExam"), values: demoClass() }] : null));
  const sets = useMemo<Set[]>(() => own ?? (cls?.items ?? []).map((i) => ({ name: i.name, min: i.min, max: i.max, values: i.values.filter((v): v is number => v !== null) })).filter((i) => i.values.length > 1), [own, cls]);
  const [picked, setSel] = useRam(`factor.sel:${id}`, 0), sel = picked < sets.length ? picked : 0;
  const [kind, setKind] = useRam<Kind>(`factor.kind:${id}`, "add");
  const [p, setP] = useRam(`factor.p:${id}`, { c: 5, k: 1.05, a: 10, b: 0, lo: 40, hi: 100, src: "10*sqrt(x)" });
  const [o, setO] = useRam<FactorOpts>(`factor.o:${id}`, DEFAULT_OPTS);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [over, setOver] = useState(false);

  const before = sets[sel]?.values ?? [];
  const curve = useMemo<Curve>(() => (kind === "none" ? { kind } : kind === "add" ? { kind, c: p.c } : kind === "mul" ? { kind, k: p.k } : kind === "sqrt" ? { kind, a: p.a, b: p.b } : kind === "linear" ? { kind, lo: p.lo, hi: p.hi } : { kind, src: p.src }), [kind, p]);
  const badExpr = useMemo(() => { if (kind !== "expr") return false; try { compileExpr(p.src); return false; } catch { return true; } }, [kind, p.src]);
  const after = useMemo(() => applyFactor(before, badExpr ? { kind: "none" } : curve, o), [before, curve, o, badExpr]);
  const A = kpis(before, o.pass), B = kpis(after, o.pass), up = saved(before, after, o.pass);

  async function load() {
    if (!account) return;
    setBusy(true); setErr("");
    try {
      const items = await loadClassItems(course, account, t("staffTools.health.courseTotal"));
      setCls({ items, at: Date.now() }); setOwn(null); setSel(0);
      if (!items.some((i) => i.values.filter((v) => v !== null).length > 1)) setErr(t("staffTools.health.none"));
    } catch (e) { setErr(noPermission(e) ? t("factor.noPermission") : errMsg(e)); } finally { setBusy(false); }
  }
  async function file(f?: File) {
    if (!f) return;
    setErr("");
    if (f.size > 5_000_000) { setErr(t("factor.badFile")); return; }
    const cols = gradeColumns(parseCsv(await f.text()));
    if (!cols.length) { setErr(t("factor.badFile")); return; }
    setOwn(cols); setSel(cols.length - 1);
  }
  const copy = (text: string, done: string) => void navigator.clipboard.writeText(text).then(() => toast(done), () => setErr(t("factor.copyFailed")));
  const f1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "—");
  const rows = [["mean", A.mean, B.mean, ""], ["median", A.median, B.median, ""], ["std", A.std, B.std, ""], ["pass", A.pass, B.pass, "%"], ["top", A.top, B.top, "%"]] as const;
  const num = (key: "c" | "k" | "a" | "b" | "lo" | "hi", label: string, step = 1) => (
    <label className="flex items-center gap-2 text-sm text-slate-700">{label}
      <Input type="number" step={step} dir="ltr" value={p[key]} className="!w-24 text-center" onChange={(e) => { const n = e.target.valueAsNumber; if (Number.isFinite(n)) setP({ ...p, [key]: n }); }} /></label>);
  const formula = () => moodleFormula(curve, o, before, { min: sets[sel].min ?? 0, max: sets[sel].max ?? 100 });
  const summary = () => [`${t("factor.title")} · ${sets[sel].name}`, `n = ${A.n}`, ...rows.map(([k, a, b, u]) => `${t(`factor.kpi.${k}`)}: ${f1(a)}${u} → ${f1(b)}${u}`), `${t("factor.saved")}: ${up}`].join("\n");

  return (
    <Card className={`space-y-4 ${over ? "ring-2 ring-brand-500" : ""}`}>
      <div className="flex flex-wrap items-center gap-2" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void file(e.dataTransfer.files[0]); }}>
        <h3 className="font-bold text-slate-900"><AppIcon n="ruler" /> {t("factor.title")}</h3>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800"><AppIcon n="lock" /> {t("factor.ram")}</span>
        <span className="flex w-full flex-wrap gap-2">
          {!isDemo() && <Button onClick={() => void load()} disabled={busy || !account}>{busy ? t("common.loading") : cls ? <><AppIcon n="refresh" /> {t("staffTools.health.reload")}</> : <><AppIcon n="download" /> {t("staffTools.health.load")}</>}</Button>}
          {cls && !own && <LoadedAt at={cls.at} />}
          <label className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"><AppIcon n="file" /> {t("factor.file")}
            <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(e) => { void file(e.target.files?.[0]); e.target.value = ""; }} /></label>
          {sets.length > 0 && <Button variant="ghost" onClick={() => { setOwn(null); setCls(null); setSel(0); }}><AppIcon n="trash" /> {t("factor.clear")}</Button>}
        </span>
      </div>
      {err && <Alert tone="warn">{err}</Alert>}
      {!before.length ? <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{t("factor.empty")}</p> : <>
        {sets.length > 1 && <Select value={sel} onChange={(e) => setSel(Number(e.target.value))} aria-label={t("staffTools.health.item")}>{sets.map((s, i) => <option key={i} value={i}>{s.name} ({s.values.length})</option>)}</Select>}
        <div className="space-y-3 rounded-xl bg-slate-50 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <Select value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label={t("factor.curve")} className="!w-auto">{KINDS.map((k) => <option key={k} value={k}>{t(`factor.kind.${k}`)}</option>)}</Select>
            {kind === "add" && <>{num("c", "+")}<input type="range" min={-10} max={30} value={p.c} onChange={(e) => setP({ ...p, c: Number(e.target.value) })} aria-label={t("factor.kind.add")} className="min-w-40 flex-1" /></>}
            {kind === "mul" && <>{num("k", "×", 0.01)}<input type="range" min={0.8} max={1.5} step={0.01} value={p.k} onChange={(e) => setP({ ...p, k: Number(e.target.value) })} aria-label={t("factor.kind.mul")} className="min-w-40 flex-1" /></>}
            {kind === "sqrt" && <>{num("a", "a", 0.1)}{num("b", "b")}<span className="text-xs text-slate-500" dir="ltr">a·√x + b</span></>}
            {kind === "linear" && <>{num("lo", t("factor.newMin"))}{num("hi", t("factor.newMax"))}</>}
            {kind === "expr" && <Input dir="ltr" maxLength={200} spellCheck={false} value={p.src} onChange={(e) => setP({ ...p, src: e.target.value })} aria-label={t("factor.kind.expr")} aria-invalid={badExpr} className="min-w-48 flex-1 font-mono" />}
          </div>
          {kind === "expr" && <p className={`text-xs ${badExpr ? "text-red-700" : "text-slate-500"}`}>{t(badExpr ? "factor.badExpr" : "factor.exprHint")}</p>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-700">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={o.cap} onChange={(e) => setO({ ...o, cap: e.target.checked })} />{t("factor.cap")}</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={o.round} onChange={(e) => setO({ ...o, round: e.target.checked })} />{t("factor.round")}</label>
            <label className="flex items-center gap-1.5">{t("factor.pass")}<Input type="number" dir="ltr" value={o.pass} className="!w-20 text-center" onChange={(e) => { const n = e.target.valueAsNumber; if (n >= 0 && n <= 100) setO({ ...o, pass: n }); }} /></label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={o.bumpFrom !== null} onChange={(e) => setO({ ...o, bumpFrom: e.target.checked ? Math.max(0, o.pass - 2) : null })} />{t("factor.bump", { pass: o.pass })}</label>
            {o.bumpFrom !== null && <Input type="number" dir="ltr" value={o.bumpFrom} aria-label={t("factor.bumpFrom")} className="!w-20 text-center" onChange={(e) => { const n = e.target.valueAsNumber; if (n >= 0 && n <= 100) setO({ ...o, bumpFrom: n }); }} />}
          </div>
        </div>
        <Bars before={buckets(before)} after={buckets(after)} />
        <dl className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3 lg:grid-cols-6">
          {rows.map(([k, a, b, u]) => { const d = Math.round((b - a) * 10) / 10; return (
            <div key={k} className="rounded-xl bg-slate-50 p-2"><dt className="text-xs text-slate-500">{t(`factor.kpi.${k}`)}</dt>
              <dd className="tabular-nums" dir="ltr"><bdi dir="ltr" className="block text-xs text-slate-500">{f1(a)}{u} →</bdi><b className="text-lg">{f1(b)}{u}</b>
                <span className={`block text-xs ${d ? (k !== "std" && d > 0 ? "text-emerald-700" : k !== "std" ? "text-red-700" : "text-slate-500") : "text-slate-500"}`}>{d > 0 ? "+" : ""}{d}</span></dd></div>); })}
          <div className="rounded-xl bg-emerald-50 p-2 text-emerald-900"><dt className="text-xs">{t("factor.saved")}</dt><dd className="text-2xl font-bold tabular-nums" data-testid="factor-saved">{up}</dd></div>
        </dl>
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <p className="text-sm font-medium text-slate-700">{t("factor.formula")}</p>
          <code dir="ltr" className="block break-all rounded-lg bg-slate-100 p-2 text-xs text-slate-800">{badExpr ? "—" : formula()}</code>
          <p className="text-xs text-slate-500">{t("factor.formulaHint")}{o.bumpFrom !== null && ` ${t("factor.noBump")}`}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="subtle" disabled={badExpr} onClick={() => copy(formula(), t("factor.copied"))}><AppIcon n="copy" /> {t("factor.copyFormula")}</Button>
            <Button variant="subtle" onClick={() => copy(summary(), t("factor.copied"))}><AppIcon n="copy" /> {t("factor.copySummary")}</Button>
          </div>
        </div>
      </>}
    </Card>
  );
}

function Bars({ before, after }: { before: number[]; after: number[] }) {
  const { t } = useTranslation();
  const peak = Math.max(1, ...before, ...after), h = (n: number) => (n / peak) * 120;
  return (
    <figure className="space-y-1">
      <figcaption className="flex flex-wrap gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-slate-300" />{t("factor.before")}</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-emerald-600" />{t("factor.after")}</span>
      </figcaption>
      <svg viewBox="0 0 400 156" className="w-full" direction="ltr" role="img" aria-label={t("factor.chart", { before: before.join(", "), after: after.join(", ") })}>
        <line x1={0} x2={400} y1={138} y2={138} className="stroke-slate-300" />
        {before.map((b, i) => (
          <g key={i}><title>{`${i * 10}–${i === 9 ? 100 : i * 10 + 9}: ${b} → ${after[i]}`}</title>
            <rect x={i * 40 + 3} y={138 - h(b)} width={34} height={h(b)} rx={3} className="fill-slate-300" />
            <rect x={i * 40 + 11} y={138 - h(after[i])} width={18} height={h(after[i])} rx={3} className="fill-emerald-600" style={{ transition: "y .25s, height .25s" }} />
            {after[i] > 0 && <text x={i * 40 + 20} y={134 - h(Math.max(b, after[i]))} textAnchor="middle" className="fill-slate-600 text-xs">{after[i]}</text>}
            <text x={i * 40 + 20} y={151} textAnchor="middle" className="fill-slate-500 text-xs">{i * 10}</text></g>
        ))}
      </svg>
    </figure>
  );
}
