/**
 * Things you add yourself to the calendar: homework from outside Moodle, tasks, meetings, exams.
 * Stored as planner items (so they are in backups, in the .ics export and in deadline lists).
 * Pure helpers are exported for tests.
 */
import { db, type PlannerItem } from "../db/db";

export type PersonalKind = NonNullable<PlannerItem["kind"]>;
export const PERSONAL_KINDS: PersonalKind[] = ["homework", "task", "meeting", "exam"];
export const KIND_ICON: Record<PersonalKind, string> = { homework: "file", task: "check", meeting: "users", exam: "pencil" };

export interface PersonalDraft {
  id?: string;
  title: string;
  kind: PersonalKind;
  date: string; // yyyy-mm-dd, local
  allDay: boolean;
  start: string; // HH:MM
  end: string;
  courseId: string;
  notes: string;
  remindMin: number; // 0 = the general reminder times
  done?: boolean;
  /** A deadline: `start` is when it closes and there is no end. */
  until?: boolean;
  /** The last day of something that takes several days (all-day only). */
  endDate?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeKey = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const at = (date: string, time: string) => {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h || 0, min || 0).getTime() / 1000;
};

/** A blank item for a day (and a time, when a slot was clicked). Homework and tasks default to the end of the day. */
export function newDraft(day: Date, time?: string, kind: PersonalKind = time ? "meeting" : "task"): PersonalDraft {
  const start = time ?? "10:00";
  const [h, m] = start.split(":").map(Number);
  const endMin = Math.min(h * 60 + m + 60, 23 * 60 + 59);
  return { title: "", kind, date: dateKey(day), allDay: !time && (kind === "task" || kind === "homework"), until: kind === "homework" || undefined, start, end: `${pad(Math.floor(endMin / 60))}:${pad(endMin % 60)}`, courseId: "", notes: "", remindMin: 0 };
}

export function draftFromItem(p: PlannerItem): PersonalDraft {
  const s = new Date(p.due * 1000);
  const e = p.endAt ? new Date(p.endAt * 1000) : new Date(p.due * 1000 + 3600_000);
  return { id: p.id, title: p.title, kind: p.kind ?? "homework", date: dateKey(s), allDay: !!p.allDay, start: timeKey(s), end: timeKey(e), courseId: p.courseId ?? "", notes: p.notes ?? "", remindMin: p.remindMin ?? 0, done: p.status === "done",
    until: ((p.kind ?? "homework") === "homework" && !p.allDay && !p.endAt) || undefined, endDate: p.allDay && p.endAt ? dateKey(new Date(p.endAt * 1000)) : undefined };
}

/** Draft → stored item. All-day items are due at 23:59 (like a deadline); timed ones start at `start`. */
export function itemFromDraft(d: PersonalDraft, prev?: PlannerItem, now = Date.now()): PlannerItem {
  const due = d.allDay ? at(d.date, "23:59") : at(d.date, d.start);
  let endAt = d.allDay ? (d.endDate && d.endDate > d.date ? at(d.endDate, "23:59") : undefined) : d.until ? undefined : at(d.date, d.end);
  if (endAt !== undefined && endAt <= due) endAt = due + 3600;
  return {
    ...prev, deleted: undefined, // keeps what the dialog does not show: tags, and where the task came from
    id: d.id ?? prev?.id ?? crypto.randomUUID(),
    title: d.title.trim().slice(0, 200),
    courseId: d.courseId || undefined,
    due, endAt,
    checklist: prev?.checklist ?? [],
    status: d.done ? "done" : prev?.status === "done" ? "todo" : prev?.status ?? "todo",
    kind: d.kind, allDay: d.allDay || undefined,
    notes: d.notes.trim().slice(0, 2000) || undefined,
    remindMin: d.remindMin || undefined,
    updatedAt: now,
  };
}

/** Same time of day, another date (drag and drop). Duration is kept. */
export function movedTo(p: PlannerItem, day: Date, time?: string): Pick<PlannerItem, "due" | "endAt"> {
  const s = new Date(p.due * 1000);
  const hm = time ?? timeKey(s);
  const due = at(dateKey(day), hm);
  return { due, endAt: p.endAt ? due + (p.endAt - p.due) : undefined };
}

export async function saveDraft(d: PersonalDraft) {
  const prev = d.id ? await db.plannerItems.get(d.id) : undefined;
  const item = itemFromDraft(d, prev);
  await db.plannerItems.put(item);
  return item;
}
export const setDone = (id: string, done: boolean) => db.plannerItems.update(id, { status: done ? "done" : "todo", updatedAt: Date.now() });
/** Marks as done and returns how to go back to the exact earlier state ("in progress" stays "in progress"). */
export async function complete(id: string): Promise<() => void> {
  const was = (await db.plannerItems.get(id))?.status ?? "todo";
  await setDone(id, true);
  return () => void db.plannerItems.update(id, { status: was === "done" ? "todo" : was, updatedAt: Date.now() });
}
export const removeItem = (id: string) => db.plannerItems.update(id, { deleted: true, updatedAt: Date.now() });
export const restoreItem = (id: string) => db.plannerItems.update(id, { deleted: false, updatedAt: Date.now() });

/** Moves an item and returns a function that puts it back (for the "Undo" in the toast). */
export async function moveItem(id: string, day: Date, time?: string): Promise<(() => Promise<void>) | null> {
  const p = await db.plannerItems.get(id);
  if (!p) return null;
  const before = { due: p.due, endAt: p.endAt };
  await db.plannerItems.update(id, { ...movedTo(p, day, time), updatedAt: Date.now() });
  return async () => { await db.plannerItems.update(id, { ...before, updatedAt: Date.now() }); };
}

/**
 * Resizing an event in the week view: move its start (top edge) or end (bottom edge) by a number
 * of minutes, snapped to `step`, kept inside the visible day and at least `minDur` long.
 * Times are minutes from midnight.
 */
export function resizeTimes(start: number, end: number, edge: "start" | "end", delta: number, step = 15, dayFrom = 0, dayTo = 24 * 60, minDur = 15) {
  const snap = (m: number) => Math.round(m / step) * step;
  if (edge === "start") {
    const s = Math.min(Math.max(dayFrom, snap(start + delta)), end - minDur);
    return { start: s, end };
  }
  const e = Math.max(Math.min(dayTo, snap(end + delta)), start + minDur);
  return { start, end: e };
}
