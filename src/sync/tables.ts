/**
 * What is synced, and into which shard: for every table, when a row was changed, which of its fields belong to this
 * device only, and what to do when it changed on two devices. Whatever is not here never leaves the device.
 */
import type { Table } from "dexie";
import { isDeviceLocalKey, type Account, type Assignment, type Course, type Discussion, type Flashcard, type Grade, type Group, type HavrutaDB, type KV, type Post } from "../db/db";
import { isGradeKey, mergeAccount } from "../db/snapshot";
import { mergeDegree } from "../grades/mergeDegree";
import { mergeGroup } from "../social/groups";
import { keepCard, keepNote } from "./merge";
import type { Note } from "../notes/notes";

export interface Ctx { /** When each course was last read from Moodle here. */ read: Map<string, number>; /** Institutions only the extension can read: their calendar and announcements travel too. */ viaExt: Set<string> }
/* eslint-disable @typescript-eslint/no-explicit-any -- each entry knows its own row */
export interface Spec {
  t: string;
  id?: (r: any) => string;
  /** false: this row stays here. */ take?: (r: any, c: Ctx) => boolean;
  /** When it was last changed, in ms; 0 = the row doesn't say. */ at: (r: any, c: Ctx) => number;
  /** The row without what each device decides for itself: a change only there is no change. */ clean?: (r: any) => unknown;
  /** Theirs arrives where there is one already. */ join?: (mine: any, theirs: any) => any;
  /** The join may say more than either side did, so it goes back up. */ back?: true;
  /** A row that is missing here wasn't deleted (old ones are swept, or read again). */ forget?: true;
  keep?: (r: any) => unknown;
}
const less = (...keys: string[]) => (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));
const upd = (r: { updatedAt?: number }) => r.updatedAt ?? 0;
const accountOf = (courseId: string) => courseId.slice(0, courseId.lastIndexOf(":"));
const ofCourse = (r: { courseId: string }, c: Ctx) => c.read.get(r.courseId) ?? 0;

const accounts: Spec = { t: "accounts", at: (a: Account) => a.createdAt, clean: (a: Account) => (a.authMode === "extension-session" ? a : less("status", "partial", "lastSyncOk", "tokenRef", "authMode")(a as never)), join: mergeAccount };
const courses: Spec = { t: "courses", at: (c: Course) => c.lastSync, clean: less("lastSync"), join: (m: Course, x: Course) => mergeDegree(m, x) };
const sections: Spec = { t: "sections", at: ofCourse }, assignments: Spec = { t: "assignments", at: (a: Assignment, c) => ofCourse(a, c) };
const viaExt = (r: { courseId: string }, c: Ctx) => c.viaExt.has(accountOf(r.courseId));
const posts: Spec = {
  t: "posts", at: (p: Post) => p.createdAt * 1000, take: (p: Post) => !p.pending, clean: less("upvotes", "voters", "votedByMe", "pollVotes", "staffVerifications", "pending", "hidden"), forget: true,
  join: (m: Post, x: Post) => ({ ...x, ...(m.upvotes > x.upvotes ? { upvotes: m.upvotes, voters: m.voters } : {}), votedByMe: m.votedByMe || x.votedByMe, pollVotes: { ...x.pollVotes, ...m.pollVotes }, hidden: m.hidden ?? x.hidden }),
};
/** Staff data never travels, whatever name it gets: only these screens' own rules decide about the rest (isDeviceLocalKey). */
const local = (k: string) => isDeviceLocalKey(k) || /^(staff\.|roster\.|deleted\.|sync\.)/.test(k);
const kv = (take: (k: string) => boolean): Spec => ({ t: "kv", id: (r: KV) => r.key, at: upd, take: (r: KV) => !local(r.key) && take(r.key), clean: (r: KV) => ({ value: r.value }) });

export const SHARDS: Record<string, Spec[]> = {
  settings: [kv((k) => !isGradeKey(k)), { t: "algoFeedback", at: (f: { at: number }) => f.at, forget: true }],
  courses: [accounts, courses, sections, assignments, { t: "degrees", at: upd }, { t: "deadlines", at: ofCourse, take: viaExt },
    { t: "discussions", at: ofCourse, take: viaExt, clean: less("read"), join: (m: Discussion, x: Discussion) => ({ ...x, read: m.read || x.read }) }],
  // Days of missed classes show when someone was in reserve duty: they stay here (see snapshot.ts).
  tasks: [{ t: "plannerItems", at: upd, take: (r: { id: string }) => !r.id.startsWith("catchup:") }, { t: "studyBlocks", at: upd }, { t: "studySessions", at: upd }],
  grades: [{ t: "grades", at: ofCourse, clean: less("isNew"), join: (m: Grade, x: Grade) => ({ ...x, isNew: x.raw != null && m.raw !== x.raw ? true : m.isNew ?? false }) }, kv(isGradeKey)],
  timetable: [{ t: "classes", at: upd }],
  // The answers come first: a card's place is counted from them.
  flashcards: [{ t: "reviewLogs", at: (l: { at: number }) => l.at }, { t: "flashcards", at: upd, keep: (c: Flashcard) => keepCard(c) }],
  notebooks: [{ t: "notebooks", at: upd }],
  social: [{ t: "groups", at: (g: Group) => g.joinedAt ?? g.createdAt, join: mergeGroup, back: true }, posts],
};
export const NOTE: Spec = { t: "notes", at: upd, keep: (n: Note) => keepNote(n) };
export const VAULT = "vault", LIVE = "live_context", FILES = "files", NOTES = "notes/";
export const isNoteShard = (d: string) => d.startsWith(NOTES);
/** In the order they are brought: the keys first, so an institution that arrives finds its own. */
export const ORDER = [VAULT, "settings", "courses", "grades", "tasks", "timetable", "flashcards", "notebooks", "social", LIVE, FILES];
export const specsOf = (d: string): Spec[] => (isNoteShard(d) ? [NOTE] : SHARDS[d] ?? []);
/** Which shards a table is in. */
export function shardsOf(table: string): string[] { return table === "myFiles" ? [FILES] : Object.keys(SHARDS).filter((d) => SHARDS[d].some((s) => s.t === table)); }
export const tableOf = (db: HavrutaDB, s: Spec) => db.table(s.t) as Table<any, string>;
