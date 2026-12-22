/**
 * "What changed on Moodle": compares what a sync just read with what was on the device before it.
 * A small fingerprint of the last read is kept per course on this device.
 * The list stays on this device (never in a backup) and never holds a grade value, only that one was posted.
 */
import { db, getKV, setKV, type Assignment, type CourseSection, type Deadline, type Discussion } from "../db/db";
import { findRecordings } from "./recordings";

export type ChangeKind = "file" | "recording" | "solution" | "assignment" | "deadline" | "description" | "grade" | "announcement" | "forum";
export interface Change {
  id: string;
  courseId: string;
  kind: ChangeKind;
  title: string;
  /** Section or folder name for files. */
  where?: string;
  /** Deadline shift, unix seconds (0 = no date). */
  from?: number;
  to?: number;
  href: string;
  at: number; // ms
  read?: boolean;
}
export const CHANGES_KEY = "moodle.changes";
const MAX = 300, KEEP_MS = 60 * 86_400_000;

const SOLUTION = /פתרו(?:ן|נות)|solution|(?:^|[_\s.-])sol(?:[_\s.-]|$)/i;
const base = (courseId: string) => `#/course/${encodeURIComponent(courseId)}`;
/** Text as the student reads it: tags and spacing changes alone don't count as an edit. */
export const plain = (html?: string) => (html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;|\u00a0/g, " ").replace(/\s+/g, " ").trim();

type Entry = { key: string; title: string; where: string; module: number };
function entries(sections: CourseSection[]): Entry[] {
  const out: Entry[] = [];
  for (const s of sections) for (const m of s.modules) {
    if (m.modname === "label" || m.hidden) continue;
    out.push({ key: `m:${m.id}`, title: m.name, where: s.name, module: m.id });
    // Files inside a folder count one by one (with their path: two subfolders can hold the same name).
    // Other activities are one item, whatever files Moodle lists under them.
    if (m.modname === "folder") for (const f of m.files ?? []) out.push({ key: `f:${m.id}:${f.filepath ?? "/"}${f.filename}`, title: f.filename, where: m.name, module: m.id });
  }
  return out;
}
export const sectionKeys = (sections: CourseSection[]) => [...new Set(entries(sections).map((e) => e.key))];

/**
 * What this device last saw, kept apart from the stored rows: a cloud backup can bring older or newer rows,
 * and neither may turn into false news. `null` = never read before, so this read is the starting point.
 */
const SEEN = "moodle.seen.";
/** New files, recordings and solutions. */
export function diffSections(courseId: string, seen: string[] | null, next: CourseSection[], at = Date.now()): Change[] {
  if (!seen) return [];
  const before = new Set(seen), got = new Set<string>();
  const fresh = entries(next).filter((e) => !before.has(e.key) && !got.has(e.key) && !!got.add(e.key));
  const newModules = new Set(fresh.filter((e) => e.key.startsWith("m:")).map((e) => e.module));
  const recs = new Set(findRecordings(next).map((r) => r.id));
  const kinds = new Map(next.flatMap((s) => s.modules.map((m) => [m.id, m.modname] as const)));
  return fresh
    // A new folder is one line, not one per file; assignments and forums are reported by their own checks.
    .filter((e) => !(e.key.startsWith("f:") && newModules.has(e.module)) && !["assign", "forum"].includes(kinds.get(e.module) ?? ""))
    .map((e) => {
      const kind: ChangeKind = SOLUTION.test(e.title) ? "solution" : recs.has(`m${e.module}`) && e.key.startsWith("m:") ? "recording" : "file";
      return { id: `${courseId}:${e.key}`, courseId, kind, title: e.title, where: e.where, at, href: `${base(courseId)}?tab=${kind === "recording" ? "recordings" : `materials&m=${e.module}`}` };
    });
}

type AssignLike = Pick<Assignment, "id" | "name" | "duedate" | "intro">;
export type SeenAssignments = Record<string, { d: number; i: string }>;
/** A short fingerprint of the instructions, enough to notice an edit. */
const print = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return `${s.length}.${h.toString(36)}`; };
export const assignmentPrints = (list: AssignLike[]): SeenAssignments => Object.fromEntries(list.map((a) => [a.id, { d: a.duedate || 0, i: print(plain(a.intro)) }]));

