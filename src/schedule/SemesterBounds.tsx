/** "Fall 2026–27: 18/10/2026 – 22/01/2027 (from the course catalog)", with dates to change. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { semLabel } from "../util/semester";
import { isIso, termKey, type Bounds, type Term } from "./semesterDates";

const show = (iso: string) => iso.split("-").reverse().join("/");
export function SemesterBounds({ term, bounds, onChange }: { term: Term; bounds: Bounds; onChange: (v: { start: string; end: string } | undefined) => void }) {
  const { t } = useTranslation();
  const [edit, setEdit] = useState<{ start: string; end: string } | null>(null);
  const ok = !!edit && isIso(edit.start) && isIso(edit.end) && edit.start <= edit.end;
  return (
    <div data-bounds={bounds.by} className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 flex-1"><AppIcon n="calendar" /> {semLabel(termKey(term), t)}: <bdi dir="ltr" className="whitespace-nowrap font-medium tabular-nums text-slate-800">{show(bounds.startIso)} – {show(bounds.endIso)}</bdi> ({t(`schedule.bounds.${bounds.by}`)})</span>
        {!edit && <button type="button" onClick={() => setEdit({ start: bounds.startIso, end: bounds.endIso })} className="min-h-8 rounded-lg px-2 font-medium text-brand-700 hover:bg-brand-50"><AppIcon n="pencil" /> {t("schedule.bounds.change")}</button>}
        {!edit && bounds.by === "user" && <button type="button" onClick={() => onChange(undefined)} className="min-h-8 rounded-lg px-2 font-medium text-brand-700 hover:bg-brand-50"><AppIcon n="undo" /> {t("schedule.bounds.reset")}</button>}
      </div>
      {edit && (
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) { onChange(edit); setEdit(null); } }}>
          <label className="min-w-0 flex-1 basis-32 font-medium">{t("schedule.imp.from")}<Input type="date" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} className="mt-1 min-w-0" /></label>
          <label className="min-w-0 flex-1 basis-32 font-medium">{t("schedule.imp.to")}<Input type="date" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} className="mt-1 min-w-0" /></label>
          <div className="flex gap-2"><Button type="submit" disabled={!ok}>{t("common.save")}</Button><Button type="button" variant="subtle" onClick={() => setEdit(null)}>{t("common.cancel")}</Button></div>
          {!ok && <p className="basis-full text-red-600">{t("schedule.imp.badDates")}</p>}
        </form>
      )}
    </div>
  );
}
