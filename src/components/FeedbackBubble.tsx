/**
 * The floating help button, on the side opposite the menu. Opens the offline help assistant
 * (how-to answers) with the contact options (Instagram, copy non-sensitive details, GitHub) in its
 * second tab. Can be tucked away; the same links stay in Settings.
 */
import { Suspense, lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { debugInfo } from "./StuckHelp";

const Assistant = lazy(() => import("../help/Assistant"));
const HIDE_KEY = "havruta.feedback.hidden";

export default function FeedbackBubble() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === "1");
  if (hidden) return null;
  return (
    <div className="group fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] end-4 z-30 flex items-center gap-1 md:bottom-5 md:end-5 print:hidden">
      <button type="button" onClick={() => { localStorage.setItem(HIDE_KEY, "1"); setHidden(true); }} aria-label={t("feedback.hide")} title={t("feedback.hide")}
        className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-xs text-slate-500 opacity-0 shadow ring-1 ring-slate-200 transition focus:opacity-100 group-hover:opacity-100">✕</button>
      <button type="button" data-tour="assistant" onClick={() => setOpen(true)} aria-label={t("feedback.open")} title={t("feedback.open")}
        className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-700 text-xl text-white shadow-lg ring-4 ring-white/60 transition hover:scale-105 hover:bg-brand-800">💬</button>
      {open && <Suspense fallback={null}><Assistant onClose={() => setOpen(false)}
        info={debugInfo({ lang: i18n.language, standalone: matchMedia?.("(display-mode: standalone)").matches })} /></Suspense>}
    </div>
  );
}
