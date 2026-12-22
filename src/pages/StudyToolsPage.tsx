/**
 * Flashcards and notebooks across all courses: what is due today and where each course's material lives.
 * The work itself happens inside the course (its Study and Notes tabs); this page is the way in.
 */
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { CourseAvatar } from "../components/look";
import { Card, PageTitle } from "../components/ui";
import { Suspense, lazy } from "react";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
// The notes-folder status (and the folder code) loads only on the notebooks page.
const CourseNotesStatus = lazy(() => import("../components/NotesFolderStatus").then((m) => ({ default: m.CourseNotesStatus })));
const FolderSummary = lazy(() => import("../components/NotesFolderStatus").then((m) => ({ default: m.FolderSummary })));

export function StudyToolsPage({ kind }: { kind: "cards" | "notes" }) {
  const { t, i18n } = useTranslation();
  const prefs = useCoursePrefs();
  const data = useLiveQuery(async () => {
    const [courses, cards, notes] = await Promise.all([db.courses.toArray(), db.flashcards.toArray(), db.notes.toArray()]);
    return { courses, cards, notes };
  }, []);
  if (!data) return null;
  const now = Date.now();
  const courses = data.courses.filter((c) => !isHidden(c.id, prefs));
  const href = (id: string, tab: string, extra = "") => `#/course/${encodeURIComponent(id)}?tab=${tab}${extra}`;
  const rows = courses.map((c) => {
    const cards = data.cards.filter((k) => k.courseId === c.id);
    const notes = data.notes.filter((n) => n.courseId === c.id).sort((a, b) => b.updatedAt - a.updatedAt);
    return { c, total: kind === "cards" ? cards.length : notes.length, due: cards.filter((k) => k.due <= now).length, notes };
  }).sort((a, b) => (b.due - a.due) || (b.total - a.total));
  const dueAll = rows.reduce((n, r) => n + r.due, 0);
  const recent = data.notes.filter((n) => courses.some((c) => c.id === n.courseId)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6);
  const fmt = new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short" });

  return (
    <div data-tour="tools" className="mx-auto max-w-4xl space-y-5">
      <header>
        <PageTitle n={kind === "cards" ? "layers" : "notebook"} tone={kind === "cards" ? "violet" : "mint"}>{t(kind === "cards" ? "tools.cardsTitle" : "tools.notesTitle")}</PageTitle>
        <p className="mt-1 text-sm text-slate-600">{kind === "cards" ? (dueAll ? t("tools.dueToday", { count: dueAll }) : t("tools.cardsSub")) : t("tools.notesSub")}</p>
      </header>
      {kind === "notes" && <Suspense fallback={null}><FolderSummary /></Suspense>}
      {kind === "notes" && recent.length > 0 && (
        <Card className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-700">{t("tools.recentNotes")}</h2>
          <ul className="divide-y divide-slate-100">
            {recent.map((n) => (
              <li key={n.id}><a href={href(n.courseId, "notes", `&note=${encodeURIComponent(n.id)}`)} className="flex min-h-11 items-center gap-3 rounded-lg px-1 py-2 hover:bg-slate-50">
                <span aria-hidden><AppIcon n="clipboard" /></span>
                <span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium text-slate-800">{n.title || t("tools.untitled")}</span>
                  <span className="block text-xs text-slate-500">{courseName(courses.find((c) => c.id === n.courseId))}</span></span>
                <span className="shrink-0 text-xs text-slate-400">{fmt.format(n.updatedAt)}</span>
              </a></li>
            ))}
          </ul>
        </Card>
      )}
      {courses.length === 0 ? (
        <Card className="py-10 text-center"><IconBadge n={kind === "cards" ? "layers" : "notebook"} tone={kind === "cards" ? "violet" : "mint"} size={56} /><p className="mt-2 text-sm text-slate-600">{t("tools.noCourses")}</p></Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {rows.map(({ c, total, due }) => (
            <a key={c.id} href={href(c.id, kind === "cards" ? "study" : "notes")} className="card lift flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <CourseAvatar course={c} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-semibold text-slate-800">{courseName(c, prefs)}</span>
                {kind === "cards" ? <span className="block text-xs text-slate-500">{t("tools.cardCount", { count: total })}</span> : <Suspense fallback={<span className="block text-xs text-slate-500">{t("tools.noteCount", { count: total })}</span>}><CourseNotesStatus courseId={c.id} compact /></Suspense>}
              </span>
              {kind === "cards" && due > 0 && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">{t("tools.due", { count: due })}</span>}
              <AppIcon n="next" className="text-slate-400" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
