import { mergeDegree } from "../grades/mergeDegree";
import Dexie, { type Table } from "dexie";
import { dbName } from "../demo/mode";

/** Every Moodle-derived row is namespaced by accountId = `${institutionId}:${userId}`. */
export interface Account {
  id: string; // `${institutionId}:${userId}`
  institutionId: string;
  userId: number;
  fullname: string;
  siteUrl: string;
  /** Token is stored encrypted (vault blob), never in plain text. */
  tokenRef: string;
  createdAt: number;
  /** "expired": Moodle rejected the token; local data is kept until the user reconnects. */
  status?: "ok" | "expired";
  /** Set when this site gives no token: read through the browser's own login by the extension (moodle/sessionAdapter.ts). No tokenRef then. */
  authMode?: "extension-session";
  /** Parts that failed on the last sync (roles, assignments, calendar, grades), shown to the user. */
  partial?: string[];
  lastSyncOk?: number;
}

export interface Course {
  id: string; // `${accountId}:${moodleId}`
  accountId: string;
  moodleId: number;
  shortname: string;
  fullname: string;
  /** Deterministic SHA-256 course hash (institution + shortname + semester) used as the social room id. */
  courseHash: string;
  /** Same for every semester of the course: SHA-256 of institution + course code without the semester. */
  courseKey?: string;
  /** The code behind courseKey (from the short name, or set by the user). */
  courseCode?: string;
  category?: string;
  /** My role in this course, detected from Moodle. */
  role?: "staff" | "student" | "unknown";
  roleNames?: string[];
  /** e.g. "2026A": what the student chose, else what was worked out (courses/semesterOf.ts). */
  semester?: string;
  /** What was worked out, kept when the student chose another. */
  autoSemester?: string;
  /** Degree track (grades/degrees.ts). Missing = the first degree. `degreeAt`: when it was chosen, so the newest choice wins between devices. */
  degreeId?: string;
  degreeAt?: number;
  lastSync: number;
}

/** A forum discussion or a staff announcement, as last seen on Moodle. `read` is kept on this device only. */
export interface Discussion {
  id: string; // `${courseId}:${discussionId}`
  courseId: string;
  forumId: number;
  forumName: string;
  kind: "announcement" | "forum";
  discussionId: number;
  subject: string;
  /** Moodle's HTML, shown only through the safe renderer (never as raw HTML). */
  message: string;
  author: string;
  created: number; // unix seconds
  modified: number;
  replies: number;
  pinned?: boolean;
  read?: boolean;
}

export interface CourseSection {
  id: string; // `${courseId}:${sectionId}`
  courseId: string;
  name: string;
  summary: string;
  /** Hidden from students in Moodle (only staff get such sections). */
  hidden?: boolean;
  modules: { id: number; name: string; modname: string; url?: string; description?: string; hidden?: boolean; unlisted?: boolean; restriction?: string; files?: { filename: string; fileurl: string; mimetype?: string; filepath?: string; size?: number }[] }[];
}

export interface Assignment {
  id: string; // `${courseId}:${assignId}`
  courseId: string;
  assignId: number;
  cmid: number;
  name: string;
  intro: string;
  duedate: number; // unix seconds, 0 = none
  submissionStatus?: string;
}

export type PostKind = "summary" | "question" | "answer" | "solution" | "discussion" | "past_exam";

export interface Attachment {
  name: string; url: string; size?: number;
  /** Group posts only: the file in the cloud is encrypted, and this is its key (see social/sealedFile). */
  sealed?: { k: string; iv: string; sha256: string };
}

export interface Post {
  id: string; // nostr event id or local uuid
  courseHash: string;
  kind: PostKind;
  author: string; // pubkey hex
  authorName?: string;
  title?: string;
  body: string;
  tags: string[]; // syllabus unit / assignment anchors
  createdAt: number; // unix seconds
  upvotes: number;
  votedByMe?: boolean;
  /** Pubkeys that upvoted: one vote per person, and my own vote is not counted twice when the relay echoes it. */
  voters?: string[];
  /** Set on replies: the question or post this answers. */
  parentId?: string;
  /** Files shared through the author's cloud (view links). */
  attachments?: Attachment[];
  hidden?: boolean; // client-side moderation
  pending?: boolean; // waiting in outbox
  groupId?: string;
  /** Cross-semester course id, when the author's app sent one (see crypto/hash courseKey). */
  courseKey?: string;
  /** Signed claim "I am teaching staff in this course" + Moodle full name. Readers verify it against their own participant list. */
  staffClaim?: string;
  /** Staff who marked this post as a verified answer: pubkey -> claimed Moodle name. */
  staffVerifications?: Record<string, string>;
  /** Set on past exams and reconstructions. */
  exam?: import("../social/exams").ExamMeta;
  /** Set on a reply about one question of a past exam. */
  questionNo?: number;
  /** A poll attached to the post, and each voter's latest vote. */
  poll?: import("../social/polls").PollMeta;
  pollVotes?: import("../social/polls").PollVotes;
}

