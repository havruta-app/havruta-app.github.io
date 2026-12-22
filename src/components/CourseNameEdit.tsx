/**
 * Rename a course for yourself, or hide it from everyday views. Moodle is never touched:
 * the original name stays visible here, one click away from coming back.
 */
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { Course } from "../db/db";
import { courseName, isHidden, removedCourses, setAlias, setHidden, setRemoved, useCoursePrefs } from "../courses/prefs";
import { db } from "../db/db";
import { go } from "./hooks";
import { isLocalCourse } from "../courses/local";
import { useFocusTrap } from "./useFocusTrap";
import { toast } from "./fx";
import { Button, Card } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const SyllabusScan = lazy(() => import("./SyllabusScan"));

export function CourseNameButton({ course, className = "" }: { course: Course; className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={t("cprefs.edit")} aria-label={t("cprefs.edit")}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-base text-slate-500 hover:bg-white/70 hover:text-brand-700 ${className}`}><AppIcon n="pencil" /></button>
      {open && <CourseNameDialog course={course} onClose={() => setOpen(false)} />}
    </>
  );
}

export function CourseNameDialog({ course, onClose }: { course: Course; onClose: () => void }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const [name, setName] = useState(prefs[course.id]?.alias ?? "");
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true, onClose);
  useEffect(() => { ref.current?.querySelector("input")?.focus(); }, []);
  const hidden = isHidden(course.id, prefs);
  const [scan, setScan] = useState(false);
  if (scan) return <Suspense fallback={null}><SyllabusScan courseId={course.id} onClose={onClose} /></Suspense>;
  const save = async () => { await setAlias(course.id, name); toast(t("cprefs.saved")); onClose(); };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-3 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="cprefs-title" className="w-full max-w-md animate-pop rounded-2xl bg-white p-5 shadow-xl">
        <h2 id="cprefs-title" className="text-lg font-bold text-slate-900">{t("cprefs.title")}</h2>
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="block text-sm font-medium text-slate-700">{t("cprefs.alias")}
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={course.fullname}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900" />
          </label>
          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <div className="font-medium text-slate-500">{t("cprefs.original")}</div>
            <div className="mt-0.5 break-words text-slate-800"><bdi>{course.fullname}</bdi></div>
            {name.trim() && <button type="button" className="mt-2 font-medium text-brand-700 hover:underline" onClick={() => setName("")}><AppIcon n="undo" /> {t("cprefs.reset")}</button>}
          </div>
          <Button type="button" variant="subtle" className="w-full" onClick={() => setScan(true)}><AppIcon n="file" /> {t("scan.open")}</Button>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button type="button" className="rounded-lg px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
              onClick={async () => { await setHidden(course.id, !hidden); toast(hidden ? t("cprefs.unhidden") : t("cprefs.hiddenToast")); onClose(); }}>
              {hidden ? <><AppIcon n="eye" /> {t("cprefs.unhide")}</> : <><AppIcon n="eyeOff" /> {t("cprefs.hide")}</>}
            </button>
            {!isLocalCourse(course) && <button type="button" className="rounded-lg px-2 py-1.5 text-sm text-red-600 hover:bg-red-50"
              onClick={async () => {
                if (!confirm(t("cprefs.removeConfirm", { name: courseName(course, prefs) }))) return;
                const { removeCourse } = await import("../moodle/sync");
                await removeCourse(course.id);
                toast(t("cprefs.removed"));
                onClose();
                if (location.hash.startsWith("#/course/")) go("courses");
              }}><AppIcon n="trash" /> {t("cprefs.remove")}</button>}
            <div className="flex gap-2">
              <Button type="button" variant="subtle" onClick={onClose}>{t("common.cancel")}</Button>
              <Button type="submit">{t("common.save")}</Button>
            </div>
          </div>
        </form>
      </div>
    </div>, document.body);
}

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

/** Settings: every course with its name of your own and visibility. */
export function CoursePrefsCard({ courses }: { courses: Course[] }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const [editing, setEditing] = useState<Course | null>(null);
  const [open, setOpen] = useState(() => localStorage.getItem("havruta.cprefs.open") !== "0");
  if (!courses.length) return null;
  return (
    <Card className="space-y-3">
      <button type="button" onClick={() => setOpen((o) => { localStorage.setItem("havruta.cprefs.open", o ? "0" : "1"); return !o; })} aria-expanded={open}
        className="flex w-full items-center gap-2 text-start">
        <h2 className="font-semibold"><AppIcon n="clipboard" /> {t("cprefs.settingsTitle")}</h2>
        <span className="text-xs text-slate-500">{t("cprefs.count", { count: courses.length, hidden: courses.filter((c) => isHidden(c.id, prefs)).length })}</span>
        <span aria-hidden className={`ms-auto text-slate-500 transition-transform ${open ? "rotate-180" : ""}`}><AppIcon n="chevron" /></span>
      </button>
      {open && <><p className="text-sm text-slate-600">{t("cprefs.settingsHint")}</p>
      <ul className="divide-y divide-slate-100">
        {courses.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <div className={`break-words text-sm ${isHidden(c.id, prefs) ? "text-slate-400" : "text-slate-800"}`}>{courseName(c, prefs)}{isHidden(c.id, prefs) && <span className="ms-2 text-xs">· {t("cprefs.hiddenTag")}</span>}</div>
              {prefs[c.id]?.alias && <div className="break-words text-xs text-slate-400"><bdi>{c.fullname}</bdi></div>}
            </div>
            <button className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50" onClick={() => setEditing(c)}><AppIcon n="pencil" /> {t("cprefs.edit")}</button>
          </li>
        ))}
      </ul></>}
      {editing && <CourseNameDialog course={editing} onClose={() => setEditing(null)} />}
    </Card>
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
