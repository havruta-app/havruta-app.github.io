/** The latest messages from the courses. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../../db/db";
import { courseName, useCoursePrefs } from "../../courses/prefs";
import { decodeEntities } from "../../util/text";
import { useRecentDiscussions } from "../Announcements";
import { htmlText } from "../SafeHtml";
import { toast } from "../fx";
import { AppIcon } from "../ui/AppIcons";
import { useHold } from "../settle";
import { DAY, type Lens, useCourseMap, Widget, linkCls, Empty, varsOf, ROW } from "./shared";

const ago = (sec: number, lang: string) => {
  const d = Date.now() / 1000 - sec;
  const rtf = new Intl.RelativeTimeFormat(lang === "he" ? "he" : "en", { numeric: "auto" });
  if (d < 3600) return rtf.format(-Math.max(1, Math.round(d / 60)), "minute");
  if (d < DAY) return rtf.format(-Math.round(d / 3600), "hour");
  if (d < 7 * DAY) return rtf.format(-Math.round(d / DAY), "day");
  return new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short" }).format(sec * 1000);
};

const DISMISSED = "dash.dismissedMessages";

/** Messages put away from the dashboard (only there: the course and Moodle still show them). */
export function splitDismissed<T extends { id: string }>(list: T[], dismissed: string[], limit: number) {
  const set = new Set(dismissed);
  return { shown: list.filter((d) => !set.has(d.id)).slice(0, limit), put: list.filter((d) => set.has(d.id)) };
}

export function MessagesWidget({ sees }: { sees: Lens["sees"] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const prefs = useCoursePrefs();
  const all = useRecentDiscussions(40, sees);
  const put0 = useLiveQuery(() => getKV<string[]>(DISMISSED, []), []), dismissed = put0 ?? [];
  useHold(!all || !put0);
  const [showRead, setShowRead] = useState(false);
  const { shown, put } = splitDismissed(all ?? [], dismissed, 3);
  const recent = showRead ? [...shown, ...put.slice(0, 10)] : shown;
  // Keep the list short: the newest 300 are enough.
  const save = (ids: string[]) => void setKV(DISMISSED, [...new Set(ids)].slice(-300));
  const dismiss = (id: string) => { save([...dismissed, id]); toast(t("brief.dismissed"), 3500, { label: t("dnd.undo"), run: () => save(dismissed.filter((x) => x !== id)) }); };
  const courses = useCourseMap();
  return (
    <Widget tour="messages" icon="chat" tone="violet" title={t("brief.messages")} action={<a href="#/messages" className={linkCls}>{t("brief.allMessages")}</a>}>
      {!recent.length ? <Empty icon={all?.length ? "checkCircle" : "mail"} text={all?.length ? t("brief.allRead") : t("brief.noMessages")} /> : (
        <ul className="rows">
          {recent.map((d) => (
            <li key={d.id} style={varsOf(courses.get(d.courseId))} className={`${ROW} group/msg relative ${dismissed.includes(d.id) ? "opacity-60" : ""}`}>
              {!dismissed.includes(d.id) && (
                <button type="button" onClick={() => dismiss(d.id)} title={t("brief.markRead")} aria-label={`${t("brief.markRead")}: ${decodeEntities(d.subject)}`}
                  className="absolute bottom-1 end-1 z-10 flex h-8 w-8 items-center justify-center rounded-lg text-sm text-slate-400 transition hover:bg-emerald-50 hover:text-slate-900 focus:opacity-100 sm:opacity-0 sm:group-hover/msg:opacity-100"><AppIcon n="check" /></button>
              )}
              <a href={`#/course/${encodeURIComponent(d.courseId)}?tab=forums&d=${encodeURIComponent(d.id)}`} onClick={() => { if (!dismissed.includes(d.id)) save([...dismissed, d.id]); }} className="block py-2">
                <span className="flex items-center gap-2 text-xs">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${d.read ? "opacity-40" : ""}`} style={{ background: "var(--course-accent)" }} />
                  <span className="min-w-0 flex-1 truncate font-medium" style={{ color: "var(--course-text)" }}>{d.author && <>{decodeEntities(d.author)} · </>}{courseName(courses.get(d.courseId), prefs)}</span>
                  <span className="shrink-0 text-slate-500">{ago(d.modified, lang)}</span>
                </span>
                <span className={`block truncate text-sm ${d.read ? "text-slate-700" : "font-semibold text-slate-900"}`}>{d.kind === "announcement" && <AppIcon n="pin" className="me-1 text-slate-400" />}{decodeEntities(d.subject)}</span>
                <span className="line-clamp-1 pe-7 text-xs text-slate-500">{htmlText(d.message).slice(0, 220)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {(shown.length > 0 || put.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {shown.length > 1 && <button type="button" onClick={() => { const ids = shown.map((d) => d.id); save([...dismissed, ...ids]); toast(t("brief.dismissedAll"), 3500, { label: t("dnd.undo"), run: () => save(dismissed) }); }} className="font-medium text-slate-500 hover:text-brand-700"><AppIcon n="check" /> {t("brief.markAllRead")}</button>}
          {put.length > 0 && <button type="button" onClick={() => setShowRead(!showRead)} aria-pressed={showRead} className="font-medium text-slate-500 hover:text-brand-700">{showRead ? t("brief.hideRead") : t("brief.showRead", { count: put.length })}</button>}
        </div>
      )}
    </Widget>
  );
}
