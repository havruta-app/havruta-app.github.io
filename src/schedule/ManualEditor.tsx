/** Typing a course by hand. */
import { useRef, useState } from "react";
import { useFocusTrap } from "../components/useFocusTrap";
import { useTranslation } from "react-i18next";
import { Alert, Button, Input } from "../components/ui";
import { hhmm, type Lesson, type PlanCourse } from "./model";
import { AppIcon } from "../components/ui/AppIcons";
import { DAYS } from "./gridParts";

/** Any institution: type the course and its groups (e.g. lecture + one of several tutorials). */
export function ManualEditor({ course, onClose, onSave }: { course: PlanCourse; onClose: () => void; onSave: (c: PlanCourse) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const { t, i18n } = useTranslation();
  const [c, setC] = useState<PlanCourse>(course);
  const [err, setErr] = useState("");
  const types = ["lecture", "tutorial", "lab"].map((k) => t(`schedule.types.${k}`));
  const dayName = (d: number) => new Intl.DateTimeFormat(i18n.language, { weekday: "long" }).format(new Date(2024, 0, 7 + d));
  const toMin = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + (m || 0); };
  const setLesson = (gi: number, li: number, p: Partial<Lesson>) => setC({ ...c, groups: c.groups.map((g, i) => (i !== gi ? g : { ...g, lessons: g.lessons.map((l, j) => (j === li ? { ...l, ...p } : l)) })) });
  const save = () => {
    if (!c.name.trim()) { setErr(t("schedule.needName")); return; }
    if (c.groups.some((g) => g.lessons.some((l) => l.end <= l.start))) { setErr(t("schedule.badTime")); return; }
    onSave({ ...c, name: c.name.trim() });
  };
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={t("schedule.addCourse")} className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[90dvh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">{course.name ? t("schedule.edit") : t("schedule.addCourse")}</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_7rem]">
          <Input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder={t("schedule.namePh")} aria-label={t("schedule.namePh")} />
          <Input type="number" min={0} step={0.5} value={c.points ?? ""} onChange={(e) => setC({ ...c, points: e.target.value ? +e.target.value : undefined })} placeholder={t("schedule.pointsPh")} aria-label={t("schedule.pointsPh")} />
        </div>
        <p className="text-xs text-slate-500">{t("schedule.groupsHelp")}</p>
        {c.groups.map((g, gi) => (
          <div key={gi} className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">{t("schedule.group")}</span>
              <Input value={g.id} onChange={(e) => setC({ ...c, groups: c.groups.map((x, i) => (i === gi ? { ...x, id: e.target.value || String(gi + 1) } : x)) })} className="!w-20" aria-label={t("schedule.group")} />
              {c.groups.length > 1 && <button type="button" className="act ms-auto text-red-700" onClick={() => setC({ ...c, groups: c.groups.filter((_, i) => i !== gi) })}>{t("schedule.removeGroup")}</button>}
            </div>
            {g.lessons.map((l, li) => (
              <div key={li} className="flex flex-wrap items-center gap-2 text-sm">
                <select value={l.type} onChange={(e) => setLesson(gi, li, { type: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5" aria-label={t("schedule.type")}>
                  {[...new Set([...types, l.type])].map((x) => <option key={x}>{x}</option>)}
                </select>
                <select value={l.day} onChange={(e) => setLesson(gi, li, { day: +e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5" aria-label={t("schedule.day")}>
                  {DAYS.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}
                </select>
                <input type="time" step={900} value={hhmm(l.start)} onChange={(e) => setLesson(gi, li, { start: toMin(e.target.value) })} className="rounded-lg border border-slate-300 px-2 py-1" aria-label={t("schedule.from")} />
                <span>–</span>
                <input type="time" step={900} value={hhmm(l.end)} onChange={(e) => setLesson(gi, li, { end: toMin(e.target.value) })} className="rounded-lg border border-slate-300 px-2 py-1" aria-label={t("schedule.to")} />
                <input value={l.where ?? ""} onChange={(e) => setLesson(gi, li, { where: e.target.value || undefined })} placeholder={t("schedule.wherePh")} className="w-28 rounded-lg border border-slate-300 px-2 py-1" aria-label={t("schedule.wherePh")} />
                {g.lessons.length > 1 && <button type="button" aria-label={t("schedule.remove")} className="text-slate-400 hover:text-red-600" onClick={() => setC({ ...c, groups: c.groups.map((x, i) => (i === gi ? { ...x, lessons: x.lessons.filter((_, j) => j !== li) } : x)) })}><AppIcon n="x" /></button>}
              </div>
            ))}
            <button type="button" className="act" onClick={() => setC({ ...c, groups: c.groups.map((x, i) => (i === gi ? { ...x, lessons: [...x.lessons, { type: types[1], day: 1, start: 600, end: 720 }] } : x)) })}><AppIcon n="plus" /> {t("schedule.addLesson")}</button>
          </div>
        ))}
        <button type="button" className="act" onClick={() => setC({ ...c, groups: [...c.groups, { id: String(c.groups.length + 1), lessons: c.groups[c.groups.length - 1].lessons.map((l) => ({ ...l })) }] })}><AppIcon n="plus" /> {t("schedule.addGroup")}</button>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-sm"><span className="text-xs text-slate-500">{t("schedule.moedA")}</span><Input type="date" value={c.examA ?? ""} onChange={(e) => setC({ ...c, examA: e.target.value || undefined })} /></label>
          <label className="space-y-1 text-sm"><span className="text-xs text-slate-500">{t("schedule.moedB")}</span><Input type="date" value={c.examB ?? ""} onChange={(e) => setC({ ...c, examB: e.target.value || undefined })} /></label>
        </div>
        {err && <Alert tone="error">{err}</Alert>}
        <div className="flex gap-2">
          <Button onClick={save}>{t("common.save")}</Button>
          <Button variant="subtle" onClick={onClose}>{t("common.cancel")}</Button>
        </div>
      </div>
    </div>
  );
}
