/**
 * Timetable builder: courses with registration groups, each group a set of weekly lessons.
 * Pick one group per course so no lessons overlap, then rank the timetables by the student's preferences.
 * Pure logic, no network.
 */
import { courseBounds, type BoundSource } from "./semesterDates";

export interface Lesson { type: string; day: number; start: number; end: number; where?: string; who?: string }
export interface Group { id: string; lessons: Lesson[] }
export interface PlanCourse {
  code: string; name: string; points?: number; examA?: string; examB?: string; groups: Group[]; manual?: boolean;
  /** Registration details (Technion): prerequisite expression, courses that give no extra credit, faculty, syllabus, people in charge. */
  prereq?: string; noCredit?: string[]; faculty?: string; syllabus?: string; staff?: string;
  /** First and last day of teaching (yyyy-mm-dd), when the catalog gives them for this course. */
  startDate?: string; endDate?: string;
}
export interface Prefs {
  freeDays: number[]; earliest: number; latest: number; compact: boolean;
  /** Fewest days wanted between two Moed A exams (0 = don't care). */
  examGap?: number;
  /** Lectures may overlap (they are recorded); each overlapping minute costs a little. */
  allowOverlap?: boolean;
  /** Elective courses: taken when they fit, left out when they don't. */
  optional?: string[];
}
export const DEFAULT_PREFS: Prefs = { freeDays: [], earliest: 0, latest: 24 * 60, compact: true, examGap: 0, allowOverlap: false, optional: [] };

export interface Option {
  picks: Record<string, string>; days: number; gaps: number; early: number; score: number;
  /** Elective courses left out of this timetable. */
  skip?: string[];
  /** Minutes of lectures that overlap (only with allowOverlap). */
  overlap?: number;
  /** Shortest gap in days between two Moed A exams of the courses taken (null: fewer than two dated exams). */
  examGapMin?: number | null;
}

export const DAY_NAMES_HE = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

/** "11:30 - 13:30" → [690, 810] */
export function parseRange(s: string): [number, number] | null {
  const m = s.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return b > a ? [a, b] : null;
}
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

const overlap = (a: Lesson, b: Lesson) => a.day === b.day && a.start < b.end && b.start < a.end;
/** Lectures are usually recorded, so a student may choose to let them overlap. */
export const isLecture = (type: string) => /הרצא|שיעור|lecture/i.test(type) && !/תרגול|מעבד|tutorial|lab|recitation/i.test(type);
const overlapMin = (a: Lesson, b: Lesson) => (overlap(a, b) ? Math.min(a.end, b.end) - Math.max(a.start, b.start) : 0);

/** Shortest gap in whole days between the Moed A exams of these courses (null: fewer than two). */
export function minExamGap(courses: PlanCourse[]): number | null {
  const ds = courses.map((c) => examDate(c.examA)).filter((x): x is number => x !== null).sort((a, b) => a - b);
  let min: number | null = null;
  for (let i = 1; i < ds.length; i++) { const g = Math.round((ds[i] - ds[i - 1]) / 86_400_000); min = min === null ? g : Math.min(min, g); }
  return min;
}

/** Groups with exactly the same times are interchangeable for the timetable: keep one, remember the rest. */
function distinct(groups: Group[]): { rep: Group; ids: string[] }[] {
  const by = new Map<string, { rep: Group; ids: string[] }>();
  for (const g of groups) {
    const k = g.lessons.map((l) => `${l.day}:${l.start}-${l.end}`).sort().join("|");
    const e = by.get(k);
    if (e) e.ids.push(g.id); else by.set(k, { rep: g, ids: [g.id] });
  }
  return [...by.values()];
}

