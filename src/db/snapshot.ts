/**
 * The backup file: writing it, checking it, and merging one from another device. Its own module, so the first screen
 * does not wait for it.
 */
import type { SyllabusState } from "../notes/syllabus";
import { mergeDegree } from "../grades/mergeDegree";
import { mergeDated, mergeNote, mergeSyllabus, mergeTimes } from "./merge";
import { mergeGroup } from "../social/groups";
import { COLORS_AT, COLORS_KEY, db, DB_VERSION, getKV, isDeviceLocalKey, LOOK_KEY, setKV, TOMB, tombstones, type Account, type Deadline, type Discussion, type Grade, type KV, type LookRow } from "./db";

/** Stable JSON (sorted keys) so the integrity hash does not depend on key order. */
export function stable(v: unknown): string {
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
  const [accounts, courses, sections, assignments, posts, groups, allKv, grades, classes, flashcards, plannerItems, studyBlocks, studySessions, notes, degrees, feedback, reviewLogs, notebooks] = await Promise.all([
    db.accounts.toArray(), db.courses.toArray(), db.sections.toArray(), db.assignments.toArray(),
    db.posts.toArray(), db.groups.toArray(), db.kv.toArray(), db.grades.toArray(), db.classes.toArray(), db.flashcards.toArray(),
    // Catch-up tasks carry the dates of missed classes, which show when someone was in reserve duty: device only, like the dossier.
    db.plannerItems.filter((p) => !p.id.startsWith("catchup:")).toArray(), db.studyBlocks.toArray(), db.studySessions.toArray(), db.notes.toArray(), db.degrees.toArray(), db.algoFeedback.toArray(), db.reviewLogs.toArray(), db.notebooks.toArray(),
  ]);
  const kv = allKv.filter((r) => !isDeviceLocalKey(r.key) && !isGradeKey(r.key));
  const gradeKv = allKv.filter((r) => isGradeKey(r.key));
  const { vault } = await import("../crypto/vault");
  // Encrypted with the vault key; left out entirely when the vault is locked.
  const copies = await siteCopies(accounts);
  const sealedGrades = vault.isUnlocked() && (grades.length || gradeKv.length || copies.length || feedback.length) ? await vault.sealJSON({ grades, kv: gradeKv, copies, feedback }) : undefined;
  const snap = { v: 1, schema: DB_VERSION, exportedAt: Date.now(), accounts, courses, sections, assignments, posts, groups, kv, classes, flashcards, plannerItems, studyBlocks, studySessions, notes, notebooks, degrees, reviewLogs, sealedGrades, sha256: "" as string | undefined };
  snap.sha256 = await snapshotHash(snap);
  return snap;
}

/** What a backup says, apart from when it was made and how it was encrypted this time: the same words give the same mark. */
export async function contentMark(s: Awaited<ReturnType<typeof exportSnapshot>>): Promise<string> {
  const { vault } = await import("../crypto/vault");
  const inside = s.sealedGrades && vault.isUnlocked() ? await vault.openJSON<{ kv: KV[] }>(s.sealedGrades) : null;
  const words = (kv: KV[]) => kv.map((r) => ({ key: r.key, value: r.value })); // merging writes some of them again with the same words
  return snapshotHash({ ...s, exportedAt: 0, kv: words(s.kv), sealedGrades: inside ? { ...inside, kv: words(inside.kv) } : s.sealedGrades });
}

/**
 * Moodle sites that only the extension on the computer can read: their deadlines, grades and announcements travel in the sealed
 * part of the backup, so a phone shows them too. `at` is when the computer last read the site; the newest copy wins.
 */
