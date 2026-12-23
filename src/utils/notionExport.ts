/**
 * Out to Notion, without a server: a CSV that Notion turns into a database, and Markdown that pastes cleanly.
 * Personal dates go out as plain dates. Why a date was moved (reserve duty, illness) is never written anywhere here.
 */
import { db, type Account, type Assignment, type Course, type Deadline, type Grade } from "../db/db";
import { courseName, isHidden } from "../courses/prefs";
import { effectiveWeights, pct } from "../grades/calc";
import { toCsv } from "../lib/csv";
import { isDone } from "../moodle/submission";
import { moodleItemUrl } from "../moodle/visibility";
import { afterItsYear, dueBetween, getOverrides, siteUrl, type DueItem, type DueOverride } from "../reminders";
import { decodeEntities } from "../util/text";

export type NotionType = "homework" | "quiz" | "exam" | "task" | "meeting" | "other";
export type NotionStatus = "open" | "done" | "graded" | "late";
export interface NotionRow { name: string; course: string; type: NotionType; due?: number; /** Missing: the device does not know (Moodle was not asked about work this old). */ status?: NotionStatus; grade?: number; weight?: number; link?: string }
export interface NotionOptions { personalDates: boolean; grades: boolean; now?: number }

const YEAR = 366 * 86400;
/** Notion reads YYYY-MM-DD the same way in every language. The day is the student's own day. */
export function isoDay(sec: number | undefined): string {
  if (!sec || !Number.isFinite(sec)) return "";
  const d = new Date(sec * 1000), p = (n: number) => String(n).padStart(2, "0");
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const TYPES: Record<string, NotionType> = { assign: "homework", external: "homework", "personal-task": "task", "personal-meeting": "meeting", "personal-exam": "exam", quiz: "quiz", exam: "exam", manual: "other" };
const EXAM = /מבחן|מועד [אבג]|\bexam\b|midterm|בחינה/i;
const typeOf = (kind: string, name: string): NotionType => { const x = TYPES[kind] ?? "other"; return (x === "quiz" || x === "other") && EXAM.test(name) ? "exam" : x; };

export interface NotionSource { items: DueItem[]; events?: Pick<Deadline, "id" | "courseId" | "modulename" | "instance">[]; assignments: Assignment[]; grades: Grade[]; courses: Course[]; accounts: Pick<Account, "id" | "siteUrl">[]; overrides: Record<string, DueOverride> }

export function notionRows(s: NotionSource, o: NotionOptions): NotionRow[] {
  const now = (o.now ?? Date.now()) / 1000;
  const mine = new Map(s.courses.filter((c) => c.role !== "staff" && !isHidden(c.id)).map((c) => [c.id, c]));
  const site = new Map(s.accounts.map((a) => [a.id, a]));
  const link = (courseId: string, cmid?: number) => { const c = mine.get(courseId), a = c && site.get(c.accountId); return c && a && c.moodleId > 0 && /^https:\/\//.test(a.siteUrl) ? moodleItemUrl(a, c.moodleId, cmid) : undefined; };
  const work = new Map(s.assignments.map((a) => [a.id, a]));
  // A quiz or an assignment meets its grade by Moodle's own number, not by name.
  const key = (courseId: string, module?: string, instance?: number) => (module && instance ? `${courseId}|${module}|${instance}` : "");
  const graded = new Map(s.grades.map((g) => [key(g.courseId, g.itemmodule, g.iteminstance), g]));
  graded.delete("");
  const event = new Map((s.events ?? []).map((e) => [e.id, key(e.courseId, e.modulename, e.instance)]));
  const byCourse = new Map<string, Grade[]>();
  for (const g of s.grades) byCourse.set(g.courseId, [...(byCourse.get(g.courseId) ?? []), g]);
  const share = new Map([...byCourse].map(([id, list]) => [id, effectiveWeights(list)]));
  const used = new Set<string>();
  /** The grade's columns, and whether there is a grade at all (which says the work was done, also when grades stay home). */
  const marks = (g: Grade | undefined): { has: boolean; cols: Pick<NotionRow, "grade" | "weight"> } => {
    if (!g) return { has: false, cols: {} };
    used.add(g.id);
    const p = pct(g), w = share.get(g.courseId)?.get(g.itemId);
    return { has: p !== null, cols: o.grades ? { grade: p === null ? undefined : Math.round(p * 10) / 10, weight: w === undefined ? undefined : Math.round(w * 1000) / 10 } : {} };
  };
  const status = (done: boolean, due: number | undefined, has: boolean, known: boolean): NotionStatus | undefined =>
    (has ? (o.grades ? "graded" : "done") : done ? "done" : due && due < now ? (known ? "late" : undefined) : "open");
  const rows: NotionRow[] = [], seen = new Set<string>();
  for (const it of s.items) {
    if (it.courseId && !mine.has(it.courseId)) continue;
    // Classes to catch up on carry the dates of reserve duty: they stay on the device, as in backups.
    if (it.personal?.id.startsWith("catchup:")) continue;
    seen.add(it.id);
    const a = work.get(it.id), m = marks(graded.get(a ? key(a.courseId, "assign", a.assignId) : event.get(it.id) || "-")), due = o.personalDates ? it.due : it.originalDue ?? it.due;
    rows.push({ name: it.name, course: it.courseName, type: typeOf(it.kind, it.name), due, status: status(!!it.personal?.done || isDone(a?.submissionStatus), due, m.has, !!it.personal || !!a?.submissionStatus), ...m.cols, link: it.personal ? `${siteUrl()}${it.url}` : link(it.courseId, a?.cmid) });
  }
  // Work that is no longer waiting for the student: handed in, or gone from Moodle's list.
  for (const a of s.assignments) {
    const c = mine.get(a.courseId);
    if (!c || seen.has(a.id)) continue;
    const m = marks(graded.get(key(a.courseId, "assign", a.assignId))), done = isDone(a.submissionStatus), moved = o.personalDates ? s.overrides[a.id]?.customDue : undefined, due = moved ?? (a.duedate || undefined);
    if (due && due < now - YEAR) continue;
    if (due && !moved && afterItsYear(c.semester, due)) continue; // an old course whose dates Moodle moved
    rows.push({ name: decodeEntities(a.name), course: courseName(c), type: "homework", due, status: status(done, due, m.has, !!a.submissionStatus), ...m.cols, link: link(a.courseId, a.cmid) });
  }
  if (o.grades) for (const g of s.grades) {
    const c = mine.get(g.courseId);
    if (!c || used.has(g.id) || (g.itemtype !== "mod" && g.itemtype !== "manual")) continue;
    const m = marks(g), name = decodeEntities(g.name);
    rows.push({ name, course: courseName(c), type: typeOf(g.itemmodule ?? "manual", name), status: status(false, undefined, m.has, true), ...m.cols, link: link(g.courseId, g.cmid) });
  }
  return rows.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.course.localeCompare(b.course) || a.name.localeCompare(b.name));
}

export const HEADERS = {
  he: ["משימה", "קורס", "סוג", "תאריך יעד", "סטטוס", "ציון", "משקל", "קישור"],
  en: ["Name", "Course", "Type", "Due Date", "Status", "Grade", "Weight", "Link"],
} as const;

export function notionCsv(rows: NotionRow[], lang: string, word: (key: string) => string): string {
  return toCsv([[...HEADERS[lang.startsWith("en") ? "en" : "he"]],
    ...rows.map((r) => [r.name, r.course, word(`type.${r.type}`), isoDay(r.due), r.status ? word(`status.${r.status}`) : "", r.grade ?? null, r.weight ?? null, r.link ?? ""])]);
}

/** Everything of the last year and what is ahead, from the device. */
export async function collectNotion(o: NotionOptions): Promise<NotionRow[]> {
  const now = Math.floor((o.now ?? Date.now()) / 1000);
  const [items, events, assignments, grades, courses, accounts, overrides] = await Promise.all([
    dueBetween(now - YEAR, now + 2 * YEAR, true, { past: true }), db.deadlines.toArray(), db.assignments.toArray(), db.grades.toArray(), db.courses.toArray(), db.accounts.toArray(), getOverrides(),
  ]);
  return notionRows({ items, events, assignments, grades, courses, accounts, overrides }, o);
}

/** Markdown as Notion likes it pasted: no [[links]], cards marks or toggle marks of ours. Code and formulas stay as they are. */
export function forNotion(title: string, md: string): string {
  const out: string[] = [];
  let fence = "";
  for (const line of md.split("\n")) {
    const f = /^\s*(?:>\s?)*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) { out.push(line); if (f && f[0] === fence[0] && f.length >= fence.length) fence = ""; continue; }
    if (f) { fence = f; out.push(line); continue; }
    const mark = /^((?:\s*>)+)\s?\[!(\w+)\][-+]?\s*(.*)$/.exec(line);
    if (mark) { if (mark[3]) out.push(`${mark[1]} **${inline(mark[3]).replace(/\*\*/g, "")}**`, mark[1].trimEnd()); continue; }
    out.push(inline(line));
  }
  const body = out.join("\n").trim();
  return title.trim() ? `# ${title.trim()}\n\n${body}\n` : `${body}\n`;
}
/** Everything in a line except `code` and $formulas$ (the same rule as our own view), which wait aside meanwhile. */
function inline(line: string): string {
  const kept: string[] = [];
  return line.replace(/[\uE000\uE001]/g, "").replace(/`+[^`]*`+|\$\$[^$]*\$\$|\$[^\s$](?:[^$\n]*[^\s$])?\$(?!\d)/g, (x) => `\uE000${kept.push(x) - 1}\uE001`)
    .replace(/\[\[([^[\]|\n]{1,200})(?:\|([^[\]\n]{1,200}))?\]\]/g, (_, a: string, b?: string) => (b ?? a).trim())
    .replace(/\{\{c\d+::([^{}]{1,2000}?)(?:::[^{}]{0,500})?\}\}/g, "$1")
    .replace(/\uE000(\d+)\uE001/g, (_, n: string) => kept[Number(n)] ?? "");
}

export async function copyForNotion(title: string, md: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(forNotion(title, md)); return true; } catch { return false; }
}
