/** Timetable classes imported before they had a sure last day (or with the exam period inside) are shortened, once. Typed classes, Moodle and exams aren't touched. */
import { db, type ClassSlot, type PlannerItem } from "../db/db";
import { MAX_WEEKS, addIso, daysBetween, isoOf, resolveBounds, termAt, type Bounds } from "./semesterDates";

export function trimLegacy(classes: ClassSlot[], items: Pick<PlannerItem, "source" | "kind" | "due" | "deleted">[], now = Date.now()): ClassSlot[] {
  const exams = items.filter((p) => p.source === "timetable" && p.kind === "exam" && !p.deleted).map((p) => isoOf(new Date(p.due * 1000)));
  return classes.filter((c) => c.source === "timetable" && !c.deleted && (!c.until || (!c.bound && !!c.from && daysBetween(c.from, c.until) > MAX_WEEKS * 7 + 14))).map((c) => {
    const term = termAt(c.from ? new Date(`${c.from}T12:00:00`) : new Date(c.updatedAt));
    const b = resolveBounds({ term, catalog: { start: c.from }, exams });
    return { ...c, from: b.startIso, until: c.until && c.until < b.endIso ? c.until : b.endIso, bound: b.by, updatedAt: now };
  });
}
export async function trimTimetable(): Promise<number> {
  const rows = trimLegacy(await db.classes.filter((c) => c.source === "timetable").toArray(), await db.plannerItems.filter((p) => p.source === "timetable").toArray());
  if (rows.length) await db.classes.bulkPut(rows);
  return rows.length;
}
/** New dates for classes already in the calendar: the same rows, so nothing doubles. Only the ones of these courses in this semester. */
export async function moveImported(codes: string[], b: Bounds): Promise<number> {
  const set = new Set(codes.map((c) => c.replace(/[^\w.-]/g, "")));
  return db.classes.filter((c) => c.source === "timetable" && !c.deleted && set.has(c.id.split(":")[1]) && (c.from ?? "") <= addIso(b.endIso, 60) && (c.until ?? "9") >= addIso(b.startIso, -60))
    .modify({ from: b.startIso, until: b.endIso, bound: b.by, updatedAt: Date.now() });
}
