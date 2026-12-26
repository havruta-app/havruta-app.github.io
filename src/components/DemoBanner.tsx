import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { exitDemo, isDemo, resetDemo } from "../demo/mode";
import { startTour } from "../tour/state";
import { onPhone, TO_COMPUTER, stayOnPhone } from "../lib/phone";
import { AppIcon } from "./ui/AppIcons";

const ToComputer = lazy(() => import("./ToComputer"));

const btn = "min-h-9 whitespace-nowrap rounded-lg border border-violet-200 bg-white px-3 text-xs font-medium transition hover:bg-violet-100 active:scale-[0.98]";

/**
 * Always-visible strip while the sample data is shown: the tour, a fresh start, and the ways out.
 * On a phone it is one short row (label, "connect", and a ⋯ for the rest), so the app itself shows first.
 */
export function DemoBanner() {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const [send, setSend] = useState(false);
  useEffect(() => { const open = () => setSend(true); addEventListener(TO_COMPUTER, open); return () => removeEventListener(TO_COMPUTER, open); }, []);
  if (!isDemo()) return null;
  const mine = localStorage.getItem("havruta.account") === "1"; // someone with a Havruta of their own, only having a look
  const extra = (
    <>
      <button type="button" onClick={startTour} className={btn}><AppIcon n="compass" /> {t("demo.tour")}</button>
      <button type="button" onClick={() => { location.hash = "#/course/demo-technion%3A1%3A5?tab=staff&tool=grading"; }} className={btn}><AppIcon n="cap" /> {t("demo.staffMode")}</button>
      <button type="button" onClick={() => { if (confirm(t("demo.resetConfirm"))) void resetDemo(); }} className={btn}><AppIcon n="undo" /> {t("demo.reset")}</button>
      {!mine && <button type="button" onClick={() => void exitDemo("#/")} className={btn}>{t("demo.exit")}</button>}
    </>
  );
  return (
    <div role="region" aria-label={t("demo.banner")} className="border-b border-violet-200 bg-violet-50 text-violet-900">
      <div className="mx-auto flex max-w-6xl items-center gap-x-3 gap-y-2 px-4 py-1.5 text-sm md:flex-wrap md:py-2">
        <span aria-hidden><AppIcon n="flask" /></span>
        <span className="min-w-0 truncate font-semibold">{t("demo.banner")}</span>
        <span className="hidden text-violet-800 lg:inline">{t("demo.bannerHint")}</span>
        <span className="ms-auto flex shrink-0 items-center gap-2">
          <span className="hidden flex-wrap gap-2 md:flex">{extra}</span>
          <button type="button" onClick={() => (onPhone() && !mine ? setSend(true) : void exitDemo("#/"))} className="min-h-9 whitespace-nowrap rounded-lg bg-violet-700 px-3 text-xs font-semibold text-white transition hover:opacity-90 active:scale-[0.98]">{t(mine ? "demo.back" : "demo.connect")}</button>
          <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} aria-controls="demo-more" aria-label={t("demo.more")} title={t("demo.more")}
            className="min-h-9 min-w-9 rounded-lg border border-violet-200 bg-white text-base leading-none hover:bg-violet-100 md:hidden"><AppIcon n="dots" /></button>
        </span>
      </div>
      {more && <div id="demo-more" className="flex flex-wrap gap-2 px-4 pb-2 md:hidden">{extra}</div>}
      {send && <Suspense fallback={null}><ToComputer onClose={() => setSend(false)} onHere={() => { stayOnPhone(); void exitDemo("#/"); }} /></Suspense>}
    </div>
  );
}
