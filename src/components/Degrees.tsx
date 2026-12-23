/** Degree switcher, course tag and the button that opens the degree manager. All of them stay out of sight with a single degree. */
import { Suspense, lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { ALL, degreeOf, type DegreeTrack, type HasDegree } from "../grades/degrees";
import { AppIcon } from "./ui/AppIcons";

const DegreeManager = lazy(() => import("./DegreeManager"));
const SemesterManager = lazy(() => import("./SemesterManager"));

export function DegreeSwitch({ tracks, view, onView, className = "" }: { tracks: DegreeTrack[]; view: string; onView: (v: string) => void; className?: string }) {
  const { t } = useTranslation();
  if (tracks.length < 2) return null;
  return (
    <div role="group" aria-label={t("degrees.switch")} data-degree-switch className={`no-print flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 text-sm [scrollbar-width:none] ${className}`}>
      {[...tracks.map((d) => ({ id: d.id, name: d.name })), { id: ALL, name: t("degrees.all") }].map((d) => (
        <button key={d.id} type="button" aria-pressed={view === d.id} onClick={(e) => { onView(d.id); e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" }); }}
          className={`min-h-9 max-w-[12rem] shrink-0 truncate rounded-lg px-3 font-medium transition ${view === d.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>{d.name}</button>
      ))}
    </div>
  );
}

const TAG = "inline-flex max-w-full items-center gap-1 rounded-full bg-violet-50 px-2 text-xs font-medium text-violet-800";
export function DegreeTag({ of, tracks, className = "" }: { of: HasDegree; tracks: DegreeTrack[]; className?: string }) {
  if (tracks.length < 2) return null;
  const id = degreeOf(of, tracks);
  return <span data-degree-tag className={`${TAG} ${className}`}><AppIcon n="cap" /> <span className="truncate">{tracks.find((d) => d.id === id)?.name}</span></span>;
}

/** "+ Add a degree", or "Manage degrees" once there are two. */
export function DegreesButton({ multi, className = "" }: { multi: boolean; className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-degrees-open onClick={() => setOpen(true)} className={`no-print inline-flex min-h-8 items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50 ${className}`}>
        <AppIcon n={multi ? "cap" : "plus"} /> {t(multi ? "degrees.manage" : "degrees.add")}</button>
      {open && <Suspense fallback={null}><DegreeManager onClose={() => setOpen(false)} /></Suspense>}
    </>
  );
}

/** Opens the list where courses are moved between semesters. */
export function SemestersButton({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-semesters-open onClick={() => setOpen(true)} className={`no-print inline-flex min-h-9 items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50 ${className}`}>
        <AppIcon n="calendar" /> {t("semesters.open")}</button>
      {open && <Suspense fallback={null}><SemesterManager onClose={() => setOpen(false)} /></Suspense>}
    </>
  );
}