/** New assignments, moved deadlines and edited instructions. */
export function diffAssignments(courseId: string, seen: SeenAssignments | null, next: AssignLike[], at = Date.now()): Change[] {
  if (!seen) return [];
  const now = assignmentPrints(next), href = `${base(courseId)}?tab=assignments`;
  const out: Change[] = [];
  for (const a of next) {
    const p = seen[a.id], n = now[a.id];
    if (!p) { out.push({ id: `${a.id}:new`, courseId, kind: "assignment", title: a.name, to: a.duedate, at, href }); continue; }
    if (p.d !== n.d) out.push({ id: `${a.id}:due:${p.d}:${n.d}`, courseId, kind: "deadline", title: a.name, from: p.d, to: n.d, at, href });
    if (p.i !== n.i) out.push({ id: `${a.id}:intro:${n.i}`, courseId, kind: "description", title: a.name, at, href });
  }
  return out;
}

/** Quizzes and other dated activities that moved (assignments are covered above). */
export function diffEvents(prev: Deadline[], next: Deadline[], at = Date.now()): Change[] {
  const before = new Map(prev.map((d) => [d.id, d]));
  return next.flatMap((d): Change[] => {
    const p = before.get(d.id);
    return !p || d.modulename === "assign" || p.due === d.due ? [] : [{ id: `${d.id}:${p.due}:${d.due}`, courseId: d.courseId, kind: "deadline", title: d.name, from: p.due, to: d.due, at, href: "#/calendar" }];
  });
}

/** `newest`: when the latest discussion this device saw was written (0 = the forum was empty). */
export function diffDiscussions(newest: number | null, next: Discussion[], at = Date.now()): Change[] {
  if (newest === null) return [];
  return next.filter((d) => d.created > newest).map((d) => ({
    id: d.id, courseId: d.courseId, kind: d.kind, title: d.subject, at, href: `${base(d.courseId)}?tab=forums&d=${encodeURIComponent(d.id)}`,
  }));
}

async function step<T>(key: string, value: T, diff: (seen: T | null) => Change[]) {
  await recordChanges(diff(await getKV<T | null>(key, null)));
  await setKV(key, value);
}
export const trackSections = (courseId: string, next: CourseSection[]) => step(`${SEEN}sec.${courseId}`, sectionKeys(next), (seen) => diffSections(courseId, seen, next));
export const trackAssignments = (courseId: string, next: AssignLike[]) => step(`${SEEN}asg.${courseId}`, assignmentPrints(next), (seen) => diffAssignments(courseId, seen, next));
export async function trackDiscussions(courseId: string, forumId: number, next: Discussion[]) {
  const key = `${SEEN}frm.${courseId}.${forumId}`, seen = await getKV<number | null>(key, null);
  await recordChanges(diffDiscussions(seen, next));
  await setKV(key, Math.max(seen ?? 0, ...next.map((d) => d.created)));
}

export const gradeChange = (courseId: string, itemId: number, name: string, at = Date.now()): Change =>
  ({ id: `${courseId}:grade:${itemId}:${at}`, courseId, kind: "grade", title: name, at, href: `${base(courseId)}?tab=grades` });

/** Newest first, one row per change, limited in number and age. */
export function mergeChanges(list: Change[], add: Change[], now = Date.now()): Change[] {
  const have = new Set(list.map((c) => c.id)); // a row already listed keeps its time and its read mark
  return [...add.filter((c) => !have.has(c.id)), ...list].filter((c) => now - c.at < KEEP_MS).sort((a, b) => b.at - a.at).slice(0, MAX);
}

export const getChanges = () => getKV<Change[]>(CHANGES_KEY, []);
/** Read and write in one transaction: courses sync in parallel and must not overwrite each other. */
async function edit(fn: (list: Change[]) => Change[]) {
  await db.transaction("rw", db.kv, async () => {
    const row = await db.kv.get(CHANGES_KEY);
    await db.kv.put({ key: CHANGES_KEY, value: fn((row?.value as Change[]) ?? []), updatedAt: Date.now() });
  });
}
export async function recordChanges(add: Change[]) {
  if (!add.length) return;
  const staff = new Set((await db.courses.filter((c) => c.role === "staff").toArray()).map((c) => c.id));
  const news = add.filter((c) => !staff.has(c.courseId)); // in a course I teach, these are mostly my own edits
  if (news.length) await edit((l) => mergeChanges(l, news));
}
export const markChangesRead = (match: (c: Change) => boolean = () => true) => edit((l) => l.map((c) => (match(c) && !c.read ? { ...c, read: true } : c)));
/** Forget the news and the memory of a removed course (or of every course under a removed account's prefix). */
export async function dropCourseChanges(match: (courseId: string) => boolean) {
  await edit((l) => l.filter((c) => !match(c.courseId)));
  await db.kv.where("key").startsWith(SEEN).filter((r) => match(r.key.slice(SEEN.length + 4).replace(/^(.*:\d+)\.\d+$/, "$1"))).delete();
}