/** Days on campus, minutes of gaps between lessons, and minutes before/after the preferred hours. */
export function measure(lessons: Lesson[], prefs: Prefs) {
  const byDay = new Map<number, Lesson[]>();
  for (const l of lessons) byDay.set(l.day, [...(byDay.get(l.day) ?? []), l]);
  let gaps = 0, early = 0;
  for (const ls of byDay.values()) {
    ls.sort((a, b) => a.start - b.start);
    let end = ls[0].end;
    for (const l of ls.slice(1)) { if (l.start > end) gaps += l.start - end; end = Math.max(end, l.end); }
    for (const l of ls) early += Math.max(0, prefs.earliest - l.start) + Math.max(0, l.end - prefs.latest);
  }
  return { days: byDay.size, gaps, early };
}

export function scoreOf(m: { days: number; gaps: number; early: number }, prefs: Prefs) {
  return (prefs.compact ? m.days * 240 + m.gaps : m.gaps * 0.5) + m.early * 3;
}

/**
 * Every timetable with no overlaps that keeps the free days and respects locked groups,
 * best first. Stops looking after `cap` timetables so a big basket stays fast.
 */
export function solve(courses: PlanCourse[], prefs: Prefs, locked: Record<string, string> = {}, opts: { cap?: number; keep?: number } = {}): { options: Option[]; complete: boolean; stuck?: string } {
  const cap = opts.cap ?? 60000, keep = opts.keep ?? 50;
  const free = new Set(prefs.freeDays);
  const withLessons = courses.filter((c) => c.groups.some((g) => g.lessons.length));
  const optional = new Set(prefs.optional ?? []);
  const SKIP = { rep: { id: "", lessons: [] as Lesson[] }, ids: [""] };
  const choices = withLessons.map((c) => {
    let gs = c.groups.filter((g) => g.lessons.every((l) => !free.has(l.day)));
    if (locked[c.code]) gs = gs.filter((g) => g.id === locked[c.code]);
    const opts = distinct(gs);
    // An elective can always be left out (tried last, so timetables that include it come first).
    return { code: c.code, opts: optional.has(c.code) && !locked[c.code] ? [...opts, SKIP] : opts };
  }).sort((a, b) => a.opts.length - b.opts.length); // fewest choices first: dead ends show up early
  const stuck = choices.find((c) => !c.opts.length)?.code;
  if (stuck) return { options: [], complete: true, stuck };

  const best: Option[] = [];
  let seen = 0, nodes = 0, stopped = false;
  const maxNodes = cap * 20; // a basket full of clashes may never reach a whole timetable: stop there too
  const chosen: Lesson[] = [];
  const picks: Record<string, string> = {};
  const push = () => {
    const m = measure(chosen, prefs);
    const skip = Object.keys(picks).filter((k) => picks[k] === "");
    const taken = courses.filter((c) => !skip.includes(c.code));
    let ov = 0;
    if (prefs.allowOverlap) for (let i = 0; i < chosen.length; i++) for (let j = i + 1; j < chosen.length; j++) ov += overlapMin(chosen[i], chosen[j]);
    const examGapMin = minExamGap(taken);
    const want = prefs.examGap ?? 0;
    const score = scoreOf(m, prefs) + skip.length * 100_000 + ov * 4
      + (want && examGapMin !== null && examGapMin < want ? (want - examGapMin) * 2_000 : 0);
    const p = { ...picks }; for (const k of skip) delete p[k];
    const o: Option = { picks: p, ...m, score, skip, overlap: ov, examGapMin };
    best.push(o); best.sort((a, b) => a.score - b.score); if (best.length > keep) best.pop();
  };
  const go = (i: number): boolean => {
    if (stopped || seen >= cap || ++nodes > maxNodes) { stopped = true; return false; }
    if (i === choices.length) { seen++; push(); return true; }
    for (const o of choices[i].opts) {
      if (o.rep.lessons.some((l) => chosen.some((c) => overlap(l, c) && !(prefs.allowOverlap && isLecture(l.type) && isLecture(c.type))))) continue;
      picks[choices[i].code] = o.ids[0];
      chosen.push(...o.rep.lessons);
      const ok = go(i + 1);
      chosen.length -= o.rep.lessons.length;
      if (!ok) return false;
    }
    return true;
  };
  go(0);
  for (const c of courses) if (!withLessons.includes(c)) for (const o of best) o.picks[c.code] = c.groups[0]?.id ?? "";
  return { options: best, complete: !stopped };
}

