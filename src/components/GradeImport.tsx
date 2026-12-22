/**
 * Bulk grade import: pick a CSV/TSV from Excel, Sheets or Moodle, check which columns hold the student and the grade,
 * see every row's result (matched, unknown student, bad value, out of range, repeated) and apply the good rows in
 * one step. The grades land in the staff workspace only; nothing reaches Moodle until a TA saves it there.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { parseCsv } from "../lib/csv";
import { applyPreview, buildPreview, guessMapping, type Mapping, type Preview } from "../staff/csvImport";
import { totalFor, type Grade, type Rubric, type Sub } from "../staff/grading";
import { Alert, Button, Select } from "./ui";
import { AppIcon } from "./ui/AppIcons";

export default function GradeImport({ subs, rubric, max, grades, by, onApply, onClose }: {
  subs: Sub[]; rubric: Rubric; max: number; grades: Record<number, Grade>; by?: string;
  onApply: (next: Record<number, Grade>, count: number) => void; onClose: () => void;
}) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Mapping | null>(null);
  const [err, setErr] = useState("");
  const preview: Preview | null = rows && map ? buildPreview(rows, map, subs, max, grades, (g) => totalFor(g, rubric)) : null;

  async function load(f: File) {
    setErr("");
    if (f.size > 2_000_000) { setErr(t("gimport.tooBig")); return; }
    const r = parseCsv(await f.text());
    if (r.length < 2) { setErr(t("gimport.empty")); return; }
    setRows(r); setMap(guessMapping(r[0], r.slice(1, 20)));
  }
  const head = rows?.[0] ?? [];
  const col = (key: keyof Mapping, optional = false) => (
    <label className="text-xs text-slate-600">{t(`gimport.col.${key}`)}
      <Select value={map?.[key] ?? -1} onChange={(e) => setMap({ ...map!, [key]: Number(e.target.value) < 0 ? null : Number(e.target.value) })} className="mt-0.5 !py-1 text-xs">
        {optional && <option value={-1}>{t("gimport.none")}</option>}
        {head.map((h, i) => <option key={i} value={i}>{h || `#${i + 1}`}</option>)}
      </Select>
    </label>
  );

  return (
    <section className="space-y-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200" aria-label={t("gimport.title")}>
      <div className="flex items-center gap-2">
        <h3 className="flex-1 font-semibold"><AppIcon n="upload" /> {t("gimport.title")}</h3>
        <button type="button" onClick={onClose} aria-label={t("extend.cancel")} className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"><AppIcon n="x" /></button>
      </div>
      <p className="text-xs text-slate-500">{t("gimport.hint", { max })}</p>
      <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" aria-label={t("gimport.pick")}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); }} className="block w-full text-sm" />
      {err && <Alert tone="error">{err}</Alert>}
      {rows && map && preview && (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{col("student")}{col("grade")}{col("comment", true)}</div>
          <p className="text-sm">
            <span className="font-medium text-emerald-700"><AppIcon n="check" /> {t("gimport.ok", { count: preview.ok.length })}</span>
            {" · "}{t("gimport.changes", { count: preview.ok.filter((r) => r.changes).length })}
            {preview.problems.length > 0 && <span className="text-amber-700"> · <AppIcon n="alert" /> {t("gimport.problems", { count: preview.problems.length })}</span>}
          </p>
          <div className="max-h-64 overflow-y-auto rounded-xl bg-white ring-1 ring-slate-200">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600"><tr>
                <th className="px-2 py-1 text-start">{t("gimport.line")}</th><th className="px-2 py-1 text-start">{t("gimport.col.student")}</th>
                <th className="px-2 py-1 text-start">{t("gimport.col.grade")}</th><th className="px-2 py-1 text-start">{t("gimport.result")}</th>
              </tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className={r.issue ? "bg-amber-50" : ""}>
                    <td className="px-2 py-1 text-slate-400"><bdi>{r.line}</bdi></td>
                    <td className="px-2 py-1">{r.name ?? r.raw}{r.name && r.raw && r.name !== r.raw && <span className="text-slate-400"> ({r.raw})</span>}</td>
                    <td className="px-2 py-1"><bdi>{r.grade ?? (rows[r.line - 1]?.[map.grade] ?? "")}</bdi></td>
                    <td className="px-2 py-1">{r.issue ? <span className="text-amber-800">{t(`gimport.issue.${r.issue}`)}</span> : r.changes ? <span className="text-emerald-700">{t("gimport.willSet")}</span> : <span className="text-slate-400">{t("gimport.same")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!preview.ok.length} onClick={() => onApply(applyPreview(grades, preview, by), preview.ok.length)}>{t("gimport.apply", { count: preview.ok.length })}</Button>
            <Button variant="ghost" onClick={onClose}>{t("extend.cancel")}</Button>
          </div>
          <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("gimport.notMoodle")}</p>
        </>
      )}
    </section>
  );
}
