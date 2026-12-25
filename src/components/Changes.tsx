/** What changed on Moodle since the last sync: a digest on the dashboard and an activity log per course. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { getChanges, markChangesRead, type Change, type ChangeKind } from "../moodle/diffEngine";
import { AppIcon, IconBadge, type IconName } from "./ui/AppIcons";
import type { Tone } from "./ui/palette";
import type { Sees } from "../grades/degreeStore";

const ICON: Record<ChangeKind, IconName> = { file: "file", recording: "video", solution: "bulb", assignment: "clipboard", deadline: "alarm", description: "pencil", grade: "chart", announcement: "pin", forum: "chat" };
const TONE: Record<ChangeKind, Tone> = { file: "sky", recording: "rose", solution: "mint", assignment: "sky", deadline: "amber", description: "violet", grade: "mint", announcement: "violet", forum: "teal" };

function Row({ c, course }: { c: Change; course?: string }) {
  const { t, i18n } = useTranslation();
  const date = (sec?: number) => (sec ? new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }).format(sec * 1000) : t("changes.noDate"));
  const detail = c.kind === "deadline" ? t(!c.from || !c.to ? "changes.dateSet" : c.to > c.from ? "changes.later" : "changes.earlier", { from: date(c.from), to: date(c.to) })
    : c.kind === "file" && c.where ? t("changes.inFolder", { where: c.where }) : t(`changes.kind.${c.kind}`);
  return (
    <li>
      <a href={c.href} onClick={() => void markChangesRead((x) => x.id === c.id)} className="flex items-start gap-2.5 rounded-xl px-2 py-2 transition hover:bg-slate-50">
        <IconBadge n={ICON[c.kind]} tone={TONE[c.kind]} size={30} />
        <span className="min-w-0 flex-1">
          <span className={`block break-words text-sm ${c.read ? "text-slate-600" : "font-semibold text-slate-900"}`}><bdi>{c.title}</bdi></span>
          <span className={`block text-xs ${c.kind === "deadline" && !c.read ? "font-medium text-amber-800" : "text-slate-500"}`}>{detail}{course && <> · {course}</>}</span>
        </span>
        {!c.read && <><span className="sr-only">{t("changes.unread")}</span><span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-600" /></>}
      </a>
    </li>
  );
}

export default function Changes({ courseId, sees = () => true }: { courseId?: string; sees?: Sees }) {
  const { t, i18n } = useTranslation();
  const prefs = useCoursePrefs();
  const all = useLiveQuery(getChanges, []);
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const names = useMemo(() => new Map(courses.map((c) => [c.id, courseName(c, prefs)])), [courses, prefs]);
  const [open, setOpen] = useState<boolean | null>(null);
  const [more, setMore] = useState(false);
  const list = (all ?? []).filter((c) => (courseId ? c.courseId === courseId : !isHidden(c.courseId, prefs) && sees(c.courseId)));
  const unread = list.filter((c) => !c.read).length;
  // On the dashboard the card is there only while something is new; the course keeps its whole log.
  if (!list.length || (!courseId && !unread && !open)) return null;
  const isOpen = open ?? (courseId ? unread > 0 : matchMedia("(min-width: 768px)").matches); // one line on a phone
  const base = courseId ? list : list.filter((c) => !c.read || open);
  const first = courseId ? 5 : 3; // one line on the dashboard
  const shown = base.slice(0, more ? 100 : first);
  const days = [...new Set(shown.map((c) => new Date(c.at).toDateString()))];
  const dayName = (d: string) => new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { weekday: "long", day: "numeric", month: "long" }).format(new Date(d));
  return (
    <section data-changes className={`card rounded-2xl bg-white px-4 shadow-sm ${isOpen ? "py-4" : "py-1"} ${courseId ? "" : "lg:order-first lg:col-span-12"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1">
          <button type="button" onClick={() => setOpen(!isOpen)} aria-expanded={isOpen} className="flex min-h-10 w-full items-center gap-2 text-start text-sm font-bold text-slate-900 sm:text-base">
            <span className="min-w-0">{courseId ? t("changes.log") : <><span className="sm:hidden">{t("changes.short")}</span><span className="max-sm:hidden">{t("changes.title")}</span></>}</span>
            {unread > 0 && <span className="pill-info rounded-full px-2 py-0.5 text-xs">{unread}</span>}
            <span aria-hidden className={`text-slate-400 transition ${isOpen ? "rotate-180" : ""}`}><AppIcon n="chevron" /></span>
          </button>
        </h2>
        {unread > 0 && <button type="button" className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 transition hover:bg-brand-50" onClick={() => void markChangesRead((c) => (courseId ? c.courseId === courseId : !isHidden(c.courseId, prefs) && sees(c.courseId)))}><AppIcon n="check" /> {t("changes.markAll")}</button>}
      </div>
      {isOpen && (
        <div className="mt-2 space-y-2">
          {days.map((d) => (
            <div key={d}>
              <h3 className="px-1 text-xs font-medium text-slate-500">{dayName(d)}</h3>
              <ul className={`-mx-2 ${courseId ? "" : "grid md:grid-cols-3"}`}>{shown.filter((c) => new Date(c.at).toDateString() === d).map((c) => <Row key={c.id} c={c} course={courseId ? undefined : names.get(c.courseId)} />)}</ul>
            </div>
          ))}
          {base.length > first && <button type="button" onClick={() => setMore(!more)} className="text-xs font-medium text-brand-700 hover:underline">{more ? t("changes.less") : t("changes.more", { count: base.length - first })}</button>}
        </div>
      )}
    </section>
  );
}
