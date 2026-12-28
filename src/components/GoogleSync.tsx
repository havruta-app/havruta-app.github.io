/**
 * "Connect Google": the backup and the calendar in one sign-in. Shown right after Moodle is connected on a computer,
 * and at the top of the devices part of Settings. There is no server: the browser talks to Google by itself.
 */
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { FOREIGN } from "../cloud";
import { gdrive, warmGoogle } from "../cloud/gdrive";
import { cloudErrorKind } from "../cloud/errors";
import type { GoogleStep } from "../cloud/google";
import { getKV } from "../db/db";
import { isDemo } from "../demo/mode";
import { track } from "../usageLazy";
import { Alert, Button, formatDate } from "./ui";
import { AppIcon, type IconName } from "./ui/AppIcons";

/** The colours are Google's own mark, required on its sign-in buttons. */
export const GoogleMark = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 rounded-full bg-white p-0.5" aria-hidden>
    <path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h5.9a5 5 0 0 1-2.2 3.3v2.8h3.6c2-2 3.2-4.8 3.2-8.1z" /><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.6l-3.6-2.8c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.2V17A11 11 0 0 0 12 23z" />
    <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.2a11 11 0 0 0 0 10z" /><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.2-3.1A11 11 0 0 0 2.2 7l3.6 2.9C6.7 7.3 9.1 5.4 12 5.4z" />
  </svg>
);

const JoinVault = lazy(() => import("./JoinVault"));
const connector = () => import("../cloud/google");
const GAINS: [IconName, string][] = [["cloud", "backup"], ["calendar", "calendar"]];

export default function GoogleSync({ onDone, compact }: { onDone?: () => void; /** In Settings, where the row around it already says what it is. */ compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<{ ok: boolean; account: string | null } | null>(null);
  const [busy, setBusy] = useState<GoogleStep | null>(null);
  const [msg, setMsg] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const last = useLiveQuery(() => getKV<number>("cloud.lastSync", 0), [], 0), cal = useLiveQuery(() => getKV<number>("gcal.lastSync", 0), [], 0);
  const foreign = useLiveQuery(() => getKV<string | null>(FOREIGN, null), [], null) === gdrive.id;
  const refresh = useCallback(async () => setState({ ok: await gdrive.available(), account: await gdrive.connected() }), []);
  useEffect(() => { void refresh(); if (!isDemo()) void connector().catch(() => {}); }, [refresh]);
  if (!state) return <div className="h-48 animate-pulse rounded-2xl bg-slate-100" />;

  async function connect() {
    if (isDemo()) { setMsg({ tone: "info", text: t("gsync.demo") }); return; }
    setMsg(null); setBusy("signin");
    try {
      const { connectGoogle } = await connector();
      const first = !state!.account;
      const r = await connectGoogle({ deadlinePrefix: t("remind.calPrefix"), again: !first, onStep: setBusy });
      if (first) track("cloud-connect", "gdrive");
      if (typeof r.events === "number") track("gcal-sync");
      setMsg({ tone: "success", text: r.events === "denied" ? t("gsync.doneNoCal") : r.events === "failed" ? t("gsync.doneCalFailed") : r.events ? t("gsync.done", { count: r.events }) : t("gsync.doneEmpty") });
      if (!r.foreign) onDone?.();
    } catch (e) {
      const kind = cloudErrorKind(e);
      if (kind === "unknown") console.warn("google", (e as Error).message);
      setMsg({ tone: kind === "cancelled" ? "info" : "error", text: t(`cloud.err.${kind}`) });
    } finally { setBusy(null); void refresh(); }
  }

  const warm = () => { if (!isDemo()) warmGoogle(); };
  const when = (n: number) => formatDate(n, i18n.language);
  return (
    <section data-google-sync aria-labelledby="gsync-title" className="card space-y-4 rounded-2xl bg-white p-5 shadow-sm">
      {compact ? <p id="gsync-title" className="text-sm text-slate-600">{t("gsync.sub")}</p> : <><div>
        <h2 id="gsync-title" className="text-lg font-bold text-slate-900">{t("gsync.title")}</h2>
        <p className="text-sm text-slate-600">{t("gsync.sub")}</p>
      </div>
      <ul className="space-y-3 text-sm">
        {GAINS.map(([icon, k]) => (
          <li key={k} className="flex gap-3"><AppIcon n={icon} className="mt-0.5 text-lg text-brand-700" />
            <span><b className="font-semibold text-slate-900">{t(`gsync.${k}.title`)}</b><span className="block text-slate-600">{t(`gsync.${k}.body`)}</span></span></li>
        ))}
      </ul></>}
      {state.account && <p className="text-sm font-medium text-emerald-700"><AppIcon n="checkCircle" /> <bdi>{state.account}</bdi>
        <span className="block text-xs font-normal text-slate-500">{[last > 0 && t("gsync.lastBackup", { date: when(last) }), cal > 0 && t("gsync.lastCal", { date: when(cal) })].filter(Boolean).join(" · ")}</span></p>}
      {state.ok || isDemo()
        ? <Button type="button" className={compact ? "" : "min-h-12 w-full text-base md:min-h-12"} onPointerEnter={warm} onPointerDown={warm} onFocus={warm} disabled={!!busy} onClick={() => void connect()}><GoogleMark /> {t(busy ? `gsync.step.${busy}` : state.account ? "gsync.again" : "gsync.go")}</Button>
        : <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600"><AppIcon n="info" /> {t("gsync.off")}</p>}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {foreign && <Suspense fallback={null}><JoinVault provider={gdrive} onDone={(joined) => { setMsg({ tone: "success", text: t(joined ? "joinVault.joined" : "cloud.syncedMerged") }); onDone?.(); }} /></Suspense>}
      <p className="flex gap-2 text-xs leading-relaxed text-slate-600"><AppIcon n="shield" className="mt-0.5 shrink-0 text-base text-emerald-600" /> <span>{t("gsync.privacy")}</span></p>
      <p className="text-xs leading-relaxed text-slate-500">{t("gsync.mail")} <a href="#/mail" className="font-medium text-brand-700 hover:underline">{t("gsync.mailLink")}</a></p>
    </section>
  );
}
