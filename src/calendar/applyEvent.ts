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
import { alike, sameWork, signaturesIn } from "../algorithms/entitySignature";
import { knownKey, type Candidate } from "./extract";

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
/** The kind of class a text names; "no": something that is not in a timetable. */
export const classKind = (s: string) => (/תרגול|tutorial|recitation|מתרגל/i.test(s) ? "tutorial" : /מעבדה|\blab\b/i.test(s) ? "lab" : /הרצא|lecture/i.test(s) ? "lecture" : /קבלה|office hour|מפגש|פגישה|meeting|webinar|וובינר|סדנ/i.test(s) ? "no" : "");
/** The classes on that date the message means: its course, the kind it names, and the teacher or hour when that tells two apart. */
export function classesFor(c: Pick<Candidate, "courseId" | "source" | "kind">, classes: ClassSlot[], date?: string) {
  if (c.kind !== "meeting" || !date) return [];
  const text = c.source.snippet, said = classKind(text) || classKind(c.source.subject);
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
    // The class itself is crossed out; an office hour or another class typed for that day stays. Without one, what an earlier message added is taken off.
    const cls = weekly(c.date), items = cls.length ? [] : on(c.date).filter((p) => !c.alt?.time || p.due !== at(c.date, c.alt.time.start));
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
    const known = c.target?.startsWith("plan:") ? mine.filter((p) => `plan:${p.id}` === c.target) : [];
    const items = known.length ? known : c.oldDate ? on(c.oldDate) : mine.filter((p) => p.due * 1000 > now && iso(p.due) !== c.date).length === 1 && c.kind === "exam" ? mine.filter((p) => p.due * 1000 > now && iso(p.due) !== c.date) : [];
    const cls = known.length ? [] : weekly(c.oldDate);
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

/** Everything chosen in one card, as one change: all of it is saved or none of it, and one click takes all of it back. */
export async function applyAll(list: { c: Candidate; notes: string }[]): Promise<{ done: Done[]; undo: () => Promise<void> }> {
  const whole = <T>(run: () => Promise<T>) => db.transaction("rw", [db.plannerItems, db.classes, db.assignments, db.kv], run);
  const done = await whole(async () => {
    const out: Done[] = [];
    // First what is taken off, then what comes in its place.
    for (const { c, notes } of [...list].sort((a, b) => +(b.c.intent === "cancel") - +(a.c.intent === "cancel"))) out.push(await applyEvent(c, notes));
    return out;
  });
  return { done, undo: () => whole(async () => { for (const d of [...done].reverse()) await d.undo(); }) };
}

const TEN_DAYS = 10 * 86400, DAY = 86400;
/** The date a "next week" is counted from, `days` later. */
const later = (date: string, days: number) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + days); return iso(d.getTime() / 1000); };
const clockOf = (sec: number) => new Date(sec * 1000).toTimeString().slice(0, 5);
const WORK = /^(?:hw|wet|dry|lab):/, TEST = /^(?:quiz|midterm|exam)/;

/** What in the calendar a message is about, when there is nothing left to do. */
export interface Have {
  key: string; courseId: string; subject: string;
  /** The item's own name; without one it is a class of the timetable, of this kind. */
  name?: string; kind?: ClassSlot["kind"]; state?: "cancelled" | "updated";
  date: string; time?: string;
}
interface Known { id: string; name: string; due: number; from: number; allDay?: boolean; /** From Moodle's calendar: Havruta cannot move it. */ fixed?: boolean; at?: number }

