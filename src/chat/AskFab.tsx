/**
 * The assistant's button, on every screen. It opens the AI about what is on screen: this course, the grades, or everything.
 * It steps aside while the page is read downwards, and on screens that have a chat or a drawing board of their own.
 */
import { useEffect, useState } from "react";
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
  useEffect(() => setAway(false), [route[0], route[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const inChat = /[?&]tab=(ai|staff|study|notes)\b/.test(location.hash);
  if (OWN.has(route[0] ?? "") || inChat) return null;
  const courseId = route[0] === "course" && route[1] ? decoded(route[1]) : undefined;
  return (
    <button type="button" className="ask-fab" data-ask-fab data-away={away} aria-label={t("chat.askAi")} title={t("chat.askAi")} onClick={() => askAi({ place: route[0] === "grades" ? "grades" : "general", courseId })}>
      <DuoMoodAvatar mood="welcome" size={50} />
    </button>
  );
}
