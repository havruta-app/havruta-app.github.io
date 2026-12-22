/**
 * Drag and drop on the calendar, with the browser's own drag events (no library).
 * Your own items move to the day (and time) they are dropped on, with Undo.
 * A Moodle deadline is never moved silently: dropping it asks whether to set a personal deadline
 * (Moodle's date stays, marked as moved) or to plan a study session on that day.
 */
import { useRef, useState, type DragEvent, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { setOverride, type DueItem } from "../reminders";
import { moveItem } from "./personal";
import { toast } from "../components/fx";
import { useFocusTrap } from "../components/useFocusTrap";
import { Button } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";

const TYPE = "application/x-havruta-due";
export type DragPayload = { personal: string } | { moodle: Pick<DueItem, "id" | "name" | "due" | "courseId" | "originalDue"> };

export function dragProps(x: DueItem) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      const p: DragPayload = x.personal ? { personal: x.personal.id } : { moodle: { id: x.id, name: x.name, due: x.due, courseId: x.courseId, originalDue: x.originalDue } };
      e.dataTransfer.setData(TYPE, JSON.stringify(p));
      e.dataTransfer.effectAllowed = "move";
    },
  };
}

function read(e: DragEvent): DragPayload | null {
  try {
    const p = JSON.parse(e.dataTransfer.getData(TYPE)) as DragPayload;
    if ("personal" in p && typeof p.personal === "string") return p;
    if ("moodle" in p && typeof p.moodle?.id === "string" && typeof p.moodle.due === "number") return p;
  } catch { /* not ours */ }
  return null;
}

/** A drop target: highlights while something of ours is over it. `timeAt` turns the drop point into a time (week grid). */
export function useDropTarget(day: Date, onMoodle: (m: Extract<DragPayload, { moodle: unknown }>["moodle"], day: Date, time?: string) => void, timeAt?: (e: DragEvent) => string | undefined) {
  const { t, i18n } = useTranslation();
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const ours = (e: DragEvent) => Array.from(e.dataTransfer.types).includes(TYPE);
  return {
    over,
    props: {
      onDragEnter: (e: DragEvent) => { if (!ours(e)) return; depth.current++; setOver(true); },
      onDragLeave: () => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); },
      onDragOver: (e: DragEvent) => { if (ours(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } },
      onDrop: async (e: DragEvent) => {
        depth.current = 0; setOver(false);
        const p = read(e);
        if (!p) return;
        e.preventDefault();
        const time = timeAt?.(e);
        if ("personal" in p) {
          const undo = await moveItem(p.personal, day, time);
          if (undo) toast(t("dnd.moved", { date: day.toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "short" }) }), 6000, { label: t("dnd.undo"), run: () => void undo() });
        } else onMoodle(p.moodle, day, time);
      },
    },
  };
}

/** Asked after a Moodle deadline is dropped on another day. */
export function MoodleDropDialog({ item, day, onClose }: { item: Extract<DragPayload, { moodle: unknown }>["moodle"]; day: Date; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const label = day.toLocaleDateString(i18n.language, { weekday: "long", day: "numeric", month: "long" });
  const sameTime = () => { const d = new Date(day); const o = new Date(item.due * 1000); d.setHours(o.getHours(), o.getMinutes(), 0, 0); return Math.floor(d.getTime() / 1000); };
  const extend = async () => {
    await setOverride(item.id, { customDue: sameTime(), originalDue: item.originalDue ?? item.due, reason: "personal", updatedAt: Date.now() });
    toast(t("dnd.extended", { date: label }), 6000, { label: t("dnd.undo"), run: () => void setOverride(item.id, null) });
    onClose();
  };
  const study = async () => {
    const s = new Date(day); s.setHours(18, 0, 0, 0);
    const id = crypto.randomUUID();
    await db.studyBlocks.put({ id, start: s.getTime(), end: s.getTime() + 90 * 60_000, title: t("dnd.studyTitle", { name: item.name }), taskId: item.id, courseId: item.courseId || undefined, updatedAt: Date.now() });
    toast(t("dnd.planned", { date: label }), 6000, { label: t("dnd.undo"), run: () => void db.studyBlocks.update(id, { deleted: true, updatedAt: Date.now() }) });
    onClose();
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="dnd-title" tabIndex={-1} className="max-h-[90dvh] w-full max-w-sm overflow-y-auto animate-pop space-y-3 rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <h2 id="dnd-title" className="font-bold text-slate-900">{t("dnd.title")}</h2>
        <p className="text-sm text-slate-600">{t("dnd.body", { name: item.name, date: label })}</p>
        <button type="button" onClick={() => void extend()} className="block w-full rounded-xl border border-slate-200 p-3 text-start hover:border-brand-300 hover:bg-brand-50">
          <div className="font-semibold text-slate-800"><AppIcon n="hourglass" /> {t("dnd.extend")}</div><div className="text-xs text-slate-500">{t("dnd.extendHint")}</div>
        </button>
        <button type="button" onClick={() => void study()} className="block w-full rounded-xl border border-slate-200 p-3 text-start hover:border-violet-300 hover:bg-violet-50">
          <div className="font-semibold text-slate-800"><AppIcon n="book" /> {t("dnd.study")}</div><div className="text-xs text-slate-500">{t("dnd.studyHint")}</div>
        </button>
        <div className="text-end"><Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button></div>
      </div>
    </div>,
    document.body,
  );
}

/** A day (or a time column) that accepts dragged items. */
export function DropZone({ day, onMoodle, timeAt, className = "", overClass = "ring-2 ring-inset ring-brand-400 bg-brand-50/60", children, ...rest }: {
  day: Date; onMoodle: (m: Extract<DragPayload, { moodle: unknown }>["moodle"], day: Date) => void; timeAt?: (e: DragEvent) => string | undefined; className?: string; overClass?: string; children?: ReactNode;
} & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  const { over, props } = useDropTarget(day, onMoodle, timeAt);
  return <div {...rest} {...props} className={`${className} transition-colors ${over ? overClass : ""}`}>{children}</div>;
}
