/**
 * What a suggestion means for this student's own calendar, and what approving it does. `withTargets` finds the class, the
 * assignment or the item a message is about, so an existing one is changed instead of a second one added, and drops what the
 * calendar already shows. `applyEvent` makes the change and knows how to take it back. Nothing here runs without a click.
 */
import { classOn, db, type Assignment, type ClassSlot, type PlannerItem } from "../db/db";
import { getOverrides, setOverride } from "../reminders";
import { saveDraft } from "../planner/personal";
import { isDone } from "../moodle/submission";
import { same, words } from "../algorithms/hebrewText";
import type { Candidate } from "./extract";

const iso = (sec: number) => { const d = new Date(sec * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const at = (date: string, time: string) => Math.floor(new Date(`${date}T${time}:00`).getTime() / 1000);

/** The assignment a message about more time means: by the number or words of its name, or the only one still open. */
export function assignmentFor(text: string, open: Pick<Assignment, "id" | "name" | "duedate">[]): string | null {
  const t = words(text.replace(/\d{1,2}[./:]\d{1,2}(?:[./]\d+)?/g, " ")), plain = new Set(words("תרגיל בית הגשה הגשת מועד homework hw assignment the of"));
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
/** The classes on that date the message means: its course, the kind it names, and the teacher or hour when that tells two apart. */
export function classesFor(c: Pick<Candidate, "courseId" | "source" | "kind">, classes: ClassSlot[], date?: string) {
  if (c.kind !== "meeting" || !date) return [];
  const kinds = (s: string) => (/תרגול|tutorial|recitation|מתרגל/i.test(s) ? "tutorial" : /מעבדה|\blab\b/i.test(s) ? "lab" : /הרצא|lecture/i.test(s) ? "lecture" : /קבלה|office hour|מפגש|פגישה|meeting|webinar|וובינר|סדנ/i.test(s) ? "no" : "");
  const text = c.source.snippet, said = kinds(text) || kinds(c.source.subject);
  if (said === "no") return [];
  const day = new Date(`${date}T12:00:00`), there = classes.filter((x) => x.courseId === c.courseId).flatMap((x) => classOn(x, day) ?? []).filter((x) => !x.cancelled);
  const kind = there.filter((x) => x.kind === said), list = kind.length ? kind : said ? there.filter((x) => x.kind === "other") : there;
  const sharp = list.filter((x) => text.includes(x.start) || (x.who && x.who.split(/\s+/).some((w) => w.length > 2 && words(text).some((y) => same(words(w)[0] ?? "", y)))));
  return sharp.length ? sharp : list;
}
export async function applyEvent(c: Candidate, notes: string): Promise<Done> {
  const now = Date.now(), mine = (await db.plannerItems.toArray()).filter((p) => !p.deleted && p.courseId === c.courseId && (p.kind ?? "homework") === c.kind);
  const classes = c.kind === "meeting" ? (await db.classes.toArray()).filter((x) => !x.deleted && x.courseId === c.courseId) : [];
  const on = (date?: string) => (date ? mine.filter((p) => iso(p.due) === date) : []);
  /** The rows to write, as they are stored (not as they look on that day). */
  const weekly = (date?: string) => { const ids = classesFor(c, classes, date).map((x) => x.id); return classes.filter((x) => ids.includes(x.id)); };
  const restore = (items: PlannerItem[], cls: ClassSlot[], extra?: string) => async () => {
    const t = Date.now() + 1;
    await put(items.map((x) => ({ ...x, updatedAt: t })), cls.map((x) => ({ ...x, updatedAt: t })));
    if (extra) await db.plannerItems.update(extra, { deleted: true, updatedAt: t });
  };
  const add = async () => (await saveDraft({ title: c.title.trim() || c.source.subject, kind: c.kind, date: c.date, allDay: c.allDay, start: c.start, end: c.end, until: c.kind === "homework" || c.until || undefined, endDate: c.allDay ? c.endDate : undefined, courseId: c.courseId, notes, remindMin: 0 })).id;

  if (c.intent === "cancel") {
    const items = on(c.date), cls = weekly(c.date);
    await put(items.map((x) => ({ ...x, deleted: true, updatedAt: now })), cls.map((x) => ({ ...x, off: [...(x.off ?? []), c.date], updatedAt: now })));
    if (items.length || cls.length) return { undo: restore(items, cls) };
    return { undo: restore([], [], (await saveDraft({ title: c.title.trim() || c.source.subject, kind: c.kind, date: c.date, allDay: true, start: "09:00", end: "10:00", courseId: c.courseId, notes, remindMin: 0 })).id), missing: true };
  }
  if (c.intent === "update" && c.change) {
    const cls = weekly(c.date), { what, location } = c.change, note = c.source.snippet.slice(0, 220);
    if (cls.length) {
      await put([], cls.map((x) => {
        const mins = (h: string) => +h.slice(0, 2) * 60 + +h.slice(3), end = Math.min(mins(c.start) + mins(x.end) - mins(x.start), 1439);
        const hours = what === "time" ? { start: c.start, end: `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}` } : {};
        return { ...x, changes: { ...x.changes, [c.date]: { ...x.changes?.[c.date], what, note, ...(location ? { location } : {}), ...hours } }, updatedAt: now };
      }));
      return { undo: restore([], cls) };
    }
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
  if (c.target?.startsWith("plan:")) {
    const p = await db.plannerItems.get(c.target.slice(5));
    if (p) { await put([{ ...p, due: at(c.date, c.start), endAt: undefined, allDay: undefined, updatedAt: now }], []); return { undo: restore([p], []) }; }
  } else if (c.intent === "extend") {
    const a = c.target ? await db.assignments.get(c.target) : undefined;
    if (a) {
      const old = (await getOverrides())[a.id] ?? null, customDue = at(c.date, c.allDay ? "23:59" : c.start);
      await setOverride(a.id, { customDue, originalDue: a.duedate, reason: "extension", note: c.source.subject.slice(0, 120), updatedAt: now });
      return { undo: () => setOverride(a.id, old) };
    }
  }
  const id = await add();
  return { undo: restore([], [], id), missing: c.intent === "extend" };
}

const TEN_DAYS = 10 * 86400;
/** The date a "next week" is counted from, `days` later. */
const later = (date: string, days: number) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + days); return iso(d.getTime() / 1000); };

/** Every suggestion against the timetable, Moodle's assignments and the student's own items: changed into an update of what is there, or dropped when nothing is left to do. */
export async function withTargets(list: Candidate[], now = new Date()): Promise<Candidate[]> {
  if (!list.length) return list;
  const sec = now.getTime() / 1000, today = iso(sec), [assignments, over, items, classes, events] = await Promise.all([db.assignments.where("duedate").above(sec - 3 * 86400).toArray(), getOverrides(), db.plannerItems.toArray(), db.classes.toArray(), db.deadlines.where("due").above(sec - 86400).toArray()]);
  const live = items.filter((p) => !p.deleted);
  const when = (x: number) => `${iso(x)} ${new Date(x * 1000).toTimeString().slice(0, 5)}`;
  return list.flatMap((c): Candidate[] => {
    const text = `${c.source.subject} ${c.source.snippet}`;
    if (c.kind === "homework" && c.intent !== "cancel") {
      const work = assignments.filter((a) => a.courseId === c.courseId), own = live.filter((p) => p.courseId === c.courseId && (p.kind ?? "homework") === "homework" && p.due > sec - 3 * 86400);
      const pool = [...work.map((a) => ({ id: a.id, name: a.name, duedate: over[a.id]?.customDue ?? a.duedate, from: a.duedate })), ...own.map((p) => ({ id: `plan:${p.id}`, name: p.title, duedate: p.due, from: p.due }))];
      const open = pool.filter((a) => !work.some((w) => w.id === a.id && isDone(w.submissionStatus)));
      const more = c.intent === "extend" || c.intent === "move", id = assignmentFor(text, more ? open : pool), hit = pool.find((x) => x.id === id);
      const named = !!hit && (more || assignmentFor(text, [...pool, { id: "", name: "", duedate: 0, from: 0 }]) === hit.id); // by its number or name, not because it is the only one
      if (!hit) {
        if (c.addHours) return c.shift ? [{ ...c, date: "", allDay: true }] : []; // "two more days" for something Havruta does not know has no date
        // Nothing by that name. Something else handed in that very day is most likely it.
        return c.intent === "new" && !/\d/.test(c.source.snippet.replace(/\d+[./:]\d+\S*/g, "")) && [...pool.map((x) => x.duedate), ...events.filter((e) => e.courseId === c.courseId && e.modulename === "assign").map((e) => e.due)].some((d) => iso(d) === c.date) ? [] : [c];
      }
      const clock = new Date(hit.duedate * 1000).toTimeString().slice(0, 5);
      const want = c.addHours ? (c.shift ? at(later(iso(hit.from), c.shift), clock) : hit.from + c.addHours * HOURS) : at(c.date, c.allDay ? (more ? "23:59" : clock) : c.start);
      if (more ? hit.duedate >= want - 60 : Math.abs(hit.duedate - want) < 60) return []; // already there
      if (!more) {
        const handed = !open.includes(hit), mineAlready = !!over[hit.id];
        if (handed || mineAlready || (c.allDay && iso(hit.duedate) === c.date)) return [];
        if (!named && Math.abs(hit.duedate - want) > TEN_DAYS) return [c];
        // Moodle shows a later date than an old message does: Moodle is the newer of the two.
        if (hit.duedate > want && sec - (c.sent ?? 0) > 7 * 86400) return [];
      }
      return [{ ...c, intent: "extend", target: hit.id, title: hit.name, was: when(hit.duedate), date: iso(want), allDay: false, until: true, start: when(want).slice(11), end: when(want).slice(11) }];
    }
    const slots = (date: string) => classesFor(c, classes, date).map((x) => ({ id: x.id, kind: x.kind, start: x.start, end: x.end }));
    // "In tomorrow's lecture we will solve…": the lecture is in the timetable already.
    if ((c.intent ?? "new") === "new" && c.kind === "meeting" && /הרצא|תרגול|מעבדה|שיעור|lecture|tutorial|recitation|\blab\b|\bclass\b/i.test(c.source.snippet) && !/השלמה|חזרה|נוספ?ת?|מיוחד|make-?up|review|extra|additional/i.test(c.source.snippet) && slots(c.date).some((x) => c.allDay || x.start === c.start)) return [];
    if (c.intent === "cancel") {
      const there = slots(c.date);
      const gone = !there.length && c.kind === "meeting" && classes.some((x) => x.courseId === c.courseId && !x.deleted && x.off?.includes(c.date));
      return gone ? [] : [{ ...c, slots: there.length ? there : undefined }];
    }
    if (c.intent === "update") {
      // Without a date: the next class of that kind after the message.
      let date = c.date;
      if (!date) { const from = iso(Math.max(c.sent ?? sec, sec)); for (let n = 0; n < 8 && !date; n++) if (slots(later(from, n)).length) date = later(from, n); if (!date) return []; }
      const there = slots(date), ids = there.map((x) => x.id);
      if (there.length) return classes.some((x) => ids.includes(x.id) && x.changes?.[date]?.what === c.change!.what) ? [] : [{ ...c, date, slots: there }];
      if (classes.some((x) => x.courseId === c.courseId && x.off?.includes(date))) return [];
      return c.change!.what === "sub" ? [] : [{ ...c, date, intent: "new" }]; // no timetable: at least the room or the hour, on its day
    }
    if (c.intent === "move" && c.shift) {
      const mine = live.filter((p) => p.courseId === c.courseId && p.kind === c.kind && p.due > sec), one = mine.length === 1 ? mine[0] : undefined;
      let old = one ? iso(one.due) : "";
      if (!old && c.kind === "meeting") for (let n = 0; n < 8 && !old; n++) if (slots(later(today, n)).length) old = later(today, n);
      if (!old) return [{ ...c, date: "", allDay: true }];
      const slot = one ? undefined : slots(old)[0], date = later(old, c.shift);
      return [{ ...c, oldDate: old, date, ...(slot ? { allDay: false, start: slot.start, end: slot.end } : {}) }];
    }
    return [c];
  });
}
