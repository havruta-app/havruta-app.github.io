/**
 * What opens over every screen: the offline help assistant (how-to answers, and contact options in its
 * second tab) and the AI panel. The buttons that open them live in the sidebar and in the phone's top bar.
 */
import { Suspense, lazy, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { debugInfo } from "./StuckHelp";
import { ASK_EVENT, type AskDetail } from "../chat/open";

const Assistant = lazy(() => import("../help/Assistant"));
const AskFab = lazy(() => import("../chat/AskFab"));
const AskPanel = lazy(() => import("../chat/AskPanel"));
/** Opens the help panel from anywhere (dispatch it by name, so callers needn't load this file). */
export const OPEN_EVENT = "havruta:feedback-open";

export default function FeedbackBubble() {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  useEffect(() => { const on = () => setOpen(true); addEventListener(OPEN_EVENT, on); return () => removeEventListener(OPEN_EVENT, on); }, []);
  // The AI panel is opened from many screens; it lives here because this is on every one of them.
  const [ask, setAsk] = useState<AskDetail | null>(null);
  useEffect(() => { const on = (e: Event) => { setOpen(false); setAsk((e as CustomEvent<AskDetail>).detail); }; addEventListener(ASK_EVENT, on); return () => removeEventListener(ASK_EVENT, on); }, []);
  return (
    <Suspense fallback={null}>
      {!ask && !open && <AskFab />}
      {ask && <AskPanel ask={ask} onClose={() => setAsk(null)} />}
      {open && <Assistant onClose={() => setOpen(false)} info={debugInfo({ lang: i18n.language, standalone: matchMedia?.("(display-mode: standalone)").matches })} />}
    </Suspense>
  );
}