/** Lessons of a timetable, with the course they belong to. */
export function lessonsOf(courses: PlanCourse[], picks: Record<string, string>): (Lesson & { code: string; name: string; group: string })[] {
  return courses.flatMap((c) => (groupOf(c, picks[c.code])?.lessons ?? []).map((l) => ({ ...l, code: c.code, name: c.name, group: picks[c.code] })));
}

/** "05-02-2027" or "2027-02-05" → time in ms (local midnight). */
export function examDate(s?: string): number | null {
  if (!s) return null;
  let m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]).getTime();
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null;
}

export interface ExamRow { code: string; name: string; when: number; gapDays: number | null; clash: boolean }
/** Exams of the chosen courses in date order, with the days since the previous one. */
export function examTable(courses: PlanCourse[], which: "A" | "B"): ExamRow[] {
  const rows = courses.flatMap((c) => { const w = examDate(which === "A" ? c.examA : c.examB); return w == null ? [] : [{ code: c.code, name: c.name, when: w }]; })
    .sort((a, b) => a.when - b.when);
  return rows.map((r, i) => {
    const gap = i ? Math.round((r.when - rows[i - 1].when) / 86400000) : null;
    return { ...r, gapDays: gap, clash: gap === 0 || (i + 1 < rows.length && rows[i + 1].when === r.when) };
  });
}

