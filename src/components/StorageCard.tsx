import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { Button, Card } from "./ui";
import { AppIcon } from "./ui/AppIcons";

interface Usage { usage?: number; quota?: number; rag: number; versions: number; caches: number | null; rest: number }

const enc = new TextEncoder();
const size = (x: unknown) => enc.encode(JSON.stringify(x) ?? "").length;

async function measure(): Promise<Usage> {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => undefined) : undefined;
  let rag = 0, versions = 0, all = 0;
  await db.studyChunks.each((c) => { rag += size(c); });
  await db.studyDocs.each((d) => { rag += size(d); });
  await db.notes.each((n) => { const v = size((n as { versions?: unknown }).versions ?? []); versions += v; all += size(n) - v; });
  for (const tbl of db.tables) if (!["studyChunks", "studyDocs", "notes"].includes(tbl.name)) await tbl.each((r) => { all += size(r); });
  const details = (est as { usageDetails?: { caches?: number } } | undefined)?.usageDetails;
  let caches: number | null = details?.caches ?? null;
  if (caches === null && "caches" in window) {
    caches = 0;
    for (const k of await window.caches.keys()) {
      const c = await window.caches.open(k);
      for (const req of await c.keys()) { const r = await c.match(req); const len = Number(r?.headers.get("content-length") ?? 0); caches += len; }
    }
  }
  return { usage: est?.usage, quota: est?.quota, rag, versions, caches, rest: all };
}

const fmt = (b: number | null | undefined, lang: string) => b == null ? "—" : new Intl.NumberFormat(lang, { style: "unit", unit: b > 1e6 ? "megabyte" : "kilobyte", maximumFractionDigits: 1 }).format(b > 1e6 ? b / 1e6 : b / 1e3);

/** How much this device holds for Havruta, and safe ways to free space. Grades, notes and the vault are never touched. */
export function StorageCard() {
  const { t, i18n } = useTranslation();
  const [u, setU] = useState<Usage | null>(null);
  const [msg, setMsg] = useState("");
  const refresh = () => measure().then(setU).catch(() => setU(null));
  useEffect(() => { void refresh(); }, []);
  const pct = u?.usage && u.quota ? Math.min(100, (u.usage / u.quota) * 100) : null;

  async function clearCaches() {
    if (!confirm(t("storage.clearCacheConfirm"))) return;
    for (const k of await caches.keys()) await caches.delete(k);
    setMsg(t("storage.cacheCleared")); void refresh();
  }
  async function clearRag() {
    if (!confirm(t("storage.clearRagConfirm"))) return;
    if (prompt(t("storage.typeToConfirm", { word: t("storage.confirmWord") }))?.trim() !== t("storage.confirmWord")) return;
    await db.transaction("rw", db.studyChunks, db.studyDocs, async () => { await db.studyChunks.clear(); await db.studyDocs.clear(); });
    setMsg(t("storage.ragCleared")); void refresh();
  }

  const rows: [string, number | null][] = u ? [["rag", u.rag], ["versions", u.versions], ["caches", u.caches], ["rest", u.rest]] : [];
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="archive" /> {t("storage.title")}</h2>
      {!u ? <p className="text-sm text-slate-500">{t("common.loading")}</p> : (
        <>
          {pct !== null && (
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-200" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={t("storage.title")}>
                <div className={`h-full ${pct > 80 ? "bg-red-500" : "bg-brand-600"}`} style={{ width: `${Math.max(pct, 1)}%` }} />
              </div>
              <p className="mt-1 text-xs text-slate-500">{t("storage.used", { used: fmt(u.usage, i18n.language), quota: fmt(u.quota, i18n.language) })}</p>
            </div>
          )}
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {rows.map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 p-2">
                <dt className="text-xs text-slate-500">{t(`storage.part.${k}`)}</dt>
                <dd className="font-semibold tabular-nums">{fmt(v, i18n.language)}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-slate-500">{t("storage.safe")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="subtle" onClick={clearCaches}><AppIcon n="eraser" /> {t("storage.clearCache")}</Button>
            <Button variant="subtle" disabled={!u.rag} onClick={clearRag}><AppIcon n="file" /> {t("storage.clearRag")}</Button>
          </div>
          {msg && <p className="text-sm text-emerald-700" aria-live="polite"><AppIcon n="check" /> {msg}</p>}
        </>
      )}
    </Card>
  );
}
