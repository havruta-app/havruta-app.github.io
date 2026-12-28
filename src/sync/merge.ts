/**
 * Joining what two devices did to the same things, so that every device ends with the same result and nobody's work is
 * lost. Pure: reading and writing the database is in local.ts, the cloud in cloudStore.ts.
 */
import type { Flashcard, KV, LookRow } from "../db/db";
import { mergeDated, mergeSyllabus, mergeTimes } from "../db/merge";
import { mergeColors, mergeCoursePrefs, stable } from "../db/snapshot";
import { mergeDegree } from "../grades/mergeDegree";
import { rate, review, type ReviewLog, type Settings } from "../flashcards/fsrs";
import type { Note } from "../notes/notes";
import type { SyllabusState } from "../notes/syllabus";
import { mergeBoard, type KBoard } from "../social/kanban";
import type { Grade } from "../study/srs";
import { compareHlc, laterHlc, unpackHlc } from "./hlc";

/** One record as it travels: its clock and what it says, or that it was deleted. */
export interface Rec { hlc: string; v?: unknown; deletedAt?: number; deletedHlc?: string }
export type Recs = Record<string, Rec>;
/** The same on this device. `base`: the clock it had when this device and the cloud last agreed. */
export interface Mine extends Rec { base?: string; keep?: unknown }

/** A quick mark of what something says (not a secret, not a proof): enough to notice a change without waiting for the browser's crypto inside a transaction. */
export function markOf(v: unknown): string {
  const s = stable(v); let a = 0xdeadbeef, b = 0x41c6ce57, c = 0x9e3779b9, d = 0x85ebca6b;
  for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); a = Math.imul(a ^ x, 2654435761); b = Math.imul(b ^ x, 1597334677); c = Math.imul(c ^ x, 2246822519); d = Math.imul(d ^ x, 3266489917); }
  const end = (x: number, y: number) => (Math.imul(x ^ (x >>> 16), 2246822507) ^ Math.imul(y ^ (y >>> 13), 3266489909)) >>> 0;
  return [end(a, b), end(b, a), end(c, d), end(d, c)].map((x) => x.toString(36)).join(".") + `.${s.length.toString(36)}`;
}

/** What to do with one record. "both": changed here and there since they last agreed. */
export type Verdict = "same" | "take" | "give" | "both" | "forget";
/** `away`: this device was gone so long that marks of deletion may have been swept meanwhile, up to `swept`. */
export function verdict(mine: Mine | undefined, theirs: Rec | undefined, away?: { swept: number }): Verdict {
  if (!theirs) return mine && away && mine.base === mine.hlc && !mine.deletedAt && unpackHlc(mine.hlc).ts <= away.swept ? "forget" : "give";
  if (!mine) return "take";
  if (mine.hlc === theirs.hlc) return "same";
  const here = mine.hlc !== mine.base, there = theirs.hlc !== mine.base;
  if (!here) return compareHlc(theirs.hlc, mine.hlc) > 0 ? "take" : "give"; // earlier than what we agreed on: the cloud lost it
  if (!there || (mine.base && compareHlc(theirs.hlc, mine.base) < 0)) return "give";
  return "both";
}

/* ---------- Notes ---------- */

export interface Kept { t: string; b: string }
export const keepNote = (n: Note): Kept => ({ t: markOf(n.title), b: markOf(n.body) });
export interface Who { id: string; name: string }
export type NoteJoin = { kind: "mine" | "theirs" } | { kind: "joined"; note: Note } | { kind: "clash"; keep: "mine" | "theirs"; copy: Note };
/**
 * A note written on two devices. One renamed it and the other wrote in it: both changes stay. Otherwise the later version
 * stays in the note and the other becomes a note of its own beside it, whole.
 */
export function joinNotes(mine: Mine, theirs: Rec, me: Who, nameOf: (dev: string) => string, title: (t: string, dev: string) => string, now: number): NoteJoin {
  const later = compareHlc(mine.hlc, theirs.hlc) > 0 ? "mine" : "theirs", a = mine.v as Note | undefined, b = theirs.v as Note | undefined;
  if (!a || !b) return { kind: a && !a.deleted ? "mine" : b && !b.deleted ? "theirs" : later }; // deleted on one side, written on the other: the words stay
  if (!!a.deleted !== !!b.deleted) return { kind: a.deleted ? "theirs" : "mine" };
  if ((a.title === b.title && a.body === b.body) || a.deleted) return { kind: later };
  const was = mine.keep as Kept | undefined, ka = keepNote(a), kb = keepNote(b);
  if (was) {
    const title = ka.t === was.t ? b.title : kb.t === was.t || ka.t === kb.t ? a.title : null, body = ka.b === was.b ? b.body : kb.b === was.b || ka.b === kb.b ? a.body : null;
    if (title !== null && body !== null) return { kind: "joined", note: { ...(later === "mine" ? a : b), title, body, versions: body === a.body ? a.versions : b.versions, updatedAt: Math.max(a.updatedAt, b.updatedAt) } };
  } else {
    // The two never met through this cloud. An older copy of the same text is not a conflict.
    if (b.versions?.some((v) => v.body === a.body) && a.title === b.title) return { kind: "theirs" };
    if (a.versions?.some((v) => v.body === b.body) && a.title === b.title) return { kind: "mine" };
  }
  const lost = later === "mine" ? b : a, lostHlc = later === "mine" ? theirs.hlc : mine.hlc, wonHlc = later === "mine" ? mine.hlc : theirs.hlc;
  const devOf = (h: string) => { const d = unpackHlc(h).dev; return { id: d, name: d === me.id ? me.name : nameOf(d) }; }, from = devOf(lostHlc), won = devOf(wonHlc);
  return { kind: "clash", keep: later, copy: { ...lost, id: `cf-${markOf([lost.id, lostHlc]).replace(/\W/g, "-")}`, title: title(lost.title, from.name), conflictOf: lost.id, conflictDeviceName: from.name, conflictDeviceId: from.id, conflictKeptName: won.name, conflictKeptId: won.id, conflictDetectedAt: now, createdAt: now, updatedAt: now } };
}

