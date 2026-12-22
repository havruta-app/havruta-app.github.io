import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { INSTITUTIONS } from "../moodle/institutions";
import { Input } from "../components/ui";
import { ALL_CATALOGS, searchAll, type CatalogSource, type Hit } from "./allCatalogs";
import { AppIcon } from "../components/ui/AppIcons";

/** Admin only: every institution in the registry with its catalog status, and one search across all open catalogs. */
export default function AdminCatalog({ sourceOf, current, onSource, onPick }: {
  sourceOf: Record<string, string>; current: string;
  onSource: (src: CatalogSource) => void; onPick: (h: Hit) => void;
}) {
  const { t, i18n } = useTranslation();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Partial<Record<CatalogSource, Hit[]>>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<CatalogSource[]>([]);
  const he = i18n.language === "he";
  const rows = useMemo(() => INSTITUTIONS.filter((i) => !i.id.startsWith("demo")).map((i) => ({ id: i.id, name: he ? i.name.he : i.name.en, src: sourceOf[i.id] as CatalogSource | undefined }))
    .sort((a, b) => Number(!!b.src) - Number(!!a.src) || a.name.localeCompare(b.name, i18n.language)), [sourceOf, he, i18n.language]);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (q.trim().length < 2) return;
    setBusy(true); setHits({}); setFailed([]);
    setFailed(await searchAll(q.trim(), (src, h) => setHits((cur) => ({ ...cur, [src]: h }))));
    setBusy(false);
  }
  const found = ALL_CATALOGS.flatMap((s) => hits[s] ?? []);
  // Short institution name for a source (the timetable's own labels are long).
  const srcName = (src: CatalogSource) => { const inst = INSTITUTIONS.find((i) => sourceOf[i.id] === src); return inst ? (he ? inst.name.he : inst.name.en) : t(`schedule.src.${src}`); };

  return (
    <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
      <h2 className="font-semibold text-amber-900"><AppIcon n="shield" /> {t("schedule.admin.title")}</h2>
      <form onSubmit={(e) => void run(e)} className="flex gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("schedule.admin.searchPh")} aria-label={t("schedule.admin.search")} className="min-w-0 flex-1" />
        <button type="submit" disabled={busy || q.trim().length < 2} className="shrink-0 rounded-xl bg-brand-700 px-3 text-sm font-medium text-white disabled:opacity-50">{busy ? t("schedule.admin.searching") : t("schedule.admin.search")}</button>
      </form>
      {(found.length > 0 || (!busy && Object.keys(hits).length > 0)) && (
        <ul className="max-h-72 space-y-1 overflow-y-auto text-sm" aria-live="polite">
          {found.length === 0 && <li className="text-slate-600">{t("schedule.admin.none")}</li>}
          {found.map((h) => (
            <li key={`${h.source}:${h.code}`}>
              <button type="button" onClick={() => onPick(h)} className="flex w-full min-w-0 items-center gap-2 rounded-lg bg-white px-2 py-1.5 text-start hover:bg-amber-100">
                <span className="max-w-[40%] shrink-0 truncate rounded-full bg-amber-100 px-2 text-xs text-amber-900">{srcName(h.source)}</span>
                <span className="shrink-0 font-mono text-xs text-slate-500">{h.code}</span>
                <span className="min-w-0 flex-1 truncate">{h.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {failed.length > 0 && <p className="text-xs text-rose-700">{t("schedule.admin.failed", { list: failed.map(srcName).join(", ") })}</p>}
      <details>
        <summary className="cursor-pointer text-sm font-medium text-amber-900">{t("schedule.admin.institutions", { count: rows.length })}</summary>
        <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {rows.map((r) => (
            <li key={r.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-white px-2 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              {r.src
                ? <button type="button" onClick={() => onSource(r.src!)} className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${current === r.src ? "bg-emerald-600 text-white" : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"}`}>{t("schedule.admin.open")}</button>
                : <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">{t("schedule.admin.noApi")}</span>}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
