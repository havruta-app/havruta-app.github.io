/**
 * Add or edit something of your own on the calendar: homework, a task, a meeting or an exam.
 * Opened by "+ Add", by clicking a day or a time slot, and from the dashboard.
 */
import { CourseSelect } from "./CourseSelect";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { KIND_ICON, PERSONAL_KINDS, removeItem, restoreItem, saveDraft, type PersonalDraft } from "../planner/personal";
import { useFocusTrap } from "./useFocusTrap";
import { toast } from "./fx";
import { Button } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const REMIND = [0, 15, 60, 24 * 60];

export function PersonalItemDialog({ draft, onClose, onWeeklyClass }: { draft: PersonalDraft; onClose: () => void; onWeeklyClass?: () => void }) {
  const { t } = useTranslation();
  const [d, setD] = useState(draft);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  useEffect(() => { box.current?.querySelector<HTMLInputElement>("input[name=title]")?.focus(); }, []);
  const set = (p: Partial<PersonalDraft>) => setD((x) => ({ ...x, ...p }));
  const save = async () => {
    if (!d.title.trim()) return;
    await saveDraft(d);
    toast(d.id ? t("pitem.saved") : t("pitem.added"));
    onClose();
  };
  const field = "mt-1 w-full min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900";
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="pitem-title" tabIndex={-1}
        className="max-h-[92dvh] w-full max-w-md animate-pop overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-center gap-2">
          <h2 id="pitem-title" className="flex-1 text-lg font-bold text-slate-900">{d.id ? t("pitem.edit") : t("pitem.new")}</h2>
          <button type="button" onClick={onClose} className="min-h-9 rounded-lg px-2 text-slate-500 hover:bg-slate-100" aria-label={t("common.close")}><AppIcon n="x" /></button>
        </div>
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div role="radiogroup" aria-label={t("pitem.kind")} className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
            {PERSONAL_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={d.kind === k} onClick={() => set({ kind: k, allDay: k === "meeting" ? false : d.allDay, until: k === "homework" || undefined })}
                className={`flex min-h-12 flex-col items-center justify-center rounded-lg text-[11px] transition ${d.kind === k ? "bg-white font-semibold text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
                <span aria-hidden className="text-base"><AppIcon n={KIND_ICON[k]} /></span>{t(`pitem.k.${k}`)}
              </button>
            ))}
          </div>
          <label className="block text-sm font-medium text-slate-700">{t("pitem.title")}
            <input name="title" required maxLength={200} value={d.title} onChange={(e) => set({ title: e.target.value })} className={field} placeholder={t(`pitem.ph.${d.kind}`)} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm font-medium text-slate-700">{t("pitem.date")}
              <input type="date" required value={d.date} onChange={(e) => set({ date: e.target.value })} className={field} />
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm text-slate-700">
              <input type="checkbox" checked={d.allDay} onChange={(e) => set({ allDay: e.target.checked })} className="h-4 w-4" /> {t("pitem.allDay")}
            </label>
          </div>
          {d.allDay && (d.endDate || d.kind === "exam") && (
            <label className="block text-sm font-medium text-slate-700">{t("pitem.lastDay")}<input type="date" min={d.date} value={d.endDate ?? ""} onChange={(e) => set({ endDate: e.target.value || undefined })} className={field} /></label>
          )}
          {!d.allDay && d.until && <label className="block text-sm font-medium text-slate-700">{t("pitem.until")}<input type="time" value={d.start} onChange={(e) => set({ start: e.target.value })} className={field} /></label>}
          {!d.allDay && !d.until && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm font-medium text-slate-700">{t("pitem.start")}<input type="time" value={d.start} onChange={(e) => set({ start: e.target.value })} className={field} /></label>
              <label className="block text-sm font-medium text-slate-700">{t("pitem.end")}<input type="time" value={d.end} onChange={(e) => set({ end: e.target.value })} className={field} /></label>
            </div>
          )}
          <label className="block text-sm font-medium text-slate-700">{t("pitem.course")}
            <CourseSelect value={d.courseId} onPick={(courseId) => set({ courseId })} none={t("pitem.general")} className="mt-1" />
          </label>
          <label className="block text-sm font-medium text-slate-700">{t("pitem.notes")}
            <textarea rows={2} maxLength={2000} value={d.notes} onChange={(e) => set({ notes: e.target.value })} className={`${field} py-2`} />
          </label>
          <label className="block text-sm font-medium text-slate-700">{t("pitem.remind")}
            <select value={d.remindMin} onChange={(e) => set({ remindMin: Number(e.target.value) })} className={field}>
              {REMIND.map((m) => <option key={m} value={m}>{t(`pitem.r.${m}`)}</option>)}
            </select>
          </label>
          {d.id && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={!!d.done} onChange={(e) => set({ done: e.target.checked })} className="h-4 w-4 accent-emerald-600" /> <AppIcon n="check" /> {t("pitem.done")}
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {d.id && <button type="button" className="rounded-lg px-2 py-1.5 text-sm text-red-700 hover:bg-red-50"
              onClick={async () => { await removeItem(d.id!); toast(t("pitem.deleted"), 6000, { label: t("dnd.undo"), run: () => void restoreItem(d.id!) }); onClose(); }}><AppIcon n="trash" /> {t("common.delete")}</button>}
            {!d.id && onWeeklyClass && <button type="button" className="act" onClick={onWeeklyClass}><AppIcon n="cap" /> {t("pitem.weekly")}</button>}
            <div className="ms-auto flex gap-2">
              <Button type="button" variant="subtle" onClick={onClose}>{t("common.cancel")}</Button>
              <Button type="submit" disabled={!d.title.trim()}>{t("common.save")}</Button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

export default PersonalItemDialog;