type Feedback = import("../algorithms/feedback").Feedback;
interface SiteCopy { account: string; at: number; deadlines: Deadline[]; discussions: Discussion[]; /** Not in copies made before 0.12. */ grades?: Grade[] }
const copyKey = (account: string) => `cloud.copyAt.${account}`;
/** With the extension this device reads the site itself, and never takes a copy over it. */
const readsItself = () => typeof document !== "undefined" && !!document.documentElement?.dataset.havrutaExtension;
async function siteCopies(accounts: Account[]): Promise<SiteCopy[]> {
  return (await Promise.all(accounts.filter((a) => a.authMode === "extension-session").map(async (a) => {
    const at = readsItself() ? a.lastSyncOk ?? 0 : await getKV<number>(copyKey(a.id), 0), of = `${a.id}:`;
    return { account: a.id, at, deadlines: await db.deadlines.where("courseId").startsWith(of).toArray(), discussions: (await db.discussions.where("courseId").startsWith(of).toArray()).sort((x, y) => y.modified - x.modified).slice(0, 300), grades: await db.grades.where("courseId").startsWith(of).toArray() };
  }))).filter((c) => c.at > 0);
}
async function takeCopies(copies: SiteCopy[]) {
  if (readsItself()) return;
  for (const c of copies) await db.transaction("rw", [db.deadlines, db.discussions, db.grades, db.kv, db.accounts], async () => {
    if (!(await db.accounts.get(c.account)) || c.at <= (await getKV<number>(copyKey(c.account), 0))) return;
    const of = `${c.account}:`, mine = <T extends { courseId: string }>(rows: T[]) => rows.filter((r) => typeof r?.courseId === "string" && r.courseId.startsWith(of));
    const read = new Set((await db.discussions.where("courseId").startsWith(of).toArray()).filter((d) => d.read).map((d) => d.id));
    for (const t of [db.deadlines, db.discussions]) await t.where("courseId").startsWith(of).delete();
    await db.deadlines.bulkPut(mine(c.deadlines ?? []));
    await db.discussions.bulkPut(mine(c.discussions ?? []).map((d) => ({ ...d, read: d.read || read.has(d.id) })));
    if (c.grades?.length) {
      const had = new Map((await db.grades.where("courseId").startsWith(of).toArray()).map((g) => [g.id, g]));
      await db.grades.where("courseId").startsWith(of).delete();
      await db.grades.bulkPut(mine(c.grades).map((g) => { const p = had.get(g.id); return { ...g, isNew: had.size > 0 && g.raw != null && p?.raw !== g.raw ? true : p?.isNew ?? false }; }));
    }
    await setKV(copyKey(c.account), c.at);
  });
}

// The names in reminders/index.ts (not imported: this module stays small).
const OVERRIDES = "private.dueOverrides", OVERRIDES_GONE = "private.dueOverridesGone";
type Dated = Record<string, { updatedAt: number }>;

export type Snapshot = Awaited<ReturnType<typeof exportSnapshot>>;

/** Field-level last-writer-wins merge on import (by updatedAt for kv, by id otherwise). */

/** Course settings of two devices, course by course: the newest change of each wins. Entries without a date follow the newer list. */
export function mergeCoursePrefs<T extends { at?: number }>(older: Record<string, T>, newer: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = { ...newer };
  for (const [id, p] of Object.entries(older)) if (p?.at && p.at > (newer[id]?.at ?? 0)) out[id] = p;
  return out;
}

interface Timed { value: Record<string, string>; at: Record<string, number>; updatedAt: number }
/** Two devices' colors: for each course the later choice stays, also when it was "automatic". */
export function mergeColors(a: Timed, b: Timed): { value: Record<string, string>; at: Record<string, number> } {
  const [older, newer] = a.updatedAt <= b.updatedAt ? [a, b] : [b, a];
  const value: Record<string, string> = {}, at: Record<string, number> = {};
  for (const k of new Set([older, newer].flatMap((x) => [...Object.keys(x.value), ...Object.keys(x.at)]))) {
    const o = older.at[k] ?? 0, n = newer.at[k] ?? 0;
    // Colors from before times were kept: a color beats no color, else the later save.
    const from = o > n || (o === n && !(k in newer.value)) ? older : newer;
    if (k in from.value) value[k] = from.value[k];
    if (Math.max(o, n)) at[k] = Math.max(o, n);
  }
  return { value, at };
}

/**
 * The same Moodle connection on two devices. Whether the key still works, and what the last read missed, is about this
 * device's own key: the other device's "login ended" must not show here. A site read through the extension has no key of
 * its own on a phone, so there the later read counts.
 */
export function mergeAccount(mine: Account | undefined, theirs: Account): Account {
  if (!mine) {
    if (!theirs.tokenRef) return theirs;
    // Its courses came along but not its calendar: until this device reads Moodle itself, it must not look as if it had.
    const { lastSyncOk: _a, partial: _b, ...rest } = theirs;
    return rest;
  }
  const keep = mine.tokenRef || theirs.tokenRef ? !!mine.tokenRef : (mine.lastSyncOk ?? 0) > (theirs.lastSyncOk ?? 0);
  return { ...theirs, ...(keep ? { tokenRef: mine.tokenRef, authMode: mine.authMode, status: mine.status, partial: mine.partial, lastSyncOk: mine.lastSyncOk } : {}), createdAt: Math.max(mine.createdAt, theirs.createdAt) };
}

