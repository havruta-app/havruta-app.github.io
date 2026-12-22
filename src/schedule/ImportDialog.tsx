import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { Button } from "../components/ui";
import { toast } from "../components/fx";
import { db } from "../db/db";
import { codeForms, courseCodeOf } from "../mail/match";
import { track } from "../usageLazy";
import type { PlanCourse } from "./model";
import { planRemove, planSync, summarize, timetableItems } from "./toCalendar";
import type { Bounds, Term } from "./semesterDates";
import { SemesterBounds } from "./SemesterBounds";
import { AppIcon } from "../components/ui/AppIcons";

/** "Import to Havruta calendar": weekly classes and exams, between two dates; importing again updates in place. */
export function ImportToCalendarDialog({ courses, picks, term, bounds, onDates, onClose }: {
  courses: PlanCourse[]; picks: Record<string, string>; term: Term; bounds: Bounds; onDates: (v: { start: string; end: string } | undefined) => void; onClose: () => void;
}) {
  const { t } = useTranslation();
  const [classes, setClasses] = useState(true);
  const [exams, setExams] = useState(true);
  const { startIso, endIso, by } = bounds;
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const already = useLiveQuery(async () => (await db.classes.filter((c) => c.source === "timetable" && !c.deleted).count()) + (await db.plannerItems.filter((p) => p.source === "timetable" && !p.deleted).count()), [], 0);
  const myCourses = useLiveQuery(() => db.courses.toArray(), [], []);
  const courseIdOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of myCourses) for (const f of codeForms(courseCodeOf(c as { courseCode?: string; shortname?: string }))) m.set(f, c.id);
    return (code: string) => codeForms(code).map((f) => m.get(f)).find(Boolean);
  }, [myCourses]);
  const items = useMemo(() => timetableItems(courses, picks, { startIso, endIso, by, classes, exams, examLabel: (w) => t(`schedule.moed${w}`), courseIdOf }),
    [courses, picks, startIso, endIso, by, classes, exams, t, courseIdOf]);
  const sum = summarize(items, { startIso, endIso });

  const mineNow = async () => ({ classes: await db.classes.filter((c) => c.source === "timetable").toArray(), exams: await db.plannerItems.filter((p) => p.source === "timetable").toArray() });
  async function run() {
    setBusy(true);
    try {
      const w = planSync(await mineNow(), items);
      await db.transaction("rw", db.classes, db.plannerItems, async () => { await db.classes.bulkPut(w.classes); await db.plannerItems.bulkPut(w.exams); });
      track("timetable-to-calendar");
      toast(t(already ? "schedule.imp.updated" : "schedule.imp.done", { classes: sum.classes, exams: sum.exams }));
      onClose();
    } finally { setBusy(false); }
  }
  async function remove() {
    if (!confirm(t("schedule.imp.removeConfirm"))) return;
    const w = planRemove(await mineNow());
    await db.transaction("rw", db.classes, db.plannerItems, async () => { await db.classes.bulkPut(w.classes); await db.plannerItems.bulkPut(w.exams); });
    toast(t("schedule.imp.removed"));
    onClose();
  }

  // Portal: the page wrapper animates (transform), which would trap the overlay under the bottom nav.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="imp-title" onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-md animate-pop space-y-4 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}>
        <h2 id="imp-title" className="text-lg font-bold text-slate-900"><AppIcon n="calendar" /> {t(already ? "schedule.imp.titleUpdate" : "schedule.imp.title")}</h2>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold text-slate-700">{t("schedule.imp.what")}</legend>
          <label className="flex min-h-[40px] items-center gap-3 rounded-xl bg-slate-50 px-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={classes} onChange={(e) => setClasses(e.target.checked)} />{t("schedule.imp.classes")}</label>
          <label className="flex min-h-[40px] items-center gap-3 rounded-xl bg-slate-50 px-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={exams} onChange={(e) => setExams(e.target.checked)} />{t("schedule.imp.exams")}</label>
        </fieldset>
        {classes && (
          <SemesterBounds term={term} bounds={bounds} onChange={onDates} />
        )}
        <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-800" aria-live="polite">
          {t("schedule.imp.preview", { classes: sum.classes, exams: sum.exams, weeks: classes ? sum.weeks : 0 })}
        </p>
        <p className="text-xs text-slate-500">{t("schedule.imp.note")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void run()} disabled={busy || !(items.classes.length + items.exams.length)}>{t(already ? "schedule.imp.update" : "schedule.imp.go")}</Button>
          <Button variant="subtle" onClick={onClose}>{t("common.cancel")}</Button>
          {already > 0 && <button type="button" onClick={() => void remove()} className="ms-auto text-sm font-medium text-rose-700 hover:underline">{t("schedule.imp.remove")}</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
