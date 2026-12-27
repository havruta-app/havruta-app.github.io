/**
 * What approving a suggestion does, and how it is taken back: a new event is added, a moved one moves, a cancelled class
 * is taken off that day only, and more time becomes a personal date on the assignment. Nothing here runs without a click.
 */
import { db, type Assignment, type ClassSlot, type PlannerItem } from "../db/db";
import { getOverrides, setOverride } from "../reminders";
import { saveDraft } from "../planner/personal";
import { isDone } from "../moodle/submission";
import { same, words } from "../algorithms/hebrewText";
import type { Candidate } from "./extract";

const iso = (sec: number) => { const d = new Date(sec * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const at = (date: string, time: string) => Math.floor(new Date(`${date}T${time}:00`).getTime() / 1000);

/** The assignment a message about more time means: by the number or words of its name, or the only one still open. */
export function assignmentFor(text: string, open: Pick<Assignment, "id" | "name" | "duedate">[]): string | null {
  const t = words(text), plain = new Set(words("תרגיל בית הגשה הגשת מועד homework hw assignment the of"));
  const scored = open.map((a) => {
    const w = words(a.name), n = w.filter((x) => /^\d+$/.test(x)), said = t.filter((x) => /^\d{1,2}$/.test(x));
    return { id: a.id, s: (n.length && said.includes(n[0]) ? 2 : n.length && said.length ? -1 : 0) + w.filter((x) => !/^\d/.test(x) && !plain.has(x) && x.length > 2 && t.some((y) => same(x, y))).length };
  }).sort((a, b) => b.s - a.s);
  if (scored[0]?.s > 0 && scored[0].s > (scored[1]?.s ?? 0)) return scored[0].id;
  return open.length === 1 && scored[0].s >= 0 ? open[0].id : null;
}

const HOURS = 3600;
async function put(items: PlannerItem[], classes: ClassSlot[]) { await db.transaction("rw", db.plannerItems, db.classes, async () => { await db.plannerItems.bulkPut(items); await db.classes.bulkPut(classes); }); }

export interface Done { undo: () => Promise<void>; /** Nothing in the calendar matched, so a new entry was made (or, for a cancellation, there was nothing to take off). */ missing?: boolean }
export async function applyEvent(c: Candidate, notes: string): Promise<Done> {
  const now = Date.now(), mine = (await db.plannerItems.toArray()).filter((p) => !p.deleted && p.courseId === c.courseId && (p.kind ?? "homework") === c.kind);
  const classes = c.kind === "meeting" ? (await db.classes.toArray()).filter((x) => !x.deleted && x.courseId === c.courseId) : [];
  const on = (date?: string) => (date ? mine.filter((p) => iso(p.due) === date) : []);
  /** Classes on that weekday, of the kind the message names when it names one. */
  const weekly = (date?: string) => {
    if (!date) return [];
    const day = new Date(`${date}T12:00:00`).getDay(), there = classes.filter((x) => x.day === day && !x.off?.includes(date));
    const said = /תרגול|tutorial|recitation/i.test(c.source.snippet) ? "tutorial" : /מעבדה|\blab\b/i.test(c.source.snippet) ? "lab" : /הרצא|lecture/i.test(c.source.snippet) ? "lecture" : "";
    const kind = there.filter((x) => x.kind === said); return kind.length ? kind : said ? there.filter((x) => x.kind === "other") : there;
  };
  const restore = (items: PlannerItem[], cls: ClassSlot[], extra?: string) => async () => {
    const t = Date.now() + 1;
    await put(items.map((x) => ({ ...x, updatedAt: t })), cls.map((x) => ({ ...x, updatedAt: t })));
    if (extra) await db.plannerItems.update(extra, { deleted: true, updatedAt: t });
  };
  const add = async () => (await saveDraft({ title: c.title.trim() || c.source.subject, kind: c.kind, date: c.date, allDay: c.allDay, start: c.start, end: c.end, courseId: c.courseId, notes, remindMin: 0 })).id;

  if (c.intent === "cancel") {
    const items = on(c.date), cls = weekly(c.date);
    await put(items.map((x) => ({ ...x, deleted: true, updatedAt: now })), cls.map((x) => ({ ...x, off: [...(x.off ?? []), c.date], updatedAt: now })));
    return { undo: restore(items, cls), missing: !items.length && !cls.length };
  }
  if (c.intent === "move") {
    const items = c.oldDate ? on(c.oldDate) : mine.filter((p) => p.due * 1000 > now && iso(p.due) !== c.date).length === 1 && c.kind === "exam" ? mine.filter((p) => p.due * 1000 > now && iso(p.due) !== c.date) : [];
    const cls = weekly(c.oldDate);
    if (items.length === 1) {
      const p = items[0], d = new Date(p.due * 1000), clock = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      const due = at(c.date, c.allDay ? clock : c.start), length = (p.endAt ?? p.due) - p.due;
      await put([{ ...p, due, allDay: c.allDay ? p.allDay : false, endAt: p.endAt || !c.allDay ? due + (length > 0 ? length : HOURS) : undefined, updatedAt: now }], cls.map((x) => ({ ...x, off: [...(x.off ?? []), c.oldDate!], updatedAt: now })));
      return { undo: restore(items, cls) };
    }
    const id = await add();
    await put([], cls.map((x) => ({ ...x, off: [...(x.off ?? []), c.oldDate!], updatedAt: now })));
    return { undo: restore([], cls, id), missing: true };
  }
  if (c.intent === "extend") {
    const a = c.target ? await db.assignments.get(c.target) : undefined;
    if (a) {
      const old = (await getOverrides())[a.id] ?? null, customDue = c.addHours ? a.duedate + c.addHours * HOURS : at(c.date, c.allDay ? "23:59" : c.start);
      await setOverride(a.id, { customDue, originalDue: a.duedate, reason: "extension", note: c.source.subject.slice(0, 120), updatedAt: now });
      return { undo: () => setOverride(a.id, old) };
    }
  }
  const id = await add();
  return { undo: restore([], [], id), missing: c.intent === "extend" };
}

/** Finds the assignment of each "more time" suggestion; drops those Moodle already shows with the new date. */
export async function withTargets(list: Candidate[]): Promise<Candidate[]> {
  if (!list.some((c) => c.intent === "extend")) return list;
  const from = Date.now() / 1000 - 3 * 86400, all = (await db.assignments.where("duedate").above(from).toArray()).filter((a) => !isDone(a.submissionStatus)), over = await getOverrides();
  return list.flatMap((c) => {
    if (c.intent !== "extend") return [c];
    const id = assignmentFor(`${c.source.subject} ${c.source.snippet}`, all.filter((a) => a.courseId === c.courseId)), a = all.find((x) => x.id === id);
    if (!a) return c.addHours ? [] : [c]; // "two more days" for something Havruta does not know has no date
    const want = c.addHours ? a.duedate + c.addHours * HOURS : at(c.date, c.allDay ? "23:59" : c.start);
    // Moodle, or the student, already has this date or a later one.
    if ((over[a.id]?.customDue ?? a.duedate) >= want - 60) return [];
    return [{ ...c, target: a.id, title: a.name, date: iso(want), allDay: false, start: new Date(want * 1000).toTimeString().slice(0, 5), end: new Date(want * 1000).toTimeString().slice(0, 5), addHours: c.addHours }];
  });
}
