/** Courses by semester, and moving them: one course from its own list, or several at once. */
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Course } from "../db/db";
import { arrange, semKey } from "../courses/arrange";
import { courseName, isHidden, setSemester, useCoursePrefs } from "../courses/prefs";
import { isSemester } from "../courses/semesterOf";
import { semLabel } from "../util/semester";
import { toast } from "./fx";
import { Button, Select } from "./ui";
import { useFocusTrap } from "./useFocusTrap";
import { AppIcon } from "./ui/AppIcons";

/** From two years before the oldest known course to next year, newest first. */
function semesterOptions(known: (string | undefined)[], now = new Date()): string[] {
  const y = now.getFullYear(), years = known.filter(isSemester).map((s) => Number(s.slice(0, 4)));
  const from = Math.max(2000, Math.min(y - 5, ...years.map((x) => x - 2))), to = Math.max(y, ...years);
  return Array.from({ length: to - from + 1 }, (_, i) => to - i).flatMap((x) => [`${x}S`, `${x}B`, `${x}A`]);
}

/** Choose a semester for one course. The first option goes back to the automatic one. */
export function SemesterSelect({ course, known = [], className = "", label }: { course: Course; known?: (string | undefined)[]; className?: string; label?: string }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const chosen = prefs[course.id]?.semester ?? "";
  const auto = (course.autoSemester ?? (chosen ? "" : course.semester))?.toUpperCase();
  return (
    <Select className={className} aria-label={label} value={chosen} onChange={(e) => void setSemester([course.id], e.target.value || null)}>
      <option value="">{t("semesters.auto", { semester: isSemester(auto) ? semLabel(auto, t) : t("semesters.none") })}</option>
      {semesterOptions([course.semester?.toUpperCase(), ...known]).map((s) => <option key={s} value={s}>{semLabel(s, t)}</option>)}
    </Select>
  );
}

export default function SemesterManager({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const prefs = useCoursePrefs();
  const all = useLiveQuery(() => db.courses.toArray(), []);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  if (!all) return null;
  const courses = all.filter((c) => !isHidden(c.id, prefs)), known = courses.map((c) => c.semester?.toUpperCase());
  const groups = arrange(courses, "semester", (c) => ({ semester: semKey(c), institution: "", degree: "" }));
  const toggle = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const id of ids) if (on) n.add(id); else n.delete(id); return n; });
  const ids = courses.filter((c) => picked.has(c.id)).map((c) => c.id);
  const move = async (to: string) => {
    await setSemester(ids, to === "auto" ? null : to);
    setPicked(new Set());
    toast(t("semesters.moved", { count: ids.length }));
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="sem-title" className="flex max-h-[90dvh] w-full max-w-2xl animate-pop flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-start gap-2 p-4 pb-2 sm:p-5 sm:pb-2">
          <div className="min-w-0 flex-1">
            <h2 id="sem-title" className="text-lg font-bold text-slate-900"><AppIcon n="calendar" /> {t("semesters.title")}</h2>
            <p className="mt-1 text-sm text-slate-600">{t("semesters.hint")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3 sm:px-5">
          {groups.map(({ key, items }) => {
            const every = items.every((c) => picked.has(c.id));
            return (
              <section key={key || "-"} data-sem-group={key || "none"} className="rounded-xl bg-slate-50 p-3">
                <label className="flex min-h-9 items-center gap-2 text-sm font-semibold text-slate-800">
                  <input type="checkbox" className="h-4 w-4 shrink-0" checked={every} onChange={(e) => toggle(items.map((c) => c.id), e.target.checked)} />
                  <span>{key ? semLabel(key, t) : t("semesters.none")} <span className="text-xs font-normal text-slate-500">({items.length})</span></span>
                </label>
                <ul className="divide-y divide-slate-200">
                  {items.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
                      <label className="flex min-h-9 min-w-0 flex-1 basis-32 items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" className="h-4 w-4 shrink-0" checked={picked.has(c.id)} onChange={(e) => toggle([c.id], e.target.checked)} />
                        <span className="min-w-0 [overflow-wrap:anywhere]"><bdi>{courseName(c, prefs)}</bdi></span>
                      </label>
                      <SemesterSelect course={c} known={known} label={t("semesters.of", { name: courseName(c, prefs) })} className="max-w-full !py-1.5 text-sm sm:!w-auto" />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 p-4 sm:px-5" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          {ids.length > 0 ? <>
            <span className="text-sm text-slate-700">{t("semesters.picked", { count: ids.length })}</span>
            <Select className="min-w-0 flex-1 sm:!w-auto" aria-label={t("semesters.moveTo")} value="" onChange={(e) => e.target.value && void move(e.target.value)}>
              <option value="">{t("semesters.moveTo")}</option>
              <option value="auto">{t("semesters.backToAuto")}</option>
              {semesterOptions(known).map((s) => <option key={s} value={s}>{semLabel(s, t)}</option>)}
            </Select>
          </> : <span className="text-xs text-slate-500">{t("semesters.pickHint")}</span>}
          <Button className="ms-auto" onClick={onClose}>{t("semesters.done")}</Button>
        </div>
      </div>
    </div>, document.body);
}