export interface Group {
  id: string;
  name: string;
  courseHash: string;
  /** base64 AES-GCM raw key shared via invite link fragment */
  key: string;
  createdAt: number;
  /** When this device joined (or re-joined); compared with a "left the group" tombstone. */
  joinedAt?: number;
  /** A room for two on one assignment (Moodle's assignment id); shown inside that assignment, not in the groups list. */
  pair?: { a: number };
  /** Announced to everyone in the course (see social/openGroups.ts). Absent = private, invite link only. */
  open?: boolean;
  /** Nostr public key of the member who created it; only they can open or close it to the course. */
  owner?: string;
}

export interface OutboxItem {
  id?: number;
  kind: "nostr-publish" | "cloud-backup";
  payload: unknown;
  createdAt: number;
  attempts: number;
  lastError?: string;
  /** Not retried before this time (ms); grows with each failure. */
  nextAt?: number;
}

/** Anything with a due time from the Moodle calendar: quizzes, forums, workshops, assignments… */
export interface Deadline {
  id: string; // `${accountId}:event:${eventId}`
  courseId: string;
  name: string;
  due: number; // unix seconds
  modulename?: string; // assign, quiz, forum…
  instance?: number;
  url?: string;
}

/** One row of the Moodle grade report (gradereport_user_get_grade_items). Sensitive: device and encrypted backup only. */
export interface Grade {
  id: string; // `${courseId}:${itemId}`
  courseId: string;
  itemId: number;
  name: string;
  itemtype: string; // course | category | mod | manual
  itemmodule?: string;
  iteminstance?: number;
  categoryid?: number;
  cmid?: number;
  weight?: number; // weightraw, share of the parent category (0..1)
  /** Moodle left this grade out of the average itself ("drop the lowest"). */
  moodleDropped?: boolean;
  raw?: number | null; // graderaw
  min: number;
  max: number;
  formatted?: string;
  percentage?: string;
  feedback?: string;
  graded?: number; // unix seconds
  average?: string;
  rank?: number;
  numusers?: number;
  hidden?: boolean;
  /** When this grade first appeared or changed; cleared once seen. */
  isNew?: boolean;
}

/** A weekly class in the timetable (lecture, tutorial…). Typed by the student or imported from an .ics file. */
export interface ClassSlot {
  id: string;
  courseId?: string; // a Moodle course, when matched
  title: string;
  day: number; // 0 = Sunday … 6 = Saturday
  start: string; // "HH:MM"
  end: string;
  kind: "lecture" | "tutorial" | "lab" | "other";
  location?: string;
  source: "manual" | "ics" | "timetable";
  /** Teaching weeks, yyyy-mm-dd (timetable imports): not shown outside them. */
  from?: string;
  until?: string;
  /** Where a timetable class's dates came from (schedule/semesterDates.ts). */
  bound?: "user" | "catalog" | "exams" | "default";
  who?: string;
  updatedAt: number;
  deleted?: boolean; // kept as a marker so a cloud backup does not bring it back
}

/** Whether a weekly class takes place on `day` (always, unless it has teaching dates). A timetable class with no last day never runs past 16 weeks. */
export function classInWeek(c: Pick<ClassSlot, "from" | "until"> & { source?: string; updatedAt?: number }, day: Date): boolean {
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  if (c.source === "timetable" && !c.until && +day - (c.from ? +new Date(c.from) : c.updatedAt ?? 0) > 112 * 864e5) return false;
  return (!c.from || iso >= c.from) && (!c.until || iso <= c.until);
}

