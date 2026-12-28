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
  /** The id the short name alone gives, when the course list gave a better one: still listened to, never posted to. */
  altKey?: string;
  /** The code behind courseKey (from the short name, the university's course list, or set by the user). */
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
  /** Nostr public key of the member who created it; only they can open or close it to the course, or take members out. */
  owner?: string;
  /** Since when the current key is in use (unix seconds), the keys before it (old messages still open), and who was taken out. */
  keyAt?: number;
  oldKeys?: string[];
  removed?: string[];
  /** The group moved to a new key and this member did not get it: a new invite link is needed. */
  lost?: boolean;
}

/** A group's signed message as it came from its author, so any member can give it back to relays that lost it. */
export interface GroupEvent { id: string; groupId: string; at: number; event: import("nostr-tools").Event }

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
  /** Days it was cancelled, yyyy-mm-dd: crossed out on the calendar, and free time everywhere else. */
  off?: string[];
  /** What is different on one day only, by yyyy-mm-dd: another teacher, room or hour. The rest of the semester stays. */
  changes?: Record<string, ClassChange>;
  updatedAt: number;
  deleted?: boolean; // kept as a marker so a cloud backup does not bring it back
}

export interface ClassChange { what: "sub" | "room" | "time"; location?: string; start?: string; end?: string; note?: string }
const isoDay = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
export type ClassToday = ClassSlot & { cancelled?: boolean; change?: ClassChange };
/** The class as it is on `day`: its room and hours that day, or cancelled. Null when it has nothing to do with the day. */
export function classOn(c: ClassSlot, day: Date): ClassToday | null {
  if (c.deleted || c.day !== day.getDay() || !classInWeek({ ...c, off: undefined }, day)) return null;
  const k = isoDay(day), x = c.changes?.[k];
  return { ...c, ...(x?.start && x.end ? { start: x.start, end: x.end } : {}), location: x?.location ?? c.location, change: x, cancelled: c.off?.includes(k) || undefined };
}

/** Whether a weekly class takes place on `day` (always, unless it has teaching dates). A timetable class with no last day never runs past 16 weeks. */
export function classInWeek(c: Pick<ClassSlot, "from" | "until" | "off"> & { source?: string; updatedAt?: number }, day: Date): boolean {
  const iso = isoDay(day);
  if (c.source === "timetable" && !c.until && +day - (c.from ? +new Date(c.from) : c.updatedAt ?? 0) > 112 * 864e5) return false;
  if (c.off?.includes(iso)) return false;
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

/** Devices of one person (src/sync/): this device's name and settings, what waits to go up, and the clock of each synced record. Never in a backup. */
export interface SyncMetaRow { key: string; value: unknown }
export interface SyncOutboxRow { id?: number; domain: string; entityId?: string; dirtyAt: number; retryCount: number; lastError?: string }
export interface SyncRow {
  /** The shard it is in, and `<table>:<id>`. */ d: string; id: string;
  /** Its clock (sync/hlc.ts), and what it said then. */ hlc: string; hash: string;
  /** Its clock when this device and the cloud last agreed, and what is worth remembering from then. */ base?: string; keep?: unknown;
  deletedAt?: number; deletedHlc?: string;
  /** 1: not in the cloud yet. */ dirty: 0 | 1;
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
  events!: Table<GroupEvent, string>;
  myFiles!: Table<import("../notes/myFiles").MyFile, string>;
  notebooks!: Table<import("../notes/books").Notebook, string>;
  pdfDrafts!: Table<import("../pdf-studio/store").Draft, string>;
  pdfParts!: Table<import("../pdf-studio/store").Part, string>;
  algoFeedback!: Table<import("../algorithms/feedback").Feedback, string>;
  reviewLogs!: Table<import("../flashcards/fsrs").ReviewLog, string>;
  degrees!: Table<import("../grades/degrees").DegreeTrack, string>;
  syncMeta!: Table<SyncMetaRow, string>;
  syncOutbox!: Table<SyncOutboxRow, number>;
  syncRows!: Table<SyncRow, [string, string]>;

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
    // v12: signed group messages (social/groupSync.ts). New table only, and not part of a backup.
    this.version(12).stores({ events: "id, groupId" });
    // v13: what the student corrected (algorithms/feedback.ts) and every flashcard answer. New tables only.
    this.version(13).stores({ algoFeedback: "id, task, at", reviewLogs: "id, cardId, at" });
    // v14: PDFs being written on (pdf-studio/store.ts): marks not yet in the file, and the clean pages under them. New tables only.
    this.version(14).stores({ pdfDrafts: "id", pdfParts: "id, file" });
    // v15: notebooks (notes/books.ts). A new table and an index; no note or file is rewritten: one with no notebook belongs to its course's own.
    this.version(15).stores({ notebooks: "id, courseId, updatedAt", notes: "id, courseId, updatedAt, notebookId", myFiles: "id, courseId, addedAt, path, notebookId" });
    // v16: several devices (src/sync/). New tables only: the clocks are kept beside the records, so nothing of the student's is rewritten.
    this.version(16).stores({ syncMeta: "key", syncOutbox: "++id, [domain+entityId], dirtyAt", syncRows: "[d+id], d, dirty" });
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
export const isDeviceLocalKey = (k: string) => /^(vault\.|cloud\.|onedrive\.|votes\.parked\.|vote\.|remind\.sent\.|backup\.|pair\.|gsync\.|remind\.(ext|watch|phone)$|push\.|report\.|moderation\.(event|showHidden)|admin\.|staff\.contacts\.|staff\.ws\.|miluim\.|moodle\.changes$|moodle\.seen\.|reviews\.|mail\.|gboard\.|gtalk\.|campus\.)/.test(k);

/** Version of the backup format; a backup from a newer app is refused instead of half-applied. */
export const DB_VERSION = 11;

type TombTable = "accounts" | "groups" | "courses" | "flashcards";
/* Deletions travel as tombstones (kv "deleted.<table>" = id → time), merged by union, so a
 * disconnected institution or a left group does not come back from another device's backup. */
export const TOMB = (table: TombTable) => `deleted.${table}`;
export async function addTombstone(table: TombTable, id: string, at = Date.now()) {
  const cur = await getKV<Record<string, number>>(TOMB(table), {});
  await setKV(TOMB(table), { ...cur, [id]: at });
}
export async function tombstones(table: TombTable) { return getKV<Record<string, number>>(TOMB(table), {}); }

/** Language, theme and density as last chosen on any device (cloud/look.ts). */
export const LOOK_KEY = "settings.look";
export type LookRow = Record<string, { v: string | null; at: number }>;
/** Course colors, and when each was chosen (kept apart, so older versions still read the colors). */
export const COLORS_KEY = "courses.colors", COLORS_AT = "courses.colorsAt";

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