export async function importSnapshot(raw: Snapshot) {
  const s = await validateSnapshot(raw);
  // Clock-skew guard: a row stamped more than a day ahead would win every merge forever.
  const future = Date.now() + 24 * 3600_000;
  const sane = <T extends { updatedAt: number }>(r: T) => r.updatedAt <= future;
  await db.transaction("rw", [db.accounts, db.courses, db.sections, db.assignments, db.posts, db.groups, db.kv, db.classes, db.flashcards, db.plannerItems, db.studyBlocks, db.studySessions, db.notes, db.notebooks, db.degrees, db.reviewLogs], async () => {
    // Tombstones first (union of both sides), so deleted rows are skipped below.
    const deleted: Record<string, Record<string, number>> = {};
    for (const table of ["accounts", "groups", "courses", "flashcards"] as const) {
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
      if (deleted.flashcards[c.id] >= c.updatedAt) continue;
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
    // Older backups have no notes. Newest edit wins; deletion is an edit. The other text goes to the note's history.
    for (const n of (s.notes ?? []).filter(sane)) {
      const cur = await db.notes.get(n.id);
      const m = cur ? mergeNote(cur, n) : n;
      if (!cur || JSON.stringify(m) !== JSON.stringify(cur)) await db.notes.put(m);
    }
    // Older backups have no notebooks. Newest edit wins; a deletion is an edit.
    for (const b of (s.notebooks ?? []).filter(sane)) {
      const cur = await db.notebooks.get(b.id);
      if (!cur || cur.updatedAt < b.updatedAt) await db.notebooks.put(b);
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
    await db.reviewLogs.bulkPut((s.reviewLogs ?? []).filter((x) => x?.id && x.cardId)); // answers too
    // A deletion wins over rows created before it; connecting again (newer createdAt) wins over the deletion.
    const accounts = s.accounts.filter((a) => !(deleted.accounts[a.id] >= a.createdAt)), known = await db.accounts.bulkGet(accounts.map((a) => a.id));
    await db.accounts.bulkPut(accounts.map((a, i) => mergeAccount(known[i], a)));
    // Deleted personal courses stay deleted (a newer copy, synced after the deletion, wins).
    // ...and so do the courses of a disconnected institution, unless synced again after it.
    const goneAccount = (accountId: string, at: number) => deleted.accounts[accountId] >= at;
    const courses = s.courses.filter((c) => !(deleted.courses[c.id] >= c.lastSync) && !goneAccount(c.accountId, c.lastSync));
    const here = new Map((await db.courses.bulkGet(courses.map((c) => c.id))).flatMap((c) => (c ? [[c.id, c] as const] : [])));
    // Read from Moodle here after the other device did: what is here stays, and only what is missing is added.
    const fresher = new Set(courses.filter((c) => (here.get(c.id)?.lastSync ?? 0) > c.lastSync).map((c) => c.id));
    await db.courses.bulkPut(courses.map((c) => (fresher.has(c.id) ? mergeDegree(c, here.get(c.id)!) : mergeDegree(here.get(c.id), c))));
    const kept = new Set(courses.map((c) => c.id));
    const isGone = (courseId: string) => !kept.has(courseId) && !!deleted.accounts[courseId.slice(0, courseId.lastIndexOf(":"))];
    const sections = s.sections.filter((x) => !isGone(x.courseId)), assignments = s.assignments.filter((x) => !isGone(x.courseId));
    const haveS = await db.sections.bulkGet(sections.map((x) => x.id));
    await db.sections.bulkPut(sections.filter((x, i) => !haveS[i] || !fresher.has(x.courseId)));
    // The other device deleted cards that are still here, untouched since.
    const dropped = Object.keys(deleted.flashcards);
    if (dropped.length) await db.flashcards.bulkDelete((await db.flashcards.bulkGet(dropped)).filter((c) => c && deleted.flashcards[c.id] >= c.updatedAt).map((c) => c!.id));
    // A course read here later than there: its list is the right one, also in what it no longer has. A phone cannot read
    // some sites itself, and takes their newer list whole.
    const listed = new Set(await db.assignments.orderBy("courseId").uniqueKeys() as string[]), copied = new Set(accounts.filter((a) => a.authMode === "extension-session").map((a) => a.id));
    if (!readsItself()) for (const c of courses.filter((x) => copied.has(x.accountId) && !fresher.has(x.id) && listed.has(x.id))) {
      const next = new Set(assignments.filter((x) => x.courseId === c.id).map((x) => x.id));
      if (next.size) await db.assignments.bulkDelete((await db.assignments.where("courseId").equals(c.id).primaryKeys()).filter((id) => !next.has(id)));
    }
    const gaps = new Set(known.filter((a) => a && (!a.lastSyncOk || a.partial?.includes("assignments"))).map((a) => a!.id)); // here the last read didn't get them all
    const haveA = await db.assignments.bulkGet(assignments.map((x) => x.id)), of = new Map(courses.map((c) => [c.id, c.accountId]));
    await db.assignments.bulkPut(assignments.filter((x, i) => !fresher.has(x.courseId) || !listed.has(x.courseId) || (!haveA[i] && gaps.has(of.get(x.courseId) ?? ""))));
    const local = await db.posts.bulkGet(s.posts.map((p) => p.id));
    await db.posts.bulkPut(s.posts.map((p, i) => {
      const cur = local[i];
      return cur ? { ...p, upvotes: Math.max(cur.upvotes, p.upvotes), hidden: cur.hidden ?? p.hidden } : p;
    }));
    const groups = s.groups.filter((g) => !(deleted.groups[g.id] >= (g.joinedAt ?? g.createdAt))), had = await db.groups.bulkGet(groups.map((g) => g.id));
    await db.groups.bulkPut(groups.map((g, i) => mergeGroup(had[i], g)));
    const theirs = new Map(s.kv.filter(sane).map((x) => [x.key, x] as const));
    if (theirs.has(COLORS_KEY)) {
      const side = (c?: KV, w?: KV): Timed => ({ value: (c?.value ?? {}) as Timed["value"], at: (w?.value ?? {}) as Timed["at"], updatedAt: c?.updatedAt ?? 0 });
      const mine = side(await db.kv.get(COLORS_KEY), await db.kv.get(COLORS_AT)), other = side(theirs.get(COLORS_KEY), theirs.get(COLORS_AT));
      const m = mergeColors(mine, other), updatedAt = Math.max(mine.updatedAt, other.updatedAt);
      await db.kv.bulkPut([{ key: COLORS_KEY, value: m.value, updatedAt }, { key: COLORS_AT, value: m.at, updatedAt }]);
    }
    for (const row of s.kv.filter(sane)) {
      if (row.key === COLORS_KEY || row.key === COLORS_AT) continue;
      if (isDeviceLocalKey(row.key) || isGradeKey(row.key) || row.key.startsWith("deleted.")) continue;
      const cur = await db.kv.get(row.key);
      if (cur && row.key === LOOK_KEY) { // on a tie this device keeps its own look
        await db.kv.put({ key: LOOK_KEY, value: mergeCoursePrefs((row.value ?? {}) as LookRow, (cur.value ?? {}) as LookRow), updatedAt: Math.max(cur.updatedAt, row.updatedAt) });
      } else if (cur && row.key === "courses.prefs") {
        const [a, b] = cur.updatedAt < row.updatedAt ? [cur, row] : [row, cur];
        await db.kv.put({ ...b, value: mergeCoursePrefs((a.value ?? {}) as Record<string, { at?: number }>, (b.value ?? {}) as Record<string, { at?: number }>) });
      } else if (cur && row.key.startsWith("syllabus.")) {
        await db.kv.put({ key: row.key, value: mergeSyllabus(cur.value as SyllabusState, row.value as SyllabusState), updatedAt: Math.max(cur.updatedAt, row.updatedAt) });
      } else if (!cur || cur.updatedAt < row.updatedAt) await db.kv.put(row);
    }
  });
  const cleared = await getKV<number>("algo.cleared", 0); // algorithms/feedback.ts; the newer of the two devices, joined above
  if (cleared) await db.algoFeedback.where("at").belowOrEqual(cleared).delete();
  if (s.sealedGrades) {
    const { vault } = await import("../crypto/vault");
    const g = await vault.openJSON<{ grades: Grade[]; kv: KV[]; copies?: SiteCopy[]; feedback?: Feedback[] }>(s.sealedGrades);
    if (!g) return; // made with another vault; this device keeps its own and re-reads Moodle
    await takeCopies(g.copies ?? []);
    await db.algoFeedback.bulkPut((g.feedback ?? []).filter((f) => f?.id && f.task && f.at > cleared));
    await db.transaction("rw", [db.grades, db.kv], async () => {
      const have = await db.grades.bulkGet(g.grades.map((r) => r.id));
      await db.grades.bulkPut(g.grades.filter((_, i) => !have[i]).map((r) => ({ ...r, isNew: false })));
      // Personal deadlines are joined one by one; one taken back on either device stays taken back.
      const theirs = (k: string) => g.kv.find((r) => r.key === k), dates = theirs(OVERRIDES), back = theirs(OVERRIDES_GONE);
      if (dates || back) {
        const gone = mergeTimes(await getKV<Record<string, number>>(OVERRIDES_GONE, {}), (back?.value ?? {}) as Record<string, number>);
        await setKV(OVERRIDES, mergeDated(await getKV<Dated>(OVERRIDES, {}), (dates?.value ?? {}) as Dated, gone));
        if (Object.keys(gone).length) await setKV(OVERRIDES_GONE, gone);
      }
      for (const row of g.kv) {
        if (row.key === OVERRIDES || row.key === OVERRIDES_GONE) continue;
        const cur = await db.kv.get(row.key);
        if (!cur || cur.updatedAt < row.updatedAt) await db.kv.put(row);
      }
    });
  }
}