/* ---------- Flashcards ---------- */

type Place = Pick<Flashcard, "ease" | "interval" | "reps" | "due" | "fsrs">;
export const keepCard = (c: Flashcard): Place => ({ ease: c.ease, interval: c.interval, reps: c.reps, due: c.due, ...(c.fsrs ? { fsrs: c.fsrs } : {}) });
const said = Object.fromEntries(Object.entries(rate).map(([g, n]) => [n, g])) as Record<number, Grade>;
/** Where the card stands after all its answers, in the order they were given: from its first one, or from where both devices last agreed. Null: not enough is known. */
export function replay(card: Flashcard, logs: ReviewLog[], o: Settings, from?: Place): Flashcard | null {
  const l = logs.filter((x) => x.cardId === card.id).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  if (!l.length) return null;
  const { fsrs: _f, ...bare } = card, whole = l[0].state === "new";
  if (!whole && !from) return null;
  let c: Flashcard = whole ? { ...bare, ease: 2.5, interval: 0, reps: 0, due: card.createdAt } : { ...bare, ...from! };
  for (const x of whole ? l : l.filter((y) => y.at > (from!.fsrs?.at ?? 0))) c = review(c, said[x.rating], x.at, o);
  return { ...c, updatedAt: card.updatedAt };
}
/** The words of the later edit, and a schedule that counts every answer from both devices. */
export function joinCards(mine: Mine, theirs: Rec, logs: ReviewLog[], o: Settings): Flashcard {
  const [older, newer] = compareHlc(mine.hlc, theirs.hlc) > 0 ? [theirs.v, mine.v] as [Flashcard, Flashcard] : [mine.v, theirs.v] as [Flashcard, Flashcard];
  const base = { ...newer, updatedAt: Math.max(older.updatedAt, newer.updatedAt) };
  return replay(base, logs, o, mine.keep as Place | undefined) ?? base;
}

/* ---------- Settings and grade rules (kv) ---------- */

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const hasIds = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.every((y) => isObj(y) && typeof y.id === "string");
/** A course's weights and "shield" rules. They are never mixed: the later set stays, and the other is kept for the student to choose. */
export const isRules = (key: string) => /^grades\.(model|scheme)\./.test(key);
export const clashKey = (key: string) => `private.syncClash.${key}`;
export interface RulesClash { key: string; value: unknown; deviceName: string; at: number }

/** One settings row that changed on both devices. `row` finds another row of either side (the colors keep their times in one of their own). */
export function joinKV(mine: KV, theirs: KV, mineLater: boolean, row: (side: "mine" | "theirs", key: string) => KV | undefined): unknown {
  const [older, newer] = mineLater ? [theirs, mine] : [mine, theirs], key = mine.key;
  const at = <T>(side: "mine" | "theirs", k: string, none: T) => (row(side, k)?.value ?? none) as T;
  if (key === "courses.colors" || key === "courses.colorsAt") {
    const side = (s: "mine" | "theirs", updatedAt: number) => ({ value: at<Record<string, string>>(s, "courses.colors", {}), at: at<Record<string, number>>(s, "courses.colorsAt", {}), updatedAt });
    const m = mergeColors(side("mine", mineLater ? 2 : 1), side("theirs", mineLater ? 1 : 2));
    return key === "courses.colors" ? m.value : m.at;
  }
  if (key === "settings.look" || key === "courses.prefs") return mergeCoursePrefs((older.value ?? {}) as LookRow, (newer.value ?? {}) as LookRow);
  if (key.startsWith("syllabus.")) return mergeSyllabus(mine.value as SyllabusState, theirs.value as SyllabusState);
  if (/^(kanban|partner)\./.test(key) && isObj(mine.value) && isObj(theirs.value)) return mergeBoard(older.value as KBoard, Object.values(newer.value as KBoard));
  if (key === "private.dueOverridesGone") return mergeTimes(mine.value as Record<string, number>, theirs.value as Record<string, number>);
  if (key === "private.dueOverrides") {
    const gone = mergeTimes(at("mine", "private.dueOverridesGone", {}), at("theirs", "private.dueOverridesGone", {}));
    return mergeDated(mine.value as Record<string, { updatedAt: number }>, theirs.value as Record<string, { updatedAt: number }>, gone);
  }
  if (key === "algo.cleared") return Math.max(Number(mine.value) || 0, Number(theirs.value) || 0);
  if (isRules(key)) return newer.value;
  // Lists of things with an id (saved quizzes, links), and grades typed by hand: what only one side has is added to the other.
  if (hasIds(older.value) && hasIds(newer.value)) { const have = new Set(newer.value.map((x) => x.id)); return [...newer.value, ...older.value.filter((x) => !have.has(x.id))]; }
  if (/^(grades|private)\./.test(key) && isObj(older.value) && isObj(newer.value)) return { ...older.value, ...newer.value };
  return newer.value;
}

/* ---------- Live: where you are in a PDF, the focus timer, what you did last ---------- */

/** The later of each. */
export function mergeLive(a: Recs, b: Recs): Recs {
  const out: Recs = { ...a };
  for (const [id, r] of Object.entries(b)) if (!out[id] || laterHlc(out[id].hlc, r.hlc) !== out[id].hlc) out[id] = r;
  return out;
}

export { mergeDegree };
