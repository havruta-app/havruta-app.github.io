import { useEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { canPromptInstall, isIOS, isStandalone, onInstallChange, promptInstall } from "../pwa/install";
import { buildIcs, downloadIcs, reminderSettings, siteUrl, upcoming } from "../reminders";
import { CloudNotConfigured } from "../cloud/types";
import { isDemo } from "../demo/mode";
import { track } from "../usageLazy";
import { Alert, Button } from "./ui";
import { AppIcon } from "./ui/AppIcons";

type Msg = { tone: "error" | "success" | "info"; text: string } | null;

/** Calendar on the phone: Google Calendar sync, .ics file, home-screen widget steps, install. */
export default function PhoneCalendarDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [ask, setAsk] = useState(false); // no calendar is known here: another device may have made one
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  useEffect(() => onInstallChange(rerender), []);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const last = useLiveQuery(() => getKV<number>("gcal.lastSync", 0), [], 0);
  const classMin = useLiveQuery(() => getKV<number>("gcal.classMin", 0), [], 0);
  const ios = isIOS();
  const android = /android/i.test(navigator.userAgent);

  async function google(sure = false) {
    setMsg(null); setAsk(false);
    if (isDemo()) { setMsg({ tone: "info", text: t("phonecal.demo") }); return; }
    // The backup may know the calendar another device made. When it can't be read right now, ask before making a second one.
    const cloud = await import("../cloud"), p = await cloud.activeProvider();
    const reads = !!p && !!(await p.connected()) && (await p.silentReady());
    const look = !sure && !(await getKV("gcal.calendarId", ""));
    const drive = p?.id === "gdrive"; // one Google window for both, and then the backup can be read
    if (look && !reads && !drive) { setAsk(true); return; }
    setBusy(t("phonecal.connecting"));
    try {
      const [{ googleToken, adoptToken, DRIVE_SCOPE }, gcal] = await Promise.all([import("../cloud/gdrive"), import("../calendar/gcal")]);
      const got = await googleToken(drive ? `${DRIVE_SCOPE} ${gcal.GCAL_SCOPE}` : gcal.GCAL_SCOPE), { token } = got;
      if (!got.scope.includes(gcal.GCAL_SCOPE)) throw new Error("GCAL_403");
      const both = drive && got.scope.includes(DRIVE_SCOPE);
      if (both) await adoptToken(got);
      const save = async () => { if (p && (reads || both)) await cloud.syncNow(p); };
      if (look && !reads && !both) { setAsk(true); return; }
      if (look) try { await save(); } catch (e) { console.warn("calendar id", e); setAsk(true); return; }
      const r = await gcal.syncToGoogle(token, { deadlinePrefix: t("remind.calPrefix"), onCreated: save, onProgress: (d, n) => setBusy(t("phonecal.progress", { done: d, total: n })) });
      track("gcal-sync");
      setMsg({ tone: r.failed ? "info" : "success", text: t("phonecal.done", { count: r.written }) + (r.failed ? ` ${t("phonecal.someFailed", { n: r.failed })}` : "") });
    } catch (e) {
      const m = (e as Error).message;
      if (/GCAL_40[13]/.test(m)) await import("../cloud/gdrive").then((g) => g.forget()).catch(() => {});
      setMsg({ tone: "error", text: e instanceof CloudNotConfigured ? t("phonecal.noClient") : m === "CANCELLED" ? t("phonecal.cancelled")
        : /GCAL_40[13]|access_denied/.test(m) ? t("phonecal.denied") : t("phonecal.failed", { msg: m }) });
    } finally { setBusy(null); }
  }
  async function ics() {
    const s = await reminderSettings();
    downloadIcs(buildIcs(await upcoming(120), s.offsets, siteUrl(), { prefix: t("remind.calPrefix") }));
  }

  // Portal: the page wrapper animates (transform), which would trap the overlay under the bottom nav.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="pc-title" onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-lg animate-pop space-y-4 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-start gap-2">
          <h2 id="pc-title" className="flex-1 text-lg font-bold text-slate-900"><AppIcon n="phone" /> {t("phonecal.title")}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="rounded-lg px-2 text-xl text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
        </div>

        <section className="space-y-2 rounded-xl border border-slate-200 p-3">
          <h3 className="font-semibold"><AppIcon n="calendar" /> {t("phonecal.gTitle")}</h3>
          <p className="text-sm text-slate-600">{t("phonecal.gBody")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void google()} disabled={!!busy}>{busy ?? t(last ? "phonecal.gAgain" : "phonecal.gGo")}</Button>
            {last > 0 && <span className="text-xs text-slate-500">{t("phonecal.last", { when: new Date(last).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" }) })}</span>}
          </div>
          <p className="text-sm text-slate-600"><AppIcon n="bell" /> {t("phonecal.rings")} <a href="#/settings#set-reminders" onClick={onClose} className="font-medium text-brand-700 hover:underline">{t("phonecal.ringsEdit")}</a></p>
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={classMin > 0} onChange={(e) => void setKV("gcal.classMin", e.target.checked ? 15 : 0)} /> {t("phonecal.classRing")}
          </label>
          {ask && <div data-cal-ask role="status" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">{t("phonecal.askTitle")}</p>
            <p>{t("phonecal.askBody")}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void google(true)}>{t("phonecal.askNew")}</Button>
              <a href="#/settings#set-google" onClick={onClose} className="act inline-flex min-h-11 items-center rounded-xl px-3">{t("phonecal.askCloud")}</a>
            </div>
          </div>}
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          <p className="text-xs text-slate-500">{t("phonecal.gPrivacy")}</p>
        </section>

        <section className="space-y-2 rounded-xl border border-slate-200 p-3">
          <h3 className="font-semibold"><AppIcon n="puzzle" /> {t("phonecal.wTitle")}</h3>
          <ol className="list-decimal space-y-1 ps-5 text-sm text-slate-700">
            {(ios ? ["ios1", "ios2", "ios3"] : android ? ["and1", "and2", "and3"] : ["any1", "any2"]).map((k) => <li key={k}>{t(`phonecal.${k}`)}</li>)}
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button variant="subtle" onClick={() => void ics()}><AppIcon n="download" /> {t("phonecal.ics")}</Button>
            <a href="#/settings#set-reminders" onClick={onClose} className="act rounded-xl px-3"><AppIcon n="link" /> {t("phonecal.live")}</a>
          </div>
        </section>

        {!isStandalone() && (ios || canPromptInstall()) && (
          <section className="space-y-2 rounded-xl border border-slate-200 p-3">
            <h3 className="font-semibold"><AppIcon n="phone" /> {t("pwa.title")}</h3>
            {ios ? <ol className="list-decimal space-y-1 ps-5 text-sm text-slate-700"><li>{t("pwa.iosStep1")} <AppIcon n="upload" /></li><li>{t("pwa.iosStep2")}</li><li>{t("pwa.iosStep3")}</li></ol>
              : <Button variant="subtle" onClick={() => void promptInstall()}>{t("pwa.install")}</Button>}
            <p className="text-xs text-slate-500">{t("phonecal.shortcuts")}</p>
          </section>
        )}
      </div>
    </div>,
    document.body,
  );
}
