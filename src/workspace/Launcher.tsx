/** A new tab: one click to a course or a screen. */
import "./workspace.css";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { CourseAvatar } from "../components/look";
import { PageTitle } from "../components/ui";
import { IconBadge } from "../components/ui/AppIcons";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { db } from "../db/db";
import { useLens } from "../grades/degreeStore";
import { PLACES } from "./look";

const FIRST = ["grades", "calendar", "schedule", "notebooks", "cards", "focus", "", "recordings", "groups"];

export default function Launcher() {
  const { t } = useTranslation(), prefs = useCoursePrefs(), lens = useLens();
  const all = useLiveQuery(() => db.courses.toArray(), []);
  if (!all) return null;
  const mine = all.filter((c) => !isHidden(c.id, prefs) && lens.sees(c.id));
  const latest = mine.reduce((m, c) => ((c.semester ?? "") > m ? c.semester! : m), "");
  const courses = mine.filter((c) => (c.semester ?? "") === latest).concat(mine.filter((c) => latest && !c.semester)).slice(0, 12);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageTitle n="plus" tone="slate">{t("workspace.newTab")}</PageTitle>
      {courses.length > 0 && <section aria-label={t("nav.courses")} className="ws-tiles">
        {courses.map((c) => <a key={c.id} href={`#/course/${encodeURIComponent(c.id)}`} className="ws-tile"><CourseAvatar course={c} size={32} /><span className="line-clamp-2 min-w-0"><bdi>{courseName(c, prefs)}</bdi></span></a>)}
      </section>}
      <section aria-label={t("workspace.places")} className="ws-tiles">
        {FIRST.map((p) => <a key={p} href={`#/${p}`} className="ws-tile"><IconBadge n={PLACES[p].icon} tone={PLACES[p].tone} /><span className="truncate">{t(PLACES[p].label)}</span></a>)}
      </section>
      <p className="text-xs text-slate-500">{t("workspace.tip")}</p>
    </div>
  );
}
