/** For the site's owner: how fresh each Campus Pack is, as written by the scheduled sync, and the open problems on GitHub. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { loadManifest } from "./data";
import { CAMPUS_IDS, type CampusManifest } from "./types";

export default function CampusHealth() {
  const { t, i18n } = useTranslation();
  const [m, setM] = useState<CampusManifest | null>(null);
  useEffect(() => { void loadManifest().then(setM).catch(() => {}); }, []);
  const link = "font-medium text-brand-700 hover:underline";
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="building" /> {t("campus.health.title")}</h2>
      <ul className="divide-y divide-slate-100">
        {CAMPUS_IDS.map((id) => {
          const p = m?.packs[id], s = p?.status;
          return (
            <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className="w-24 font-medium text-slate-800">{t(`campus.name.${id}`)}</span>
              <span className={s === "ok" ? "text-emerald-700" : s === "stale" ? "text-amber-700" : s === "failed" ? "text-red-700" : "text-slate-500"}>{s ? t(`campus.health.${s}`) : "—"}</span>
              {!!p?.courses && <span className="text-slate-500">{t("campus.health.courses", { count: p.courses })}</span>}
              {p?.lastSuccessAt && <span className="text-slate-500">{new Date(p.lastSuccessAt).toLocaleDateString(i18n.language, { dateStyle: "medium" })}</span>}
              {p?.lastError && <bdi className="basis-full text-xs text-slate-500">{p.lastError}</bdi>}
            </li>
          );
        })}
      </ul>
      <p className="flex flex-wrap gap-4 text-sm">
        <a className={link} href="#/campus">{t("campus.health.open")}</a>
        <a className={link} href="https://github.com/havruta-app/havruta-app.github.io/issues?q=is%3Aopen+label%3Acampus-pack-drift" target="_blank" rel="noopener noreferrer">{t("campus.health.issues")}</a>
      </p>
    </Card>
  );
}