/** An assignment Moodle does not know about (course website, Git, lab report…), typed by the student. */
export type PortalSource = "webcourse" | "webwork" | "tau-portal" | "huji-portal" | "bgu-portal" | "haifa-portal";
export interface PlannerItem {
  id: string;
  title: string;
  courseId?: string;
  url?: string;          // where to hand it in, https only
  due: number;           // unix seconds, like Moodle dates
  hours?: number;        // the student's estimate of the work left
  checklist: { id: string; text: string; done: boolean }[];
  /** "review": handed in / waiting for a check (the task board's third column). */
  status: "todo" | "doing" | "review" | "done";
  /** Free tags for grouping cards on the task board (lower case, no "#"). */
  tags?: string[];
  updatedAt: number;
  deleted?: boolean;     // kept as a marker so a cloud backup does not bring it back
  /** What it is. Items made before v9 have none and count as homework. */
  kind?: "homework" | "task" | "meeting" | "exam";
  /** For timed items: `due` is the start, this the end (unix seconds). */
  endAt?: number;
  allDay?: boolean;
  notes?: string;
  /** Remind this many minutes before (instead of the general reminder times). */
  remindMin?: number;
  /** Made by "import to calendar" in the timetable: replaced as a whole on the next import. */
  source?: "timetable" | PortalSource;
  /** The task's own id in the system it came from (source other than "timetable"). */
  externalId?: string;
  /** What that system last said, so a date the student moved is not moved back. `off`: removed by disconnecting, not by the student. */
  portal?: { due: number; title: string; off?: boolean };
}

/** A planned study session on the calendar. */
export interface StudyBlock {
  id: string;
  start: number;         // epoch ms
  end: number;
  title: string;
  taskId?: string;       // the DueItem id it prepares for
  courseId?: string;
  updatedAt: number;
  deleted?: boolean;
}

/** Time actually studied with the focus timer. Stays on this device and in the user's own backup. */
export interface StudySession {
  id: string;
  start: number;         // epoch ms
  minutes: number;
  courseId?: string;
  blockId?: string;
  updatedAt: number;
}

/** A course file read on this device for search and study (text only; the file itself is not kept). */
export interface StudyDoc {
  id: string; courseId: string; title: string; kind: "pdf" | "pptx" | "docx" | "text";
  pages: number; emptyPages: number; chars: number; visualHebrew: boolean; fixedHebrew: boolean;
  source: "moodle" | "upload"; addedAt: number;
}
export type { Chunk as StudyChunk } from "../study/search";
export type { Card as Flashcard } from "../study/srs";

export interface KV {
  key: string;
  value: unknown;
  updatedAt: number;
}

export class HavrutaDB extends Dexie {
  accounts!: Table<Account, string>;
  courses!: Table<Course, string>;
  sections!: Table<CourseSection, string>;
  assignments!: Table<Assignment, string>;
  posts!: Table<Post, string>;
  groups!: Table<Group, string>;
  outbox!: Table<OutboxItem, number>;
  kv!: Table<KV, string>;
  deadlines!: Table<Deadline, string>;
  grades!: Table<Grade, string>;
  classes!: Table<ClassSlot, string>;
  studyDocs!: Table<StudyDoc, string>;
  studyChunks!: Table<import("../study/search").Chunk, string>;
  flashcards!: Table<import("../study/srs").Card, string>;
  plannerItems!: Table<PlannerItem, string>;
  studyBlocks!: Table<StudyBlock, string>;
  studySessions!: Table<StudySession, string>;
  notes!: Table<import("../notes/notes").Note, string>;
  discussions!: Table<Discussion, string>;
  myFiles!: Table<import("../notes/myFiles").MyFile, string>;
  degrees!: Table<import("../grades/degrees").DegreeTrack, string>;

  constructor(name = "havruta") {
    super(name);
    this.version(1).stores({
      accounts: "id, institutionId",
      courses: "id, accountId, courseHash",
      sections: "id, courseId",
      assignments: "id, courseId, duedate",
      posts: "id, courseHash, groupId, createdAt, kind",
      groups: "id, courseHash",
      outbox: "++id, kind, createdAt",
      kv: "key",
    });
    this.version(2).stores({ deadlines: "id, courseId, due" });
    this.version(3).stores({ grades: "id, courseId" });
    this.version(4).stores({ classes: "id, courseId, day" });
    // New tables only: nothing existing changes.
    this.version(5).stores({ studyDocs: "id, courseId", studyChunks: "id, docId, courseId", flashcards: "id, courseId, due" });
    // Adds an index only: existing posts stay as they are and get their courseKey on the next sync.
    this.version(6).stores({ posts: "id, courseHash, courseKey, groupId, createdAt, kind" });
    // New tables only: external assignments and planned study sessions.
    this.version(7).stores({ plannerItems: "id, due, courseId", studyBlocks: "id, start", studySessions: "id, start, courseId" });
    // New table only: the course notebook.
    this.version(8).stores({ notes: "id, courseId, updatedAt" });
    // v9: course announcements and forum discussions (a cache of Moodle, re-fetched on sync; not in backups).
    this.version(9).stores({ discussions: "id, courseId, modified" });
    // v10: "My notes" files brought from notes apps (blobs, device only; not in backups).
    this.version(10).stores({ myFiles: "id, courseId, addedAt, path" });
    // v11: degree tracks. New table only: courses without a degree belong to the first one.
    this.version(11).stores({ degrees: "id, sortOrder" });
  }
}