const icsEsc = (s: string) => s.replace(/[\\,;]/g, (m) => `\\${m}`).replace(/\n/g, "\\n");
/** Israel's clock, so the times and the UTC end date mean the same everywhere. */
const ISRAEL = ["BEGIN:VTIMEZONE", "TZID:Asia/Jerusalem",
  "BEGIN:DAYLIGHT", "DTSTART:20130329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=FR;BYMONTHDAY=23,24,25,26,27,28,29", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0300", "TZNAME:IDT", "END:DAYLIGHT",
  "BEGIN:STANDARD", "DTSTART:20131027T020000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "TZOFFSETFROM:+0300", "TZOFFSETTO:+0200", "TZNAME:IST", "END:STANDARD", "END:VTIMEZONE"];
/** Weekly lessons as an .ics calendar. Every one repeats from the first to the last day of teaching, never beyond. */
export function timetableIcs(courses: PlanCourse[], picks: Record<string, string>, bounds: { startIso: string; endIso: string; by?: BoundSource }): string {
  const p2 = (n: number) => String(n).padStart(2, "0");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Havruta//Timetable//HE", "CALSCALE:GREGORIAN", ...ISRAEL];
  let n = 0;
  for (const l of lessonsOf(courses, picks)) {
    const b = courseBounds(courses.find((c) => c.code === l.code), bounds), [sy, sm, sd] = b.startIso.split("-").map(Number);
    const first = new Date(sy, sm - 1, sd);
    first.setDate(first.getDate() + ((l.day - first.getDay() + 7) % 7));
    const d = `${first.getFullYear()}${p2(first.getMonth() + 1)}${p2(first.getDate())}`;
    if (d > b.endIso.replace(/-/g, "")) continue; // no such weekday between the dates
    const t = (m: number) => `${p2(Math.floor(m / 60))}${p2(m % 60)}00`;
    lines.push("BEGIN:VEVENT", `UID:havruta-tt-${l.code}-${l.group}-${n++}@havruta-app.github.io`, `DTSTAMP:${d}T000000`,
      `DTSTART;TZID=Asia/Jerusalem:${d}T${t(l.start)}`, `DTEND;TZID=Asia/Jerusalem:${d}T${t(l.end)}`, `RRULE:FREQ=WEEKLY;UNTIL=${b.endIso.replace(/-/g, "")}T235959Z`,
      `SUMMARY:${icsEsc(`${l.name} · ${l.type}`)}`, ...(l.where ? [`LOCATION:${icsEsc(l.where)}`] : []),
      ...(l.who ? [`DESCRIPTION:${icsEsc(l.who)}`] : []), "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}


/**
 * Prerequisites like "(01040019 ו-02340112) או 01040036": "או" = or, "ו-" = and, with parentheses.
 * Returns whether the courses the student has (by `has`) satisfy it, and the codes it mentions.
 */
export function prereqCheck(expr: string | undefined, has: (code: string) => boolean): { ok: boolean; codes: string[] } {
  const toks = (expr ?? "").match(/\d{5,8}|או|ו-|\(|\)/g) ?? [];
  const codes = [...new Set(toks.filter((x) => /^\d/.test(x)))];
  if (!codes.length) return { ok: true, codes };
  let i = 0;
  const atom = (): boolean => {
    const x = toks[i++];
    if (x === "(") { const v = or(); if (toks[i] === ")") i++; return v; }
    return x !== undefined && /^\d/.test(x) ? has(x) : false;
  };
  const and = (): boolean => { let v = atom(); while (toks[i] === "ו-") { i++; const w = atom(); v = v && w; } return v; };
  const or = (): boolean => { let v = and(); while (toks[i] === "או") { i++; const w = and(); v = v || w; } return v; };
  try { return { ok: or(), codes }; } catch { return { ok: false, codes }; }
}

/** Pairs in the basket where one course gives no extra credit with the other. */
export function noCreditPairs(courses: PlanCourse[]): [PlanCourse, PlanCourse][] {
  const out: [PlanCourse, PlanCourse][] = [];
  for (const a of courses) for (const b of courses) {
    if (a.code < b.code && (a.noCredit?.includes(b.code) || b.noCredit?.includes(a.code))) out.push([a, b]);
  }
  return out;
}

/** A timetable as a short link payload: semester, courses and the chosen group of each. */
export function encodePlan(p: { sem: string; picks: Record<string, string> }): string {
  const s = `${p.sem}|${Object.entries(p.picks).map(([c, g]) => `${c}:${g}`).join(",")}`;
  return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodePlan(x: string): { sem: string; picks: Record<string, string> } | null {
  try {
    const s = decodeURIComponent(escape(atob(x.replace(/-/g, "+").replace(/_/g, "/"))));
    const [sem, list] = s.split("|");
    if (!/^(\d{4}_\d{3}|\d{4}-\d|\d{4}[ab]|(?:[a-z]{2,8}:)?\d{4}\.\d)$/.test(sem) || list === undefined) return null;
    const picks: Record<string, string> = {};
    for (const it of list.split(",").filter(Boolean)) { const [c, g] = it.split(":"); if (/^\d[\d.-]{4,14}$/.test(c) && g && /^[\w+~.\-\u05d0-\u05ea]{1,60}$/.test(g)) picks[c] = g; }
    return Object.keys(picks).length ? { sem, picks } : null;
  } catch { return null; }
}

/* ---------- Build-it-yourself mode ---------- */
const sig = (ls: Lesson[]) => ls.map((l) => `${l.day}.${l.start}.${l.end}.${l.where ?? ""}`).sort().join("|");
/** A group's parts: one per lesson type (lecture, tutorial…), keyed by when and where they meet. */
export function partsOf(g: Group): Map<string, string> {
  const m = new Map<string, Lesson[]>();
  for (const l of g.lessons) m.set(l.type, [...(m.get(l.type) ?? []), l]);
  return new Map([...m].map(([t, ls]) => [t, sig(ls)]));
}
export interface Slot { type: string; key: string; lessons: Lesson[]; chosen: boolean; from: string }
const typesOf = (c: PlanCourse) => [...new Set(c.groups.flatMap((g) => g.lessons.map((l) => l.type)))].sort();
/**
 * A group of the student's own choosing: "~11~23" = the parts of groups 11 and 23, one per lesson type
 * (types in sorted order; "~1+11~2+21" when the groups themselves have a "+"). Lectures, tutorials, labs… are chosen separately, whatever the registration groups say.
 */
export function groupOf(c: PlanCourse, id: string | undefined): Group | undefined {
  if (!id) return undefined;
  const real = c.groups.find((g) => g.id === id);
  if (real || !id.startsWith("~")) return real;
  const ids = id.slice(1).split("~"), types = typesOf(c);
  if (ids.length !== types.length) return undefined;
  const lessons: Lesson[] = [];
  for (let i = 0; i < ids.length; i++) {
    const g = c.groups.find((x) => x.id === ids[i]);
    if (!g) return undefined;
    lessons.push(...g.lessons.filter((l) => l.type === types[i]));
  }
  return { id, lessons };
}
/** Build it yourself: every lecture, tutorial, lab… of the course, each type chosen on its own. */
export function buildCourse(c: PlanCourse, chosen: Record<string, string> = {}) {
  const timed = c.groups.filter((g) => g.lessons.length);
  const slots = new Map<string, Slot>();
  for (const g of timed) for (const [t, k] of partsOf(g)) {
    if (!slots.has(`${t}\u0000${k}`)) slots.set(`${t}\u0000${k}`, { type: t, key: k, lessons: g.lessons.filter((l) => l.type === t), chosen: false, from: g.id });
  }
  // picks from an older copy of the data that no longer exist are dropped
  const pick: Record<string, string> = {};
  for (const [t, k] of Object.entries(chosen)) if (slots.has(`${t}\u0000${k}`)) pick[t] = k;
  for (const sl of slots.values()) sl.chosen = pick[sl.type] === sl.key;
  const types = [...new Set([...slots.values()].map((sl) => sl.type))].sort();
  const done = types.length > 0 && types.every((t) => pick[t] !== undefined);
  let group: string | undefined;
  if (done) {
    const exact = timed.find((g) => { const p = partsOf(g); return p.size === types.length && types.every((t) => p.get(t) === pick[t]); });
    group = exact?.id ?? "~" + types.map((t) => slots.get(`${t}\u0000${pick[t]}`)!.from).join("~");
  }
  return { slots: [...slots.values()], types, missing: types.filter((t) => pick[t] === undefined), done, group, pick };
}

/** Side-by-side lanes for blocks that overlap in one day column. */
export function lanes<T extends { start: number; end: number }>(items: T[]): (T & { lane: number; of: number })[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: (T & { lane: number; of: number })[] = [];
  let cluster: (T & { lane: number; of: number })[] = [], clusterEnd = -1;
  const close = () => { const n = Math.max(1, ...cluster.map((x) => x.lane + 1)); for (const x of cluster) x.of = n; out.push(...cluster); cluster = []; };
  for (const it of sorted) {
    if (it.start >= clusterEnd && cluster.length) close();
    const ends: number[] = [];
    for (const x of cluster) ends[x.lane] = Math.max(ends[x.lane] ?? -1, x.end);
    let lane = 0; while (ends[lane] !== undefined && ends[lane] > it.start) lane++;
    cluster.push({ ...it, lane, of: 1 });
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  if (cluster.length) close();
  return out;
}

export interface ExamItem { id: string; code: string; which: "A" | "B"; title: string; due: number }
/** The chosen courses' exams as all-day calendar items. The id is fixed per course and moed, so adding twice updates instead of duplicating. */
export function examItems(courses: PlanCourse[], label: (which: "A" | "B") => string): ExamItem[] {
  return courses.flatMap((c) => (["A", "B"] as const).flatMap((w) => {
    const ms = examDate(w === "A" ? c.examA : c.examB);
    if (ms == null) return [];
    const code = c.code.replace(/[^\w.-]/g, "");
    return [{ id: `exam-${code}-${w}`, code: c.code, which: w, title: `${label(w)} · ${c.name}`, due: Math.floor(ms / 1000) }];
  }));
}
