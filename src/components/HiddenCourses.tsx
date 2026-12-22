/** The lists of hidden and deleted courses, with one click to bring one back. Apart from CourseNameEdit so the first screen stays light. */
import { useTranslation } from "react-i18next";
import { db, type Course } from "../db/db";
import { courseName, isHidden, removedCourses, setHidden, setRemoved, useCoursePrefs } from "../courses/prefs";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

/** "Hidden courses (N)": collapsed list with one-click unhide. Renders nothing when none are hidden. */
export function HiddenCourses({ courses }: { courses: Course[] }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const list = courses.filter((c) => isHidden(c.id, prefs));
  if (!list.length) return null;
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <summary className="cursor-pointer list-none text-sm font-medium text-slate-600">
        <span aria-hidden className="me-1 inline-block transition group-open:rotate-90 rtl:group-open:-rotate-90"><AppIcon n="next" /></span><AppIcon n="eyeOff" /> {t("cprefs.hiddenCount", { count: list.length })}
      </summary>
      <ul className="mt-2 divide-y divide-slate-100">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-2">
            <a href={`#/course/${encodeURIComponent(c.id)}`} className="min-w-0 flex-1 break-words text-sm text-slate-700 hover:text-brand-700">{courseName(c, prefs)}</a>
            <button className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50" onClick={() => setHidden(c.id, false)}><AppIcon n="eye" /> {t("cprefs.unhide")}</button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Courses the student deleted: one click brings a course back at the next sync. */
export function RemovedCourses() {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const list = removedCourses(prefs);
  if (!list.length) return null;
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <summary className="cursor-pointer list-none text-sm font-medium text-slate-600">
        <span aria-hidden className="me-1 inline-block transition group-open:rotate-90 rtl:group-open:-rotate-90"><AppIcon n="next" /></span><AppIcon n="trash" /> {t("cprefs.removedCount", { count: list.length })}
      </summary>
      <ul className="mt-2 divide-y divide-slate-100">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1 break-words text-sm text-slate-500"><bdi>{c.name}</bdi></span>
            <button className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50" onClick={async () => {
              await setRemoved(c.id, undefined);
              toast(t("cprefs.restored"));
              const acc = await db.accounts.get(c.id.slice(0, c.id.lastIndexOf(":")));
              if (acc) { const { syncAccount } = await import("../moodle/sync"); void syncAccount(acc).catch(() => {}); }
            }}><AppIcon n="reply" /> {t("cprefs.restore")}</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
