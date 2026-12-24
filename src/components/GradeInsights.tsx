import { Suspense, lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { CATEGORIES, histogram, trendBySemester, whatIf, type Category, type CourseFinal } from "../grades/calc";
import { toCsv, downloadText } from "../lib/csv";
import { Button, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";
import type { DegreeTrack } from "../grades/degrees";
import { editDegree } from "../grades/degreeEdit";

export interface InsightRow { id: string; name: string; semester?: string; credits: number; final: CourseFinal; rule?: "last" | "best"; category?: Category; outcome?: string; degree?: string }

const NotionExport = lazy(() => import("./NotionExport"));
const fmt = (n: number | null | undefined, d = 2) => (n === null || n === undefined ? "–" : n.toFixed(d).replace(/\.?0+$/, ""));
const CAT_COLOR: Record<Category, string> = { required: "#4338ca", faculty: "#0891b2", free: "#16a34a", seminar: "#7c3aed", thesis: "#0f766e", enrichment: "#d97706", science: "#be185d" };

/** Charts, degree progress, what-if and export. All computed here, nothing leaves the device. */
export function GradeInsights({ rows, blur, onCategory, track, overview }: {
  rows: InsightRow[]; blur: string; onCategory: (id: string, c: Category | undefined) => void;
  /** The degree these rows belong to, when there is more than one. */
  track?: DegreeTrack;
  /** All degrees together: only the export, since charts and what-if would mix the averages. */
  overview?: boolean;
}) {
  const { t } = useTranslation();
  const single = useLiveQuery(() => getKV<number>("grades.degreeTarget", 0), []) ?? 0;
  const courseTarget = track ? track.targetCredits ?? 0 : single, target = courseTarget + (track?.thesisCredits ?? 0);
  const [tries, setTries] = useState<Record<string, number | null>>({});
  const [notion, setNotion] = useState(false);
  const trend = trendBySemester(rows);
  const hist = histogram(rows.filter((r) => r.final.inAverage && r.final.grade !== null).map((r) => r.final.grade!));
  const w = whatIf(rows.map((r) => ({ ...r, tryGrade: tries[r.id] })));
  const anyTry = Object.values(tries).some((v) => v !== null && v !== undefined);
  const byCat = new Map<Category | "none", number>();
  for (const r of rows) if (r.final.earnsCredits && r.credits > 0) byCat.set(r.category ?? "none", (byCat.get(r.category ?? "none") ?? 0) + r.credits);
  const earned = [...byCat.values()].reduce((a, b) => a + b, 0);

  const byDegree = rows.some((r) => r.degree);
  function exportCsv() {
    const head = [t("grades.courseName"), t("analytics.semester"), t("grades.credits"), t("grades.grade"), t("grades.outcomeLabel"), t("analytics.category"), t("analytics.inAverage"), ...(byDegree ? [t("degrees.column")] : [])];
    const body = rows.map((r) => [r.name, r.semester ?? "", r.credits || null, r.final.grade, t(`grades.outcome.${r.outcome ?? "numeric"}`), r.category ? t(`analytics.cat.${r.category}`) : "", r.final.inAverage ? "✓" : "", ...(byDegree ? [r.degree ?? ""] : [])]);
    const total = (list: InsightRow[], name = "") => { const x = whatIf(list).now, of = name ? ` · ${name}` : ""; return [[], [t("grades.weightedAvg") + of, "", x.averageCredits, x.average !== null ? Number(x.average.toFixed(2)) : null], [t("grades.earnedCredits") + of, "", x.earnedCredits]]; };
    const tail = overview ? [...new Set(rows.map((r) => r.degree))].flatMap((d) => total(rows.filter((r) => r.degree === d), d)) : total(rows, track?.name);
    downloadText(`havruta-grades-${track ? `${track.name.replace(/[^\p{L}\p{N}]+/gu, "-")}-` : ""}${new Date().toISOString().slice(0, 10)}.csv`, toCsv([head, ...body, ...tail]));
  }

  if (!rows.length) return null;
  return (
    <section className="space-y-4" aria-label={t("analytics.title")}>
      <div className="no-print flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-lg font-bold"><AppIcon n="trend" /> {t("analytics.title")}{track && <span className="text-sm font-medium text-slate-500"> · {track.name}</span>}</h2>
        <Button variant="subtle" onClick={exportCsv}><AppIcon n="download" /> {t("analytics.csv")}</Button>
        <Button variant="subtle" onClick={() => setNotion(true)}><AppIcon n="download" /> {t("notionOut.button")}</Button>
        {notion && <Suspense fallback={null}><NotionExport onClose={() => setNotion(false)} /></Suspense>}
        <Button variant="subtle" onClick={() => window.print()}><AppIcon n="printer" /> {t("analytics.print")}</Button>
      </div>

      {overview ? <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{t("degrees.pickForCharts")}</p> : <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <h3 className="text-sm font-semibold">{t("analytics.trend")}</h3>
          {trend.length < 2 ? <p className="py-6 text-center text-xs text-slate-500">{t("analytics.trendEmpty")}</p> : <TrendChart points={trend} blur={blur} />}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <h3 className="text-sm font-semibold">{t("analytics.distribution")}</h3>
          <Histogram bins={hist.slice(4)} blur={blur} label={t("analytics.coursesInRange")} />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="flex-1 text-sm font-semibold"><AppIcon n="cap" /> {t("analytics.degree")}</h3>
          <label className="no-print flex items-center gap-1.5 text-xs">{t("analytics.degreeTarget")}
            <Input type="number" min={0} max={400} key={track?.id} defaultValue={courseTarget || ""} placeholder="155" className="!w-20 !py-1 text-center" onBlur={(e) => { const n = Number(e.target.value) || 0; void (track ? editDegree(track.id, { targetCredits: n || undefined }) : setKV("grades.degreeTarget", n)); }} />
          </label>
        </div>
        <div className="mt-2 flex h-4 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={t("analytics.degreeAria", { earned: fmt(earned, 1), target: target || "–" })}>
          {[...byCat.entries()].map(([c, n]) => <div key={c} style={{ width: `${Math.min(100, (n / Math.max(target, earned, 1)) * 100)}%`, background: c === "none" ? "#94a3b8" : CAT_COLOR[c] }} title={`${c === "none" ? t("analytics.noCategory") : t(`analytics.cat.${c}`)}: ${fmt(n, 1)}`} />)}
        </div>
        <p className="mt-1 text-xs text-slate-600 tabular-nums">{target ? t("analytics.degreeOf", { earned: fmt(earned, 1), target, pct: Math.round((earned / target) * 100) }) : t("analytics.degreeNoTarget", { earned: fmt(earned, 1) })}</p>
        {!!track?.thesisCredits && <p className="text-xs text-slate-600 tabular-nums">{t("degrees.thesisPart", { earned: fmt(byCat.get("thesis") ?? 0, 1), target: track.thesisCredits })}</p>}
        <ul className="mt-1 flex flex-wrap gap-2 text-[11px]">
          {[...byCat.entries()].map(([c, n]) => <li key={c} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c === "none" ? "#94a3b8" : CAT_COLOR[c] }} />{c === "none" ? t("analytics.noCategory") : t(`analytics.cat.${c}`)} {fmt(n, 1)}</li>)}
        </ul>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <h3 className="text-sm font-semibold"><AppIcon n="sparkles" /> {t("analytics.whatIf")}</h3>
        <p className="text-xs text-slate-500">{t("analytics.whatIfHint")}</p>
        <div className="mt-2 max-w-full overflow-x-auto">
          <table className="w-full min-w-[30rem] text-xs">
            <thead><tr className="text-slate-500">
              <th scope="col" className="py-1 text-start font-medium">{t("grades.courseName")}</th>
              <th scope="col" className="font-medium">{t("grades.credits")}</th>
              <th scope="col" className="font-medium">{t("grades.grade")}</th>
              <th scope="col" className="no-print font-medium">{t("analytics.tryGrade")}</th>
              <th scope="col" className="font-medium">{t("analytics.category")}</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="max-w-[14rem] truncate py-1">{r.name}{r.semester && <span className="text-slate-400"> · {r.semester}</span>}</td>
                  <td className="text-center tabular-nums">{r.credits || "–"}</td>
                  <td className={`text-center tabular-nums ${blur}`}>{r.final.grade !== null ? fmt(r.final.grade, 1) : r.outcome && r.outcome !== "numeric" ? t(`grades.outcome.${r.outcome}`) : "–"}</td>
                  <td className="no-print text-center">
                    <input type="number" min={0} max={100} aria-label={t("analytics.tryGradeFor", { name: r.name })} value={tries[r.id] ?? ""} placeholder="–"
                      onChange={(e) => setTries((p) => ({ ...p, [r.id]: e.target.value === "" ? null : Number(e.target.value) }))}
                      disabled={!(r.credits > 0)} className="w-16 rounded-md border border-slate-300 bg-white px-1 py-0.5 text-center disabled:opacity-40" />
                  </td>
                  <td className="text-center">
                    <select value={r.category ?? ""} onChange={(e) => onCategory(r.id, (e.target.value || undefined) as Category | undefined)} aria-label={t("analytics.category")} className="rounded-md border border-slate-300 bg-white px-1 py-0.5">
                      <option value="">–</option>
                      {CATEGORIES.map((c) => <option key={c} value={c}>{t(`analytics.cat.${c}`)}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div aria-live="polite" className={`mt-2 flex flex-wrap items-baseline gap-3 rounded-xl bg-slate-50 px-3 py-2 text-sm ${blur}`}>
          <span>{t("analytics.now")} <b className="tabular-nums">{fmt(w.now.average)}</b></span>
          {anyTry && <>
            <span>{t("analytics.after")} <b className="tabular-nums">{fmt(w.tried.average)}</b></span>
            {w.delta !== null && <b dir="ltr" className={`tabular-nums ${w.delta >= 0 ? "text-emerald-700" : "text-red-700"}`}>Δ {w.delta >= 0 ? "+" : ""}{w.delta.toFixed(2)}</b>}
            <button type="button" className="no-print ms-auto text-xs text-brand-700 hover:underline" onClick={() => setTries({})}>{t("analytics.clear")}</button>
          </>}
        </div>
        <p className="mt-1 text-[11px] text-slate-500">{t("analytics.retakeNote")}</p>
      </div>
      </>}
    </section>
  );
}

function TrendChart({ points, blur }: { points: { semester: string; average: number | null; cumulative: number | null }[]; blur: string }) {
  const { t } = useTranslation();
  const W = 300, H = 140, P = 24;
  const vals = points.flatMap((p) => [p.average ?? 0, p.cumulative ?? 0]);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 5) / 10) * 10), hi = Math.min(100, Math.ceil((Math.max(...vals) + 5) / 10) * 10);
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, points.length - 1);
  const y = (v: number) => H - P - ((v - lo) / Math.max(1, hi - lo)) * (H - 2 * P);
  const line = (k: "average" | "cumulative") => points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[k] ?? lo).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`mt-1 w-full ${blur}`} role="img" aria-label={points.map((p) => `${p.semester}: ${p.average?.toFixed(1)}`).join(", ")} direction="ltr">
      {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-slate-300" /><text x={2} y={y(v) + 3} fontSize="8" className="fill-slate-500">{v}</text></g>)}
      <path d={line("cumulative")} fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="4 3" />
      <path d={line("average")} fill="none" stroke="#4338ca" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => <g key={p.semester}>
        <circle cx={x(i)} cy={y(p.average ?? lo)} r="3.5" fill="#4338ca" />
        <text x={x(i)} y={y(p.average ?? lo) - 7} fontSize="8" textAnchor="middle" className="fill-slate-700">{p.average?.toFixed(1)}</text>
        <text x={x(i)} y={H - 6} fontSize="7.5" textAnchor="middle" className="fill-slate-500">{p.semester}</text>
      </g>)}
      <g fontSize="7.5"><line x1={W - 90} x2={W - 80} y1={8} y2={8} stroke="#4338ca" strokeWidth="2.5" /><text x={W - 77} y={10.5} className="fill-slate-600">{t("analytics.semesterAvg")}</text>
        <line x1={W - 90} x2={W - 80} y1={18} y2={18} stroke="#94a3b8" strokeDasharray="3 2" strokeWidth="1.5" /><text x={W - 77} y={20.5} className="fill-slate-600">{t("analytics.cumulative")}</text></g>
    </svg>
  );
}

function Histogram({ bins, blur, label }: { bins: { from: number; to: number; count: number }[]; blur: string; label: string }) {
  const W = 300, H = 140, P = 18;
  const max = Math.max(1, ...bins.map((b) => b.count));
  const bw = (W - 2 * P) / bins.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`mt-1 w-full ${blur}`} role="img" aria-label={bins.map((b) => `${b.from}–${b.to}: ${b.count}`).join(", ")} direction="ltr">
      <title>{label}</title>
      {bins.map((b, i) => {
        const h = (b.count / max) * (H - 2 * P - 8);
        return <g key={b.from}>
          <rect x={P + i * bw + 3} y={H - P - h} width={bw - 6} height={h} rx="3" fill={b.from >= 90 ? "#16a34a" : b.from >= 55 ? "#4338ca" : "#dc2626"} opacity={b.count ? 0.85 : 0.15} />
          {b.count > 0 && <text x={P + i * bw + bw / 2} y={H - P - h - 3} fontSize="8" textAnchor="middle" className="fill-slate-700">{b.count}</text>}
          <text x={P + i * bw + bw / 2} y={H - 5} fontSize="7.5" textAnchor="middle" className="fill-slate-500">{b.from}</text>
        </g>;
      })}
    </svg>
  );
}
