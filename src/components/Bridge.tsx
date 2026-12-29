/**
 * Connecting from a phone: go on right here (one copied link), or use a computer, where the extension does
 * it in one click. For the second, this card gets the address there and brings the result back here (QR, or the backup in
 * Google Drive). Opened as "send to my computer" (no onHere) it shows only the computer.
 */
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAllTexts } from "../i18n";
import { SITE_URL, whatsappUrl } from "../social/share";
import { INSTITUTIONS, pickedOnMap } from "../moodle/institutions";
import { isTestSite, RELOGIN_VERSION, storeHas } from "../moodle/extensionLinks";
import { track } from "../usageLazy";
import { toast } from "./fx";
import { Button } from "./ui";
import { AppIcon, type IconName } from "./ui/AppIcons";

const ScanQr = lazy(() => import("./ScanQr"));

function cameFrom() { try { return sessionStorage.getItem("havruta.from") ?? ""; } catch { return ""; } }
/** The page they came from (/technion, /tau, /msc…): its link opens the same page on the computer. Never a demo or a #address. */
export function computerLink(from = cameFrom()): string {
  return (isTestSite() ? `${location.origin}/` : SITE_URL) + (/^[a-z]{2,20}$/.test(from) ? from : "");
}
const from = (id?: string) => INSTITUTIONS.find((i) => i.id === (id ?? pickedOnMap() ?? `il-${cameFrom()}`));
/** Its Moodle needs a newer extension than the store has: on the computer too it is a copied link for now, so no "one click" is promised. */
export const linkOnly = (id?: string) => !!from(id)?.launchNeedsRelogin && !storeHas(RELOGIN_VERSION);

/** Can it be connected on a phone at all? Not where the Moodle gives apps no key: there only the extension reads it. */
export const hereWorks = (id?: string) => !from(id)?.sessionOnly;

const steps = (link: boolean): [IconName, string][] => [link ? ["layers", "open"] : ["puzzle", "install"], ["cap", "login"], ["qr", "scan"]];
const quiet = "min-h-11 px-2 text-sm font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline";

export interface BridgeProps {
  /** Go on from this phone, without a computer. */
  onHere?: () => void;
  onDemo?: () => void;
  /** Bring the backup from Google Drive. Left out where Google is not set up, and in the demo. */
  /** The backup is in another cloud (Dropbox, OneDrive): the list of them all. */
  onOtherCloud?: () => void;
  onRestore?: () => Promise<void> | void;
  /** Inside a dialog that already shows the headline, and in the demo: no scanning, which would touch the real vault. */
  inDialog?: boolean;
  /** The institution chosen on the connect screen; else the page they came from. */
  institution?: string;
}