/** In demo mode the app opens a separate database, so the real one is never read or written. */
export const db = new HavrutaDB(dbName());

export async function getKV<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setKV(key: string, value: unknown) {
  await db.kv.put({ key, value, updatedAt: Date.now() });
}

/**
 * Keys that belong to this device only and never go into a backup:
 * the vault (travels separately, and only if the user allows it), cloud handles/tokens, usage counters.
 */
export const isDeviceLocalKey = (k: string) => /^(vault\.|cloud\.|onedrive\.|votes\.parked\.|vote\.|remind\.sent\.|backup\.|pair\.|report\.|moderation\.(event|showHidden)|admin\.|staff\.contacts\.|staff\.ws\.|miluim\.|moodle\.changes$|moodle\.seen\.|reviews\.|gboard\.|campus\.)/.test(k);

/** Current Dexie schema version; a backup from a newer app is refused instead of half-applied. */
export const DB_VERSION = 11;

/* Deletions travel as tombstones (kv "deleted.<table>" = id → time), merged by union, so a
 * disconnected institution or a left group does not come back from another device's backup. */
const TOMB = (table: "accounts" | "groups" | "courses") => `deleted.${table}`;
export async function addTombstone(table: "accounts" | "groups" | "courses", id: string, at = Date.now()) {
  const cur = await getKV<Record<string, number>>(TOMB(table), {});
  await setKV(TOMB(table), { ...cur, [id]: at });
}
async function tombstones(table: "accounts" | "groups" | "courses") { return getKV<Record<string, number>>(TOMB(table), {}); }

/** Stable JSON (sorted keys) so the integrity hash does not depend on key order. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
export async function snapshotHash(s: object): Promise<string> {
  const { sha256: _omit, ...rest } = s as { sha256?: string };
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stable(rest)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Throws BACKUP_CORRUPT (shape or hash) or BACKUP_NEWER (made by a newer schema). Touches nothing. */
export async function validateSnapshot(s: unknown): Promise<Snapshot> {
  const x = s as Partial<Snapshot> | null;
  const arrays = ["accounts", "courses", "sections", "assignments", "posts", "groups", "kv"] as const;
  if (!x || typeof x !== "object" || arrays.some((k) => !Array.isArray(x[k]))) throw new Error("BACKUP_CORRUPT");
  if (typeof x.schema === "number" && x.schema > DB_VERSION) throw new Error("BACKUP_NEWER");
  if (x.sha256 && (await snapshotHash(x)) !== x.sha256) throw new Error("BACKUP_CORRUPT");
  return x as Snapshot;
}

/** Export everything except secrets and device-local state. */
/** Grades and what the user typed about them (credits, manual finals) are never written in plain text. */
/** Sealed in backups (never plain text): grades and private notes such as personal deadline extensions. */
export const isGradeKey = (k: string) => k.startsWith("grades.") || k.startsWith("private.");

