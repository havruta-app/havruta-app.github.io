/** Courses in folds by semester. The current one is open and earlier ones closed, until the student chooses otherwise. */
import { useState, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV, type Course } from "../db/db";
import { arrange, currentCourses, semKey } from "../courses/arrange";
import { PREFS_KEY, setSemester, type CoursePrefs } from "../courses/prefs";
import { semLabel } from "../util/semester";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

/** The three semesters of the dragged course's year, with the ones already in the list: newest first. */
function dropSemesters(c: Course, known: string[]) {
  const own = semKey(c), now = new Date(), year = own ? own.slice(0, 4) : String(now.getFullYear() - (now.getMonth() >= 8 ? 0 : 1));
  return [...new Set([...known, `${year}A`, `${year}B`, `${year}S`])].filter(Boolean).sort().reverse();
}

/** A course dragged onto a semester moves there: onto its fold, or onto the bar that shows while dragging. `place` keeps the choice apart per list. A single semester is shown without a fold. */
export function SemesterFolds({ place, courses, children }: { place: string; courses: Course[]; children: (list: Course[]) => ReactNode }) {
  const { t } = useTranslation();
  const chosen = useLiveQuery(() => getKV<Record<string, boolean>>("dash.semOpen", {}), []) ?? {};
  const groups = arrange(courses, "semester", (c) => ({ semester: semKey(c), institution: "", degree: "" }));
  const [drag, setDrag] = useState<Course | null>(null), [over, setOver] = useState("");
  const start = (e: DragEvent) => {
    const href = (e.target as Element).closest?.('a[href^="#/course/"]')?.getAttribute("href");
    const id = href && decodeURIComponent(href.slice(9).split("?")[0]), c = courses.find((x) => x.id === id);
    if (c) setTimeout(() => setDrag(c)); // changing the page inside dragstart cancels the drag
  };
  const end = () => { setDrag(null); setOver(""); };
  const drop = (key: string) => drag && key ? {
    onDragOver: (e: DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== key) setOver(key); },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === key ? "" : o)); },
    onDrop: async (e: DragEvent) => {
      e.preventDefault(); end();
      if (semKey(drag) === key) return;
      const before = (await getKV<CoursePrefs>(PREFS_KEY, {}))[drag.id]?.semester ?? null;
      await setSemester([drag.id], key);
      toast(`${t("semesters.moved", { count: 1 })}: ${semLabel(key, t)}`, 6000, { label: t("dnd.undo"), run: () => void setSemester([drag.id], before) });
    },
  } : {};
  const bar = drag && createPortal(
    <div data-sem-bar className="fixed inset-x-0 top-0 z-50 flex justify-center p-3">
      <div className="flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
        <span className="px-2 text-sm text-slate-600">{t("semesters.moveTo")}</span>
        {dropSemesters(drag, groups.map((g) => g.key)).map((s) => <span key={s} data-sem-drop={s} {...drop(s)}
          className={`rounded-xl border px-3 py-2 text-sm font-medium ${over === s ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-700"}`}>{semLabel(s, t)}</span>)}
      </div>
    </div>, document.body);
  const wrap = (body: ReactNode) => <div className="space-y-2" onDragStart={start} onDragEnd={end}>{body}{bar}</div>;
  if (groups.length < 2) return wrap(children(courses));
  const now = new Set(currentCourses(courses).map((c) => c.id));
  return wrap(groups.map((g) => {
    const id = `${place}|${g.key}`, open = chosen[id] ?? g.items.some((c) => now.has(c.id));
    return (
      <div key={g.key || "-"} data-course-sem={g.key || "none"} {...drop(g.key)} className={`space-y-2 rounded-xl ${over && over === g.key ? "bg-brand-50" : ""}`}>
        <button type="button" aria-expanded={open} onClick={() => void setKV("dash.semOpen", { ...chosen, [id]: !open })}
          className="flex min-h-9 w-full items-center gap-2 rounded-lg text-start text-sm font-medium text-slate-700 hover:text-brand-700">
          <span aria-hidden className={`inline-block text-slate-400 transition ${open ? "" : "ltr:-rotate-90 rtl:rotate-90"}`}><AppIcon n="chevron" /></span>
          {semLabel(g.key || "unknown", t)}
          <span className="rounded-full bg-slate-100 px-2 text-xs font-normal text-slate-500">{t("dash.courseCount", { count: g.items.length })}</span>
        </button>
        {open && children(g.items)}
      </div>
    );
  }));
}