export default function Bridge({ onHere, onDemo, onRestore, onOtherCloud, inDialog, institution }: BridgeProps) {
  const { t } = useTranslation();
  const [scan, setScan] = useState(false), [busy, setBusy] = useState(false);
  const ready = useAllTexts(), copyOnly = linkOnly(institution), here = !!onHere && hereWorks(institution), link = computerLink();
  if (!ready) return <div className="h-96 animate-pulse rounded-2xl bg-slate-100" />;
  const count = (d: string) => track("onboarding", `mobile-bridge-${d}`);
  const canShare = typeof navigator.share === "function";
  async function pass() {
    if (canShare) {
      try { await navigator.share({ title: t("app.name"), text: t("bridge.message"), url: link }); count("share"); return; }
      catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(link); toast(t("bridge.copied")); count("copy"); }
    catch { toast(link, 8000); }
  }
  return (
    <div data-bridge className="space-y-5">
      {!inDialog && <h1 className="text-balance text-2xl font-extrabold leading-tight text-slate-900">{t(here ? "bridge.titleHere" : copyOnly ? "bridge.titleLink" : "bridge.title")}</h1>}
      {here ? <>
        <div className="space-y-2">
          <Button className="min-h-12 w-full text-base" onClick={onHere}><AppIcon n="phone" /> {t("bridge.hereNow")}</Button>
          <p className="text-sm leading-relaxed text-slate-600">{t("bridge.hereHow")}</p>
        </div>
        <div className="border-t border-slate-100 pt-4">
          <h2 className="font-bold text-slate-900">{t("bridge.nearby")}</h2>
          <p className="text-sm leading-relaxed text-slate-600">{t(copyOnly ? "bridge.whyLink" : "bridge.why")}</p>
        </div>
      </> : <p className="text-sm leading-relaxed text-slate-600">{t(copyOnly ? "bridge.whyLink" : "bridge.why")}</p>}
      <ol className="relative space-y-4">
        {steps(copyOnly).map(([icon, k], i) => (
          <li key={k} className="relative flex gap-3">
            {i < 2 && <span aria-hidden className="absolute -bottom-4 start-5 top-10 w-px bg-slate-200" />}
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-lg text-brand-700"><AppIcon n={icon} /></span>
            <span className="min-w-0 pt-0.5 text-sm"><b className="block font-semibold text-slate-900">{t(`bridge.steps.${k}.title`)}</b><span className="text-slate-600">{t(`bridge.steps.${k}.body`)}</span></span>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <a href={whatsappUrl(`${t("bridge.message")}\n${link}`)} target="_blank" rel="noopener noreferrer" onClick={() => count("whatsapp")}
          className={`flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-center text-[15px] font-semibold leading-snug transition active:scale-[0.98] ${here ? "border border-slate-200 text-slate-800" : "bg-brand-700 text-white hover:bg-brand-800"}`}><AppIcon n="chat" /> {t("bridge.whatsapp")}</a>
        <button type="button" onClick={() => void pass()} aria-label={t(canShare ? "bridge.share" : "bridge.copy")} title={t(canShare ? "bridge.share" : "bridge.copy")}
          className="grid min-h-12 w-12 shrink-0 place-items-center rounded-xl border border-slate-200 text-lg text-slate-700 transition hover:bg-slate-50 active:scale-[0.98]"><AppIcon n={canShare ? "send" : "copy"} /></button>
      </div>
      {!inDialog && (
        <div className="space-y-2">
          <button type="button" aria-expanded={scan} onClick={() => { setScan(!scan); if (!scan) count("qr"); }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-200 px-3.5 text-start text-sm font-semibold text-slate-800 transition hover:bg-slate-50"><AppIcon n="qr" className="text-xl text-brand-700" /><span className="min-w-0 flex-1">{t("bridge.scan")}</span><AppIcon n="chevron" className={`transition ${scan ? "rotate-180" : ""}`} /></button>
          {scan && <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-slate-100" />}><ScanQr /></Suspense>}
          {onRestore && <button type="button" disabled={busy} onClick={async () => { count("google-restore"); setBusy(true); try { await onRestore(); } finally { setBusy(false); } }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-200 px-3.5 text-start text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-60"><AppIcon n="cloud" className="text-xl text-brand-700" /><span className="min-w-0 flex-1">{t(busy ? "common.loading" : "bridge.restore")}</span></button>}
          {onOtherCloud && <button type="button" className={quiet} onClick={() => { count("other-cloud"); onOtherCloud(); }}>{t(onRestore ? "bridge.otherCloud" : "bridge.anyCloud")}</button>}
          {(onRestore || onOtherCloud) && <p className="text-xs text-slate-500">{t("bridge.restoreNote")}</p>}
        </div>
      )}
      {(onDemo || (onHere && !here)) && <div className="flex flex-col items-center border-t border-slate-100 pt-2 text-center">
        {onDemo && <button type="button" className={quiet} onClick={onDemo}>{t("bridge.demo")}</button>}
        {onHere && !here && <button type="button" className={quiet} onClick={onHere}>{t("bridge.here")}</button>}
      </div>}
    </div>
  );
}
