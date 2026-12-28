import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cheatSheet, type Note } from "../../notes/notes";
import { SheetPaper, usePrintSheet } from "../SheetPaper";
import { ShareButton } from "../../share/ShareButton";
import { Button } from "../ui";
import { AppIcon } from "../ui/AppIcons";
import { CopyForNotion } from "./CopyForNotion";

/** A dense A4 sheet of pinned notes, set up and previewed here, printed with the browser. */
export default function CheatSheet({ notes, courseName, onClose }: { notes: Note[]; courseName: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const last = useMemo(() => { try { return JSON.parse(localStorage.getItem("havruta.sheet") ?? "{}") as { cols?: number; pt?: number; margin?: number; dir?: string; titles?: boolean }; } catch { return {}; } }, []);
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && v >= lo && v <= hi ? v : d);
  const [cols, setCols] = useState(() => num(last.cols, 2, 4, 3));
  const [pt, setPt] = useState(() => num(last.pt, 7, 11, 8));
  const [margin, setMargin] = useState(() => num(last.margin, 4, 20, 8));
  const [dir, setDir] = useState<"rtl" | "ltr">(last.dir === "rtl" || last.dir === "ltr" ? last.dir : i18n.dir() as "rtl" | "ltr");
  const [unit, setUnit] = useState("");
  const [titles, setTitles] = useState(last.titles !== false);
  useEffect(() => { try { localStorage.setItem("havruta.sheet", JSON.stringify({ cols, pt, margin, dir, titles })); } catch { /* not remembered */ } }, [cols, pt, margin, dir, titles]);
  const units = [...new Set(notes.filter((n) => n.pinToCheatSheet && n.unit).map((n) => n.unit!))];
  const groups = cheatSheet(notes, unit || undefined);

  usePrintSheet(margin);

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-lg font-bold"><AppIcon n="printer" /> {t("notes.sheet")}</h2>
        <Button variant="subtle" onClick={onClose}>{t("notes.backToNotes")}</Button>
        <Button onClick={() => window.print()} disabled={!groups.length}><AppIcon n="printer" /> {t("notes.printSheet")}</Button>
        <CopyForNotion title={t("shareItem.sheetTitle", { course: courseName })} body={groups.flatMap((g) => [...(g.unit ? [`## ${g.unit}`] : []), ...g.notes.map((n) => `### ${n.title}\n\n${n.body}`)]).join("\n\n")} />
        <ShareButton disabled={!groups.length} build={() => ({ v: 1, t: "cheatsheet", title: t("shareItem.sheetTitle", { course: courseName }), course: courseName || undefined,
          cols: cols as 2 | 3 | 4, pt, dir, titles, groups: groups.map((g) => ({ unit: g.unit, notes: g.notes.map((n) => ({ title: n.title, body: n.body })) })) })} />
      </div>
      <div className="no-print flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3 text-xs">
        <label className="flex items-center gap-1">{t("notes.columns")}
          {[2, 3, 4].map((c) => <button key={c} type="button" onClick={() => setCols(c)} aria-pressed={cols === c} className={`rounded-md px-2 py-0.5 ${cols === c ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`}>{c}</button>)}
        </label>
        <label className="flex items-center gap-1">{t("notes.fontSize")}<input type="range" min={7} max={11} step={0.5} value={pt} onChange={(e) => setPt(Number(e.target.value))} /> <span className="tabular-nums">{pt}pt</span></label>
        <label className="flex items-center gap-1">{t("notes.margins")}<input type="range" min={4} max={20} value={margin} onChange={(e) => setMargin(Number(e.target.value))} /> <span className="tabular-nums">{margin}mm</span></label>
        <label className="flex items-center gap-1">{t("notes.direction")}
          <select value={dir} onChange={(e) => setDir(e.target.value as "rtl" | "ltr")} className="rounded-md border border-slate-300 bg-white px-1 py-0.5"><option value="rtl">{t("notes.rtl")}</option><option value="ltr">{t("notes.ltr")}</option></select>
        </label>
        {units.length > 0 && <label className="flex items-center gap-1">{t("notes.unit")}
          <select value={unit} onChange={(e) => setUnit(e.target.value)} className="rounded-md border border-slate-300 bg-white px-1 py-0.5"><option value="">{t("notes.allUnits")}</option>{units.map((u) => <option key={u}>{u}</option>)}</select>
        </label>}
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={titles} onChange={(e) => setTitles(e.target.checked)} />{t("notes.showTitles")}</label>
      </div>
      {!groups.length ? <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{t("notes.sheetEmpty")}</p> : (
        <SheetPaper title={courseName} groups={groups} cols={cols} pt={pt} margin={margin} dir={dir} titles={titles} />
      )}
    </div>
  );
}
