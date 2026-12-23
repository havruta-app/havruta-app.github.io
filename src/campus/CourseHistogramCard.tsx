/**
 * How past classes did in this course: a bar for every grade range, or, where only summary numbers are published,
 * the lowest, median, average and highest grade on one line. Nothing shows for a course without data.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppIcon } from "../components/ui/AppIcons";
import { semLabel } from "../util/semester";
import { rowsFor } from "./data";
import { loadPack } from "./registry";
import { BUCKETS, type CampusId, type HistogramRow, type Histograms } from "./types";

const W = 300, H = 96;
function Bars({ buckets, label }: { buckets: number[]; label: string }) {
  const { t } = useTranslation();
  const top = Math.max(...buckets, 1), step = W / buckets.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={label} className="block w-full">
      <line x1="0" x2={W} y1={H} y2={H} stroke="var(--color-slate-200)" />
      {buckets.map((n, i) => {
        const h = n ? Math.max(3, (n / top) * (H - 16)) : 0;
        return (
          <g key={BUCKETS[i]}>
            <title>{t("campus.bucket", { range: BUCKETS[i], count: n })}</title>
            <rect x={i * step} y="0" width={step} height={H} fill="transparent" />
            <rect x={i * step + 3} y={H - h} width={step - 6} height={h} rx="3" fill={i < 2 ? "var(--color-slate-400)" : "var(--color-brand-600)"} />
            {n > 0 && <text x={i * step + step / 2} y={H - h - 4} textAnchor="middle" fontSize="9" fill="var(--color-slate-500)">{n}</text>}
            <text x={i * step + step / 2} y={H + 13} textAnchor="middle" fontSize="9" fill="var(--color-slate-500)">{BUCKETS[i].split("-")[0]}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Range({ row, label }: { row: HistogramRow; label: string }) {
  const [, , , , mean, median, min, max] = row, x = (v: number) => 8 + (v / 100) * (W - 16);
  return (
    <svg viewBox={`0 0 ${W} 44`} role="img" aria-label={label} className="block w-full">
      <line x1={x(0)} x2={x(100)} y1="18" y2="18" stroke="var(--color-slate-200)" strokeWidth="8" strokeLinecap="round" />
      {min !== null && max !== null && <line x1={x(min)} x2={x(max)} y1="18" y2="18" stroke="var(--color-brand-200)" strokeWidth="8" strokeLinecap="round" />}
      {median !== null && <line x1={x(median)} x2={x(median)} y1="8" y2="28" stroke="var(--color-slate-500)" strokeWidth="2" />}
      {mean !== null && <circle cx={x(mean)} cy="18" r="6" fill="var(--color-brand-600)" />}
      {[0, 60, 100].map((v) => <text key={v} x={x(v)} y="42" fontSize="9" textAnchor={v === 0 ? "start" : v === 100 ? "end" : "middle"} fill="var(--color-slate-500)">{v}</text>)}
    </svg>
  );
}

export default function CourseHistogramCard({ campus, code, bare, untitled }: { campus: CampusId; code: string; bare?: boolean; untitled?: boolean }) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<Histograms | null>(null);
  const [sem, setSem] = useState(""), [exam, setExam] = useState("");
  useEffect(() => {
    let live = true;
    setData(null);
    void loadPack(campus).then((p) => p.histogramLoader?.() ?? null).then((h) => { if (live) setData(h); }).catch(() => { /* offline before the first copy: no card */ });
    return () => { live = false; };
  }, [campus]);
  useEffect(() => { setSem(""); setExam(""); }, [campus, code]);
  const rows = data ? rowsFor(data, code) : [];
  if (!data || !rows.length) return null;
  const sems = [...new Set(rows.map((r) => r[0]))], s = sems.includes(sem) ? sem : sems[0], here = rows.filter((r) => r[0] === s), row = here.find((r) => r[1] === exam) ?? here[0];
  const [, kind, students, passed, mean, median, min, max, buckets] = row;
  const f = (n: number | null) => (n === null ? "—" : n.toLocaleString(i18n.language, { maximumFractionDigits: 1 }));
  const label = [t("campus.chart", { sem: semLabel(s, t), count: students }), mean !== null && `${t("campus.mean")} ${f(mean)}`, median !== null && `${t("campus.median")} ${f(median)}`, buckets && buckets.map((n, i) => `${BUCKETS[i]}: ${n}`).join(", ")].filter(Boolean).join(". ");
  const stat = (k: string, v: string) => <div className="min-w-0 rounded-xl bg-slate-50 px-2 py-1.5 text-center"><div className="text-base font-bold tabular-nums text-slate-900">{v}</div><div className="text-xs text-slate-500">{k}</div></div>;
  return (
    <section data-histogram className={bare ? "space-y-3 rounded-2xl border border-slate-200 p-4" : "space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm"} aria-label={t("campus.histogram")}>
      <div className="flex flex-wrap items-center gap-2">
        {!untitled && <h2 className="min-w-0 flex-1 text-sm font-semibold text-slate-800"><AppIcon n="chart" /> {t("campus.histogram")}</h2>}
        <select value={s} onChange={(e) => { setSem(e.target.value); setExam(""); }} aria-label={t("campus.semester")} className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm">
          {sems.map((x) => <option key={x} value={x}>{semLabel(x, t)}</option>)}
        </select>
      </div>
      {here.length > 1 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("campus.examKind")}>
          {here.map((r) => <button key={r[1]} type="button" aria-pressed={r[1] === kind} onClick={() => setExam(r[1])} className={`min-h-8 rounded-lg px-2 text-xs font-medium ${r[1] === kind ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-slate-100"}`}>{t(`campus.exam.${r[1]}`)}</button>)}
        </div>
      )}
      <div className="grid items-center gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 17rem), 1fr))" }}>
      <div dir="ltr" className="mx-auto w-full max-w-md">{buckets ? <Bars buckets={buckets} label={label} /> : <Range row={row} label={label} />}</div>
      <div className="grid grid-cols-3 gap-2">
        {stat(t("campus.mean"), f(mean))}{stat(t("campus.median"), f(median))}{stat(t("campus.passed"), passed === null ? "—" : `${Math.round((passed / students) * 100)}%`)}
      </div>
      </div>
      {!buckets && <p className="text-xs text-slate-500">{t("campus.rangeHint", { min: f(min), max: f(max) })}</p>}
      <p className="text-xs leading-relaxed text-slate-500">
        {t("campus.students", { count: students })}{passed !== null && <> · {t("campus.failed", { count: students - passed })}</>} · {t("campus.source")}{" "}
        <a href={data.source.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline"><bdi>{data.source.name}</bdi></a>
      </p>
    </section>
  );
}
