/** Bring your own catalog (a JSON file or rows pasted from a spreadsheet), and which institutions have automatic data. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Card, Textarea } from "../components/ui";
import { isDemo } from "../demo/mode";
import { REGISTRY, parseCatalogText, withIndex, type CatalogCourse, type CatalogEntry } from "./catalogSchema";
import { fetchJson, OURS } from "./source";
import { AppIcon } from "../components/ui/AppIcons";

export default function CatalogTools({ onImport, onClose }: { onImport: (c: CatalogCourse[]) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState("");
  const [res, setRes] = useState<ReturnType<typeof parseCatalogText> | null>(null);
  const [list, setList] = useState<CatalogEntry[]>(REGISTRY);
  useEffect(() => { if (!isDemo()) fetchJson(`${OURS}/catalogs/index.json`).then((j) => setList(withIndex(j)), () => { /* the static list is fine */ }); }, []);
  const read = (s: string) => { setText(s.length > 20_000 ? "" : s); setRes(s.trim() ? parseCatalogText(s) : null); };
  const num = new Intl.NumberFormat(i18n.language), day = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", year: "numeric" });
  return (
    <Card>
      <div className="mb-2 flex items-center gap-2"><h2 className="flex-1 font-semibold"><AppIcon n="download" /> {t("catalog.title")}</h2><Button variant="subtle" onClick={onClose}>{t("common.close")}</Button></div>
      <p className="text-sm text-slate-600">{t("catalog.intro")}</p>
      <p className="mt-1 text-xs text-slate-500">{t("catalog.columns")}</p>
      <Textarea aria-label={t("catalog.paste")} placeholder={t("catalog.example")} rows={5} dir="auto" className="mt-2 text-sm" value={text} onChange={(e) => read(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input type="file" accept=".json,.csv,.tsv,.txt" aria-label={t("catalog.file")} className="min-w-0 max-w-full text-sm" onChange={(e) => { const f = e.target.files?.[0]; if (f && f.size < 8_000_000) void f.text().then(read); }} />
        <Button disabled={!res?.courses.length} onClick={() => { onImport(res!.courses); onClose(); }}>{t("catalog.import", { count: res?.courses.length ?? 0 })}</Button>
      </div>
      {res && <div className="mt-2"><Alert tone={res.courses.length ? "success" : "warn"}>{res.courses.length ? t("catalog.found", { count: res.courses.length }) : t("catalog.none")}{res.skipped > 0 && ` ${t("catalog.skipped", { count: res.skipped })}`}</Alert></div>}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium text-slate-700">{t("catalog.status")}</summary>
        <ul className="mt-2 divide-y divide-slate-100">
          {list.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
              <span className="flex-1 text-slate-800">{t(`catalog.inst.${e.id}`)}</span>
              <span className={`text-xs ${e.status === "manual-import" ? "text-slate-500" : "text-emerald-700"}`}>{t(`catalog.st.${e.status}`)}</span>
              {e.lastUpdated && <span className="w-full text-xs text-slate-500">{t("catalog.updated", { date: day.format(new Date(`${e.lastUpdated}T12:00:00`)) })} · {t("catalog.count", { n: num.format(Math.max(0, ...(e.semesters ?? []).map((s) => s.courseCount))) })}</span>}
            </li>
          ))}
        </ul>
      </details>
    </Card>
  );
}