export async function exportSnapshot() {
  const [accounts, courses, sections, assignments, posts, groups, allKv, grades, classes, flashcards, plannerItems, studyBlocks, studySessions, notes, degrees] = await Promise.all([
    db.accounts.toArray(), db.courses.toArray(), db.sections.toArray(), db.assignments.toArray(),
    db.posts.toArray(), db.groups.toArray(), db.kv.toArray(), db.grades.toArray(), db.classes.toArray(), db.flashcards.toArray(),
    // Catch-up tasks carry the dates of missed classes, which show when someone was in reserve duty: device only, like the dossier.
    db.plannerItems.filter((p) => !p.id.startsWith("catchup:")).toArray(), db.studyBlocks.toArray(), db.studySessions.toArray(), db.notes.toArray(), db.degrees.toArray(),
  ]);
  const kv = allKv.filter((r) => !isDeviceLocalKey(r.key) && !isGradeKey(r.key));
  const gradeKv = allKv.filter((r) => isGradeKey(r.key));
  const { vault } = await import("../crypto/vault");
  // Encrypted with the vault key; left out entirely when the vault is locked.
  const sealedGrades = vault.isUnlocked() && (grades.length || gradeKv.length) ? await vault.sealJSON({ grades, kv: gradeKv }) : undefined;
  const snap = { v: 1, schema: DB_VERSION, exportedAt: Date.now(), accounts, courses, sections, assignments, posts, groups, kv, classes, flashcards, plannerItems, studyBlocks, studySessions, notes, degrees, sealedGrades, sha256: "" as string | undefined };
  snap.sha256 = await snapshotHash(snap);
  return snap;
}

export type Snapshot = Awaited<ReturnType<typeof exportSnapshot>>;

/** Field-level last-writer-wins merge on import (by updatedAt for kv, by id otherwise). */
/** Moodle courses whose institution is no longer connected here (left over from an old backup): remove them. */
export async function dropOrphanCourses(): Promise<number> {
  const accounts = new Set((await db.accounts.toArray()).map((a) => a.id));
  const orphans = (await db.courses.toArray()).filter((c) => c.accountId !== "local" && !accounts.has(c.accountId)).map((c) => c.id);
  if (!orphans.length) return 0;
  await db.transaction("rw", [db.courses, db.sections, db.assignments, db.deadlines, db.grades, db.discussions], async () => {
    for (const t of [db.sections, db.assignments, db.deadlines, db.grades, db.discussions]) await t.where("courseId").anyOf(orphans).delete();
    await db.courses.bulkDelete(orphans);
  });
  return orphans.length;
}

/** Course settings of two devices, course by course: the newest change of each wins. Entries without a date follow the newer list. */
export function mergeCoursePrefs<T extends { at?: number }>(older: Record<string, T>, newer: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = { ...newer };
  for (const [id, p] of Object.entries(older)) if (p?.at && p.at > (newer[id]?.at ?? 0)) out[id] = p;
  return out;
}

