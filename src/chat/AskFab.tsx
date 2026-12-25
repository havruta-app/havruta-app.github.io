/**
 * The assistant's button, on every screen. It opens the AI about what is on screen: this course, the grades, or everything.
* On a phone it sits in the top bar, so it never covers what is being read. On a computer it floats:
 * it steps aside while the page is read downwards, and on screens that have a chat or a drawing board of their own.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNarrow } from "../workspace/pane";
import { useTranslation } from "react-i18next";
import { useRoute } from "../components/hooks";
import DuoMoodAvatar from "../components/ui/DuoMoodAvatar";
import { askAi } from "./open";

const OWN = new Set(["groups", "connect", "join", "mail", "admin", "news"]);

/** A broken address ("%zz") must not take the screen down. */
const decoded = (s: string) => { try { return decodeURIComponent(s); } catch { return undefined; } };

export default function AskFab() {
  const { t } = useTranslation(), route = useRoute();
  const [away, setAway] = useState(false);
  useEffect(() => {
    let last = scrollY;
    const on = () => { const y = scrollY; if (Math.abs(y - last) < 12) return; setAway(y > last && y > 120); last = y; };
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, []);
  const bar = useNarrow(768) ? document.getElementById("ask-slot") : null;
  useEffect(() => setAway(false), [route[0], route[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const inChat = /[?&]tab=(ai|staff|study|notes)\b/.test(location.hash);
  if (OWN.has(route[0] ?? "") || inChat) return null;
  const courseId = route[0] === "course" && route[1] ? decoded(route[1]) : undefined;
  const ask = () => askAi({ place: route[0] === "grades" ? "grades" : "general", courseId });
  if (bar) return createPortal(<button type="button" data-ask-fab onClick={ask} aria-label={t("chat.askAi")} title={t("chat.askAi")} className="grid h-11 w-10 place-items-center"><DuoMoodAvatar mood="welcome" size={30} /></button>, bar);
  return (
    <button type="button" className="ask-fab" data-ask-fab data-away={away} aria-label={t("chat.askAi")} title={t("chat.askAi")} onClick={ask}>
      <DuoMoodAvatar mood="welcome" size={50} />
    </button>
  );
}
