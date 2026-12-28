/** The cloud stopped copying in the background (Google wants a click about once an hour, a folder after the browser closes). */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { pausedCloud, syncNow, type CloudProvider } from "../cloud";
import { warmGoogle } from "../cloud/gdrive";
import { cloudErrorKind } from "../cloud/errors";
import { setKV } from "../db/db";
import { providerLabel } from "./CloudSettings";
import { useHold } from "./settle";
import { AppIcon } from "./ui/AppIcons";
import { toast } from "./fx";
import { formatDate } from "./ui";

export default function CloudNudge() {
  const { t, i18n } = useTranslation();
  const [at, setAt] = useState<{ provider: CloudProvider; last: number; pending?: boolean } | null>(null), [asked, setAsked] = useState(false);
  useHold(!asked);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void pausedCloud().then(setAt).catch(() => {}).then(() => setAsked(true)); }, []);
  const google = at?.provider.id === "gdrive"; useEffect(() => { if (google) warmGoogle(); }, [google]);
  if (!at) return null;
  const renew = async () => {
    setBusy(true);
    try { await syncNow(at.provider); setAt(null); toast(t("cloud.syncedMerged")); }
    catch (e) { toast(t(`cloud.err.${cloudErrorKind(e)}`), 5000); }
    finally { setBusy(false); }
  };
  const later = () => { setAt(null); void setKV("cloud.nudgeUntil", Date.now() + 2 * 86_400_000); };
  return (
    <div data-cloud-nudge className="flex animate-fade-up flex-wrap items-center gap-3 card rounded-2xl bg-white p-4 shadow-sm">
      <span className="text-2xl" aria-hidden><AppIcon n="cloud" /></span>
      <div className="min-w-0 flex-1 basis-48 text-sm">
        <p className="font-semibold text-slate-800">{t(at.pending ? "cloud.nudge.pendingTitle" : "cloud.nudge.title", { name: providerLabel(at.provider, t) })}</p>
        <p className="text-slate-600">{at.pending ? t("cloud.nudge.pendingBody", { name: providerLabel(at.provider, t) }) : t("cloud.nudge.body", { date: formatDate(at.last, i18n.language) })}</p>
      </div>
      <button type="button" disabled={busy} onClick={() => void renew()} className="min-h-11 rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-60">{t(busy ? "common.syncing" : at.pending ? "cloud.nudge.pendingGo" : "settings.syncNow")}</button>
      {!at.pending && <button type="button" className="min-h-11 text-xs text-slate-500 hover:underline" onClick={later}>{t("pwa.later")}</button>}
    </div>
  );
}
