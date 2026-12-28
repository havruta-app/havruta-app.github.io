/** The places the courses come from, and whether each is still connected. */
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { go } from "../components/hooks";
import { Button, formatDate } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { db } from "../db/db";
import { accountLabel } from "../moodle/institutions";

export function Institutions() {
  const { t, i18n } = useTranslation(), list = useLiveQuery(() => db.accounts.toArray(), []); if (!list) return null;
  return (
    <div className="space-y-3">
      {list.length > 0 && <ul className="rows">{list.map((a) => { const out = a.status === "expired" && !a.authMode; return (
        <li key={a.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
          <span className="min-w-0 flex-1 basis-40"><span className="block font-medium text-slate-900">{accountLabel(a, i18n.language)}</span><bdi className="block truncate text-xs text-slate-500">{a.fullname}</bdi></span>
          <span className={`text-xs tabular-nums ${out ? "font-medium text-amber-800" : "text-slate-500"}`}>{out ? <><AppIcon n="alert" /> {t("settings.state.expired")}</> : a.lastSyncOk ? t("settings.lastSync", { date: formatDate(a.lastSyncOk, i18n.language) }) : t("settings.state.connected")}</span>
        </li>); })}</ul>}
      <div className="flex flex-wrap gap-2">
        <Button variant={list.length ? "subtle" : "primary"} onClick={() => go("connect")}><AppIcon n="cap" /> {t(list.length ? "settings.addPlace" : "dash.connect")}</Button>
        {list.length > 0 && <Button variant="ghost" onClick={() => go("courses")}>{t("settings.managePlaces")}</Button>}
      </div>
    </div>
  );
}
