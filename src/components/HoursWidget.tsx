import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { useModulesOff } from "../modules";
import { hoursText, listEntries, listPrograms, progress } from "../life/hours";

/** Scholarship hours on the dashboard, once there is a program. */
export default function HoursWidget() {
  const { t } = useTranslation();
  const programs = useLiveQuery(listPrograms, []) ?? [], entries = useLiveQuery(listEntries, []) ?? [];
  const off = useModulesOff();
  if (!programs.length || off.includes("hours")) return null;
  return (
    <a href="#/hours" className="block space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:bg-slate-50" data-testid="hours-widget">
      <span className="text-sm font-semibold">🤝 {t("hours.title")}</span>
      {programs.slice(0, 3).map((p) => { const g = progress(p, entries); return (
        <span key={p.id} className="block text-xs text-slate-600"><span className="flex justify-between gap-2"><span className="min-w-0 truncate">{p.name}</span><bdi dir="ltr" className="shrink-0 tabular-nums">{hoursText(g.done)} / {p.target}</bdi></span>
          <span className="mt-1 block h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${g.pct}%` }} /></span></span>); })}
    </a>
  );
}