export async function importSnapshot(raw: Snapshot) {
  const s = await validateSnapshot(raw);
  // Clock-skew guard: a row stamped more than a day ahead would win every merge forever.
  const future = Date.now() + 24 * 3600_000;
  const sane = <T extends { updatedAt: number }>(r: T) => r.updatedAt <= future;
  await db.transaction("rw", [db.accounts, db.courses, db.sections, db.assignments, db.posts, db.groups, db.kv, db.classes, db.flashcards, db.plannerItems, db.studyBlocks, db.studySessions, db.notes, db.degrees], async () => {
    // Tombstones first (union of both sides), so deleted rows are skipped below.
    const deleted: Record<string, Record<string, number>> = {};
    for (const table of ["accounts", "groups", "courses"] as const) {
      const remote = (s.kv.find((r) => r.key === TOMB(table))?.value ?? {}) as Record<string, number>;
      const merged = { ...remote, ...(await tombstones(table)) };
      for (const [id, at] of Object.entries(remote)) merged[id] = Math.max(at, merged[id] ?? 0);
      deleted[table] = merged;
      await db.kv.put({ key: TOMB(table), value: merged, updatedAt: Date.now() });
    }
    // Older backups have no timetable.
    for (const c of (s.classes ?? []).filter(sane)) {
      const cur = await db.classes.get(c.id);
      if (!cur || cur.updatedAt < c.updatedAt) await db.classes.put(c);
    }
    // Older backups have no flashcards. Newest review wins.
    for (const c of (s.flashcards ?? []).filter(sane)) {
      if (deleted.courses[c.courseId] >= c.updatedAt) continue; // its personal course was deleted
      const cur = await db.flashcards.get(c.id);
      if (!cur || cur.updatedAt < c.updatedAt) await db.flashcards.put(c);
    }
    // Older backups have no planner. Newest edit wins; a deletion is an edit (deleted: true).
    for (const it of (s.plannerItems ?? []).filter(sane)) {
      const cur = await db.plannerItems.get(it.id);
      if (!cur || cur.updatedAt < it.updatedAt) await db.plannerItems.put(it);
    }
    for (const b of (s.studyBlocks ?? []).filter(sane)) {
      const cur = await db.studyBlocks.get(b.id);
      if (!cur || cur.updatedAt < b.updatedAt) await db.studyBlocks.put(b);
    }
    // Older backups have no notes. Newest edit wins; deletion is an edit. Version lists are kept from the winner.
    for (const n of (s.notes ?? []).filter(sane)) {
      const cur = await db.notes.get(n.id);
      if (!cur || cur.updatedAt < n.updatedAt) await db.notes.put(n);
    }
    // Older backups have no degree tracks. Newest edit wins; a deletion is an edit.
    for (const d of (s.degrees ?? []).filter(sane)) {
      const cur = await db.degrees.get(d.id);
      if (!cur || cur.updatedAt < d.updatedAt) await db.degrees.put(d);
    }
    // Two devices may each have picked another active degree: the newest choice stays.
    const on = (await db.degrees.toArray()).filter((d) => d.isActive && !d.deleted).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const d of on.slice(1)) await db.degrees.update(d.id, { isActive: false });
    // Sessions are only ever added: union by id.
    const sessions = (s.studySessions ?? []).filter(sane), mine = await db.studySessions.bulkGet(sessions.map((x) => x.id));
    await db.studySessions.bulkPut(sessions.filter((_, i) => !mine[i]));
    // A deletion wins over rows created before it; connecting again (newer createdAt) wins over the deletion.
    await db.accounts.bulkPut(s.accounts.filter((a) => !(deleted.accounts[a.id] >= a.createdAt)));
    // Deleted personal courses stay deleted (a newer copy, synced after the deletion, wins).
    // ...and so do the courses of a disconnected institution, unless synced again after it.
    const goneAccount = (accountId: string, at: number) => deleted.accounts[accountId] >= at;
    const courses = s.courses.filter((c) => !(deleted.courses[c.id] >= c.lastSync) && !goneAccount(c.accountId, c.lastSync));
    const here = new Map((await db.courses.bulkGet(courses.map((c) => c.id))).flatMap((c) => (c ? [[c.id, c] as const] : [])));
    await db.courses.bulkPut(courses.map((c) => mergeDegree(here.get(c.id), c)));
    const kept = new Set(courses.map((c) => c.id));
    const isGone = (courseId: string) => !kept.has(courseId) && !!deleted.accounts[courseId.slice(0, courseId.lastIndexOf(":"))];
    await db.sections.bulkPut(s.sections.filter((x) => !isGone(x.courseId)));
    await db.assignments.bulkPut(s.assignments.filter((x) => !isGone(x.courseId)));
    const local = await db.posts.bulkGet(s.posts.map((p) => p.id));
    await db.posts.bulkPut(s.posts.map((p, i) => {
      const cur = local[i];
      return cur ? { ...p, upvotes: Math.max(cur.upvotes, p.upvotes), hidden: cur.hidden ?? p.hidden } : p;
    }));
    await db.groups.bulkPut(s.groups.filter((g) => !(deleted.groups[g.id] >= (g.joinedAt ?? g.createdAt))));
    for (const row of s.kv.filter(sane)) {
      if (isDeviceLocalKey(row.key) || isGradeKey(row.key) || row.key.startsWith("deleted.")) continue;
      const cur = await db.kv.get(row.key);
      if (cur && row.key === "courses.prefs") {
        const [a, b] = cur.updatedAt < row.updatedAt ? [cur, row] : [row, cur];
        await db.kv.put({ ...b, value: mergeCoursePrefs((a.value ?? {}) as Record<string, { at?: number }>, (b.value ?? {}) as Record<string, { at?: number }>) });
      } else if (!cur || cur.updatedAt < row.updatedAt) await db.kv.put(row);
    }
  });
  if (s.sealedGrades) {
    const { vault } = await import("../crypto/vault");
    const g = await vault.openJSON<{ grades: Grade[]; kv: KV[] }>(s.sealedGrades);
    if (!g) return; // made with another vault; this device keeps its own and re-reads Moodle
    await db.transaction("rw", [db.grades, db.kv], async () => {
      const have = await db.grades.bulkGet(g.grades.map((r) => r.id));
      await db.grades.bulkPut(g.grades.filter((_, i) => !have[i]).map((r) => ({ ...r, isNew: false })));
      for (const row of g.kv) {
        const cur = await db.kv.get(row.key);
        if (!cur || cur.updatedAt < row.updatedAt) await db.kv.put(row);
      }
    });
  }
}
