/**
 * Weekly timetable: classes come from the student (typed, or an .ics file from the university
 * portal / a schedule planner). Moodle does not know class hours, so nothing here talks to it.
 */
import type { ClassSlot, Course } from "../db/db";
import { addIso, isoOf, termAt, termDates } from "../schedule/semesterDates";

export const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Sunday 00:00 (local time) of the week that holds `d`. */
export function weekStart(d: Date) {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - s.getDay());
  return s;
}
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/** Hours to draw: 8:00–18:00 at least, stretched to fit every class and timed deadline. */
export function hourRange(slots: Pick<ClassSlot, "start" | "end">[], extraMinutes: number[] = []) {
  let lo = 8 * 60, hi = 18 * 60;
  for (const s of slots) { lo = Math.min(lo, toMin(s.start)); hi = Math.max(hi, toMin(s.end)); }
  for (const m of extraMinutes) { lo = Math.min(lo, m); hi = Math.max(hi, m + 30); }
  return { from: Math.floor(lo / 60), to: Math.min(24, Math.ceil(hi / 60)) };
}

/** Side-by-side columns for classes that overlap on the same day. */
export function layoutDay<T extends Pick<ClassSlot, "start" | "end">>(slots: T[]) {
  const sorted = [...slots].sort((a, b) => toMin(a.start) - toMin(b.start) || toMin(b.end) - toMin(a.end));
  const out: { slot: T; col: number; cols: number }[] = [];
  let cluster: { slot: T; col: number; cols: number }[] = [];
  let clusterEnd = -1;
  const colEnds: number[] = [];
  const flush = () => { const n = Math.max(1, ...cluster.map((c) => c.col + 1)); cluster.forEach((c) => (c.cols = n)); out.push(...cluster); cluster = []; colEnds.length = 0; };
  for (const s of sorted) {
    const st = toMin(s.start), en = toMin(s.end);
    if (st >= clusterEnd && cluster.length) flush();
    let col = colEnds.findIndex((e) => e <= st);
    if (col < 0) { col = colEnds.length; colEnds.push(en); } else colEnds[col] = en;
    cluster.push({ slot: s, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, en);
  }
  if (cluster.length) flush();
  return out;
}

/** Match a class title to a Moodle course: by course number, then by name. */
export function matchCourse(title: string, courses: Pick<Course, "id" | "shortname" | "fullname">[]) {
  // Technion moved from 6-digit numbers (234218) to 8 digits (02340218): compare both forms.
  const forms = (n: string) => {
    const out = new Set([n.replace(/^0+/, "")]);
    if (n.length === 8 && n[0] === "0" && n[4] === "0") out.add(n.slice(1, 4) + n.slice(5));
    return out;
  };
  const nums = title.match(/\d{5,}/g) ?? [];
  for (const n of nums) {
    const want = forms(n);
    const c = courses.find((c) => (c.shortname + " " + c.fullname).match(/\d{5,}/g)?.some((m) => [...forms(m)].some((x) => want.has(x))));
    if (c) return c.id;
  }
  const clean = (s: string) => s.replace(/\d+|[-–()[\].,:]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const t = clean(title);
  if (t.length < 3) return undefined;
  return courses.find((c) => { const f = clean(c.fullname); return f.length >= 3 && (t.includes(f) || f.includes(t)); })?.id;
}

const KIND_WORDS: [ClassSlot["kind"], RegExp][] = [
  ["tutorial", /תרגול|tutorial|recitation|\bתר\b/i],
  ["lab", /מעבדה|\blab\b|laboratory/i],
  ["lecture", /הרצאה|lecture|\bהר\b/i],
];
export const guessKind = (s: string): ClassSlot["kind"] => KIND_WORDS.find(([, re]) => re.test(s))?.[0] ?? "other";

const BYDAY: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function unfold(text: string) {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}
const unescapeIcs = (v: string) => v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

/** "20261025T083000" (local or Z) → local day and minutes. */
function icsTime(v: string): { day: number; min: number; iso: string } | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  const date = z ? new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi)) : new Date(+y, +mo - 1, +d, +h, +mi);
  return { day: date.getDay(), min: date.getHours() * 60 + date.getMinutes(), iso: isoOf(date) };
}

export type ImportedSlot = Omit<ClassSlot, "id" | "updatedAt" | "source">;

/**
 * Weekly classes from an iCalendar file. Works with both shapes planners export:
 * one event with RRULE:FREQ=WEEKLY, or one event per meeting (folded into one weekly class).
 */
export function parseIcs(text: string, courses: Pick<Course, "id" | "shortname" | "fullname">[] = []): ImportedSlot[] {
  const lines = unfold(text);
  const out = new Map<string, ImportedSlot>(), weekly = new Set<ImportedSlot>();
  let repeats = false;
  let ev: Record<string, string> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { ev = {}; continue; }
    if (line === "END:VEVENT" && ev) {
      const st = icsTime(ev.DTSTART ?? ""), en = icsTime(ev.DTEND ?? "");
      const title = unescapeIcs(ev.SUMMARY ?? ""), rule = ev.RRULE ?? "";
      if (st && en && title && en.min > st.min) {
        const days = /FREQ=WEEKLY/i.test(ev.RRULE ?? "") && /BYDAY=([A-Z,0-9+-]+)/i.test(ev.RRULE)
          ? ev.RRULE.match(/BYDAY=([A-Z,0-9+-]+)/i)![1].split(",").map((d) => BYDAY[d.replace(/[^A-Z]/gi, "").toUpperCase()]).filter((d) => d !== undefined)
          : [st.day];
        for (const day of days) {
          const slot: ImportedSlot = {
            title, day, start: fromMin(st.min), end: fromMin(en.min),
            kind: guessKind(`${title} ${ev.DESCRIPTION ?? ""} ${ev.CATEGORIES ?? ""}`),
            location: ev.LOCATION ? unescapeIcs(ev.LOCATION) || undefined : undefined,
            courseId: matchCourse(title, courses), from: st.iso, until: st.iso,
          };
          const key = `${title}|${day}|${slot.start}|${slot.end}`, had = out.get(key), end = /UNTIL=(\d{4})(\d{2})(\d{2})/i.exec(rule), count = +(/COUNT=(\d+)/i.exec(rule)?.[1] ?? 0);
          if (/FREQ=WEEKLY/i.test(rule)) {
            slot.until = end ? `${end[1]}-${end[2]}-${end[3]}` : count ? addIso(st.iso, Math.ceil(count / days.length) * 7 - 1) : termEnd(st.iso);
          } else weekly.add(slot);
          if (had) { repeats = true; slot.from = had.from! < slot.from! ? had.from : slot.from; slot.until = had.until! > slot.until! ? had.until : slot.until; }
          out.set(key, slot);
        }
      }
      ev = null;
      continue;
    }
    if (!ev) continue;
    const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i).split(";")[0].toUpperCase();
    if (!(key in ev)) ev[key] = line.slice(i + 1);
  }
  // One sample week, with nothing that repeats: a weekly timetable up to the end of the semester.
  if (!repeats) for (const s of weekly) s.until = termEnd(s.from!);
  return [...out.values()];
}
const termEnd = (iso: string) => termDates(termAt(new Date(`${iso}T12:00:00`))).endIso;

/** A stable id, so importing the same file twice updates instead of duplicating. */
export function slotId(s: Pick<ClassSlot, "title" | "day" | "start" | "end">) {
  let h = 0;
  const k = `${s.title}|${s.day}|${s.start}|${s.end}`;
  for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
  return `cls:${h.toString(36)}`;
}
