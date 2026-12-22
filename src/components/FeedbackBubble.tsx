/**
 * The floating help button, on the side opposite the menu. Opens the offline help assistant
 * (how-to answers) with the contact options (Instagram, copy non-sensitive details, GitHub) in its
 * second tab. Can be tucked away; the same links stay in Settings.
 */
import { Suspense, lazy, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { debugInfo } from "./StuckHelp";
import { toast } from "./fx";
import { ASK_EVENT, type AskDetail } from "../chat/open";
import { AppIcon } from "./ui/AppIcons";

const Assistant = lazy(() => import("../help/Assistant"));
const AskPanel = lazy(() => import("../chat/AskPanel"));
export const HIDE_KEY = "havruta.feedback.hidden";
export const SHOW_EVENT = "havruta:feedback-show";
/** Opens the feedback panel from anywhere (dispatch it by name, so callers needn't load this file). */
export const OPEN_EVENT = "havruta:feedback-open";
/** Brings the help button back after it was tucked away. */
export function showFeedbackBubble() { localStorage.removeItem(HIDE_KEY); dispatchEvent(new Event(SHOW_EVENT)); }

export default function FeedbackBubble() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === "1");
  useEffect(() => { const on = () => setHidden(false); addEventListener(SHOW_EVENT, on); return () => removeEventListener(SHOW_EVENT, on); }, []);
  useEffect(() => { const on = () => { setHidden(false); setOpen(true); }; addEventListener(OPEN_EVENT, on); return () => removeEventListener(OPEN_EVENT, on); }, []);
  // The AI panel is opened from many screens; it lives here because this is on every one of them.
  const [ask, setAsk] = useState<AskDetail | null>(null);
  useEffect(() => { const on = (e: Event) => { setOpen(false); setAsk((e as CustomEvent<AskDetail>).detail); }; addEventListener(ASK_EVENT, on); return () => removeEventListener(ASK_EVENT, on); }, []);
  const panel = ask && <Suspense fallback={null}><AskPanel ask={ask} onClose={() => setAsk(null)} /></Suspense>;
  if (hidden) return panel;
  return (<>{panel}
    <div className={`group fixed ${open ? "" : "[body:has([data-board])_&]:hidden"} bottom-[calc(5.5rem+env(safe-area-inset-bottom))] end-4 z-30 flex items-center gap-1 md:bottom-5 md:end-5 print:hidden`}>
      <button type="button" onClick={() => { localStorage.setItem(HIDE_KEY, "1"); setHidden(true); toast(t("feedback.hidden"), 6000, { label: t("feedback.undo"), run: showFeedbackBubble }); }} aria-label={t("feedback.hide")} title={t("feedback.hide")}
        className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-xs text-slate-500 opacity-0 shadow ring-1 ring-slate-200 transition focus:opacity-100 group-hover:opacity-100"><AppIcon n="x" /></button>
      <button type="button" data-tour="assistant" onClick={() => setOpen(true)} aria-label={t("feedback.open")} title={t("feedback.open")}
        className="flex h-12 w-12 items-center justify-center rounded-full bg-navy text-xl text-white shadow-xl transition hover:scale-105"><AppIcon n="chat" /></button>
      {open && <Suspense fallback={null}><Assistant onClose={() => setOpen(false)}
        info={debugInfo({ lang: i18n.language, standalone: matchMedia?.("(display-mode: standalone)").matches })} /></Suspense>}
    </div></>
  );
}