/** Every suggestion against the timetable, Moodle's assignments and the student's own items: what to add, what becomes an update of what is there, and what is there already. */
export async function sortOut(list: Candidate[], now = new Date()): Promise<{ active: Candidate[]; have: Have[]; /** There are changes to classes, and no class in the calendar to make them on. */ noClasses: boolean }> {
  if (!list.length) return { active: [], have: [], noClasses: false };
  const sec = now.getTime() / 1000, today = iso(sec), [assignments, over, items, classes, events] = await Promise.all([db.assignments.where("duedate").above(sec - 21 * DAY).toArray(), getOverrides(), db.plannerItems.toArray(), db.classes.toArray(), db.deadlines.where("due").above(sec - DAY).toArray()]);
  const live = items.filter((p) => !p.deleted), have: Have[] = [];
  const when = (x: number) => `${iso(x)} ${clockOf(x)}`;
  const known = (p: PlannerItem): Known => ({ id: `plan:${p.id}`, name: p.title, due: p.due, from: p.due, allDay: p.allDay, at: p.updatedAt / 1000 });
  /** Nothing to do: shown as "already in the calendar", so the student sees that the message was read. */
  const there = (c: Candidate, x: Partial<Have>): Candidate[] => { have.push({ key: c.key, courseId: c.courseId, subject: c.source.subject, date: c.date, ...x }); return []; };
  const item = (c: Candidate, x: { name: string; due: number; allDay?: boolean }) => there(c, { name: x.name, date: iso(x.due), time: x.allDay ? undefined : clockOf(x.due) });

  const active = list.flatMap((c): Candidate[] => {
    const text = `${c.source.subject} ${c.source.snippet}`, fresh = (c.intent ?? "new") === "new", own = live.filter((p) => p.courseId === c.courseId);
    if (fresh) {
      const twin = own.find((p) => knownKey(p.courseId, p.due, p.allDay, p.kind) === `${c.courseId}|${c.date}|${c.allDay ? "" : c.start}|${c.kind}`);
      if (twin && !(c.kind === "homework" && signaturesIn(c.source.snippet).some((x) => signaturesIn(twin.title).some((y) => !sameWork(x, y))))) return item(c, known(twin));
    }
    if (c.kind === "homework" && c.intent !== "cancel") {
      const sigs = [signaturesIn(c.source.snippet), signaturesIn(c.source.subject)].map((x) => x.filter((y) => WORK.test(y))).find((x) => x.length) ?? [];
      const signed = (name: string) => signaturesIn(name).filter((x) => WORK.test(x));
      const work = assignments.filter((a) => a.courseId === c.courseId);
      const all: Known[] = [...work.map((a) => ({ id: a.id, name: a.name, due: over[a.id]?.customDue ?? a.duedate, from: a.duedate })),
        ...own.filter((p) => ((p.kind ?? "homework") === "homework" || (p.kind === "task" && signed(p.title).length)) && p.due > sec - 21 * DAY).map(known)];
      const isOpen = (a: Known) => !work.some((w) => w.id === a.id && isDone(w.submissionStatus));
      const more = c.intent === "extend" || c.intent === "move", target = (x: Known) => Math.abs(+new Date(`${c.date || today}T12:00:00`) / 1000 - x.due);
      // By its number first, in either language. "Exercise 2" is the wet or the dry part only when there is just one of them.
      const exact = all.filter((x) => signed(x.name).some((y) => sigs.includes(y))), part = exact.length ? exact : all.filter((x) => signed(x.name).some((y) => sigs.some((z) => sameWork(y, z))));
      const found = part.length === 1 || exact.length || part.some((x) => iso(x.due) === c.date) ? [...part].sort((a, b) => target(a) - target(b))[0] : undefined;
      // Two pieces of work in one sentence, and only some of them known: the student decides.
      if (found && !more && sigs.length > 1 && !sigs.every((z) => all.some((x) => signed(x.name).some((y) => sameWork(y, z))))) return [c];
      const pool = all.filter((x) => x.due > sec - 3 * DAY && (!sigs.length || !signed(x.name).length)), blank = { id: "", name: "", duedate: 0 }, loose = (more ? pool.filter(isOpen) : pool).map((x) => ({ ...x, duedate: x.due }));
      const id = found?.id ?? (assignmentFor(text, sigs.length ? [...loose, blank] : loose) || undefined), hit = found ?? pool.find((x) => x.id === id);
      const named = !!found || (!!hit && (more || assignmentFor(text, [...loose, blank]) === hit.id)); // by its number or name, not because it is the only one
      if (!hit) {
        if (c.addHours) return c.shift ? [{ ...c, date: "", allDay: true }] : []; // "two more days" for something Havruta does not know has no date
        if (!fresh) return [c];
        // Typed without its course, or only in Moodle's calendar: the same work, or one very much like it within a day.
        const near = [...live.filter((p) => !p.courseId && (p.kind ?? "homework") !== "meeting").map(known), ...events.filter((e) => e.courseId === c.courseId).map((e): Known => ({ id: e.id, name: e.name, due: e.due, from: e.due, fixed: true })), ...own.filter((p) => p.kind === "task").map(known)]
          .find((x) => iso(x.due) === c.date && (signed(x.name).length && sigs.length ? signed(x.name).some((y) => sigs.some((z) => sameWork(y, z))) : alike(text, x.name)));
        if (near) return item(c, near);
        // Nothing by that name. Something else handed in that very day is most likely it.
        const day = !/\d/.test(c.source.snippet.replace(/\d+[./:]\d+\S*/g, "")) && [...pool, ...events.filter((e) => e.courseId === c.courseId && e.modulename === "assign")].find((x) => iso(x.due) === c.date);
        return day ? item(c, day) : [c];
      }
      const clock = clockOf(hit.due);
      const want = c.addHours ? (c.shift ? at(later(iso(hit.from), c.shift), clock) : hit.from + c.addHours * HOURS) : at(c.date, c.allDay ? (more ? "23:59" : clock) : c.start);
      if (more ? hit.due >= want - 60 : Math.abs(hit.due - want) < 60) return item(c, hit); // already there
      if (!more) {
        if (!isOpen(hit) || !!over[hit.id] || (c.allDay && iso(hit.due) === c.date)) return item(c, hit);
        if (!named && Math.abs(hit.due - want) > TEN_DAYS) return [c];
        // The calendar shows a later date than an old message does: the calendar is the newer of the two.
        if (hit.due > want && sec - (c.sent ?? 0) > 7 * DAY) return item(c, hit);
      }
      return [{ ...c, intent: "extend", target: hit.id, title: hit.name, was: when(hit.due), date: iso(want), allDay: false, until: true, start: when(want).slice(11), end: when(want).slice(11) }];
    }
    if (c.kind === "exam" && fresh) {
      const sigs = [signaturesIn(c.source.snippet), signaturesIn(c.source.subject)].map((x) => x.filter((y) => TEST.test(y))).find((x) => x.length) ?? [], signed = (name: string) => signaturesIn(name).filter((x) => TEST.test(x));
      const all: Known[] = [...own.filter((p) => p.kind === "exam" && p.due > sec - DAY).map(known), ...events.filter((e) => e.courseId === c.courseId && e.modulename === "quiz").map((e): Known => ({ id: e.id, name: e.name, due: e.due, from: e.due, fixed: true }))];
      const named = all.filter((x) => signed(x.name).some((y) => sigs.includes(y)));
      const hit = named.find((x) => iso(x.due) === c.date) ?? named[0] ?? all.find((x) => iso(x.due) === c.date && !(sigs.length && signed(x.name).length));
      if (hit) {
        const day = iso(hit.due) === c.date;
        if (day && (c.allDay || (!hit.allDay && clockOf(hit.due) === c.start) || hit.fixed)) return item(c, hit);
        if (!day && hit.at && (c.sent ?? sec) < hit.at - 7 * DAY) return item(c, hit); // put in the calendar well after this message
        if (!hit.fixed) return [{ ...c, intent: "move", target: hit.id, title: hit.name, oldDate: iso(hit.due), was: hit.allDay ? undefined : when(hit.due), ...(c.allDay && !hit.allDay ? { allDay: false, start: clockOf(hit.due), end: clockOf(hit.due) } : {}) }];
      }
    }
    if (fresh && (c.kind === "meeting" || c.kind === "task")) {
      const twin = !c.optional && own.find((p) => iso(p.due) === c.date && (p.kind ?? "homework") === c.kind && (c.allDay || p.allDay) && alike(c.source.snippet, p.title));
      if (twin) return item(c, known(twin));
    }
    const slots = (date: string) => classesFor(c, classes, date).map((x) => ({ id: x.id, kind: x.kind, start: x.start, end: x.end }));
    // "In tomorrow's lecture we will solve…": the lecture is in the timetable already.
    if (fresh && !c.optional && c.kind === "meeting" && /הרצא|תרגול|מעבדה|שיעור|lecture|tutorial|recitation|\blab\b|\bclass\b/i.test(c.source.snippet) && !/השלמה|חזרה|נוספ?ת?|מיוחד|make-?up|review|extra|additional/i.test(c.source.snippet)) {
      const x = slots(c.date).find((y) => c.allDay || y.start === c.start);
      if (x) return there(c, { kind: x.kind, time: x.start });
    }
    if (c.intent === "cancel") {
      const on = slots(c.date);
      const gone = !on.length && c.kind === "meeting" && classes.find((x) => x.courseId === c.courseId && !x.deleted && x.off?.includes(c.date));
      return gone ? there(c, { kind: gone.kind, time: gone.start, state: "cancelled" }) : [{ ...c, slots: on.length ? on : undefined }];
    }
    if (c.intent === "update") {
      // Without a date: the next class of that kind after the message.
      let date = c.date;
      if (!date) { const from = iso(Math.max(c.sent ?? sec, sec)); for (let n = 0; n < 8 && !date; n++) if (slots(later(from, n)).length) date = later(from, n); if (!date) return []; }
      const on = slots(date), ids = on.map((x) => x.id);
      if (on.length) return classes.some((x) => ids.includes(x.id) && x.changes?.[date]?.what === c.change!.what) ? there(c, { kind: on[0].kind, date, time: on[0].start, state: "updated" }) : [{ ...c, date, slots: on }];
      const off = classes.find((x) => x.courseId === c.courseId && !x.deleted && x.off?.includes(date));
      if (off) return there(c, { kind: off.kind, date, time: off.start, state: "cancelled" });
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
  return { active, have, noClasses: !classes.some((x) => !x.deleted) && list.some((c) => c.kind === "meeting" && (c.intent === "cancel" || c.intent === "update")) };
}
export const withTargets = async (list: Candidate[], now = new Date()) => (await sortOut(list, now)).active;
