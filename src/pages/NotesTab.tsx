/** The course's side of its notebook: a way into it, the last notes, and what belongs to the course itself (map, files, syllabus). The notebook is on its own screen (NotebooksPage). */
import "../components/notes/notes.css";
import "../components/notes/books.css";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { bookVars } from "../components/notes/BookDialogs";
import { itemsOf } from "../components/notes/BookTree";
import { useShelf } from "../components/notes/rows";
import { CourseNotesStatus } from "../components/NotesFolderStatus";
import { toast } from "../components/fx";
import { Syllabus } from "../components/Syllabus";
import { AppIcon } from "../components/ui/AppIcons";
import { diskSoon } from "../notes/disk";
import { bookHref, createNote, notesIn } from "../notes/tree";
import { usePane } from "../workspace/pane";
const ConceptMap = lazy(() => import("../components/ConceptMap").then((m) => ({ default: m.ConceptMap })));
const MyNotes = lazy(() => import("../components/MyNotes").then((m) => ({ default: m.MyNotes })));
const VIEWS = ["notes", "map", "mine", "syllabus"] as const, wait = <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />;

export function NotesTab({ courseId }: { courseId: string }) {
  const { t, i18n } = useTranslation(), pane = usePane(), read = () => new URLSearchParams(pane.hash().split("?")[1]);
  // Links from before the notebook had a screen of its own: straight to the note, or to the printed sheet.
  useEffect(() => { const h = () => { const q = read(), note = q.get("note"); if (note || q.get("sheet") === "1") { pane.replace(`${bookHref(courseId, note ?? undefined)}${q.get("sheet") === "1" ? "?sheet=1" : ""}`); dispatchEvent(new HashChangeEvent("hashchange")); } }; h(); return pane.listen(h); }, [courseId, pane]); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState<(typeof VIEWS)[number]>(() => { const v = read().get("view"); return VIEWS.find((x) => x === v) ?? "notes"; });
  const shelf = useShelf(), book = shelf?.byId.get(courseId), others = shelf?.books.filter((b) => b.extra && b.course?.id === courseId) ?? [], notes = useLiveQuery(async () => (view === "map" ? (await notesIn(courseId)).filter((n) => !n.deleted) : []), [courseId, view]);
  const open = (id: string) => { location.hash = bookHref(courseId, id); };
  return (
    <div>
      <CourseNotesStatus courseId={courseId} />
      <div role="tablist" aria-label={t("notes.sections")} className="mb-3 inline-flex max-w-full overflow-x-auto rounded-xl bg-slate-100 p-1 text-sm">
        {VIEWS.map((v) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} data-tour={v === "mine" ? "mynotes" : undefined} className={`shrink-0 rounded-lg px-3 py-1 ${view === v ? "bg-white font-semibold shadow-sm" : "text-slate-600"}`}><AppIcon n={v === "notes" ? "notebook" : v === "map" ? "map" : v === "mine" ? "download" : "checkCircle"} /> {t(v === "notes" ? "course.notes" : v === "map" ? "conceptMap.tab" : v === "mine" ? "myNotes.title" : "syllabus.title")}</button>)}
      </div>
      {view === "syllabus" ? <Syllabus courseId={courseId} /> : view === "map" ? <Suspense fallback={wait}>{notes && <ConceptMap courseId={courseId} notes={notes} onOpen={open} />}</Suspense>
        : view === "mine" ? <Suspense fallback={wait}><MyNotes courseId={courseId} onToNote={(title, body) => void createNote({ courseId, title, body }).then((n) => { diskSoon(n.id); toast(t("myNotes.noteMade")); open(n.id); })} /></Suspense>
        : !book ? wait : (
          <section className="space-y-3" data-course-book style={bookVars(book)}>
            <div className="card flex flex-wrap items-center gap-4 rounded-2xl bg-white p-4"><span className="bk-cover bk-small" data-cover={book.cover} aria-hidden /><div className="min-w-0 flex-1 basis-48"><h2 className="break-words font-bold" dir="auto">{book.title}</h2><p className="text-sm text-slate-600">{t("books.items", { count: book.notes.length + book.files.length })}</p></div>
              <a href={bookHref(courseId)} data-open-book className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 font-semibold text-white hover:bg-brand-800">{t("books.openCourse")}</a></div>
            {others.length > 0 && <div><h3 className="nt-head">{t("books.moreOfCourse")}</h3><ul className="flex flex-wrap gap-2">{others.map((b) => <li key={b.id} style={bookVars(b)}><a href={bookHref(b.id)} className="act"><i aria-hidden className="nt-dot" /> <bdi>{b.title}</bdi></a></li>)}</ul></div>}
            {itemsOf(book).length > 0 && <div><h3 className="nt-head">{t("books.recent")}</h3><ul className="card rows rounded-2xl bg-white px-3">{itemsOf(book).slice(0, 6).map((x) => <li key={x.id}><a href={bookHref(courseId, x.id)} data-recent-item={x.id} className="flex min-h-11 items-center gap-3 text-sm"><AppIcon n={x.kind === "note" ? "file" : "pencil"} /><span className="min-w-0 flex-1 truncate"><bdi>{x.title}</bdi></span><small className="text-slate-500">{new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short" }).format(x.at)}</small></a></li>)}</ul></div>}
          </section>)}
    </div>
  );
}
