/**
 * Shareable study items: a cheat sheet, a flashcard deck or a short quiz, carried in a link or a file.
 * Everything here is pure and strict: whatever arrives from a link is untrusted, so it is size-capped,
 * schema-checked and trimmed before anything renders it (and rendering goes through the Markdown
 * component, which never produces raw HTML).
 */
import type { QuizQ } from "../study/srs";
import { cleanSet } from "../staff/snippets";
import { cleanDraft, isEmptyDraft, type SyllabusDraft } from "../study/syllabusParse";
import { publicUrl } from "../study/chapterLinks";

export const SHARE_VERSION = 1;
export type ShareKind = "cheatsheet" | "deck" | "quiz" | "free" | "chapters" | "rubric" | "starter";

export interface SheetNote { title: string; body: string }
export interface SharedSheet { v: 1; t: "cheatsheet"; title: string; course?: string; cols: 2 | 3 | 4; pt: number; dir: "rtl" | "ltr"; titles: boolean; groups: { unit: string; notes: SheetNote[] }[] }
export interface SharedCard { f: string; b: string; src?: string }
export interface SharedDeck { v: 1; t: "deck"; title: string; course?: string; cards: SharedCard[] }
export interface SharedQuiz { v: 1; t: "quiz"; title: string; course?: string; qs: QuizQ[] }
/** A week of busy/free half-hours (see schedule/freeWindows.ts). Labels only if the person chose to add them. */
export interface SharedFree { v: 1; t: "free"; title: string; course?: undefined; name: string; mask: string }
/** Where each topic was taught: recordings with timestamped titles (notes only when the sender chose to add them). */
export interface SharedRec { name: string; url?: string; marks: { t: number; title: string; note?: string }[] }
export interface SharedChapters { v: 1; t: "chapters"; title: string; course?: string; recs: SharedRec[] }
/** Grading comments between co-TAs: texts and points only. */
export interface SharedRubric { v: 1; t: "rubric"; title: string; course?: string; set: { max: number; from: "max" | "zero"; items: { text: string; pts: number; cat?: string }[] } }
export interface PackLink { title: string; url: string }
/** The setup of a course for classmates: weights, rules, exam dates, topics and links. Nothing personal (see starter.ts). */
export interface SharedStarter extends Omit<SyllabusDraft, "staff" | "books" | "links" | "minHomework"> { v: 1; t: "starter"; title: string; course?: string; code?: string; inst?: string; credits?: number; policy?: "last" | "best"; links: PackLink[] }
export type SharedItem = SharedStarter | SharedRubric | SharedSheet | SharedDeck | SharedQuiz | SharedFree | SharedChapters;

export const LIMITS = {
  /** Decompressed JSON, in bytes: the decompression-bomb guard. */
  maxJsonBytes: 256 * 1024,
  /** Characters of the encoded payload accepted from a link or a file. */
  maxEncodedChars: 360 * 1024,
  /** Encoded size up to which the item rides in the link itself. */
  linkChars: 8 * 1024,
  cards: 500, questions: 30, sheetNotes: 200, groups: 40,
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, max) : "");
const optStr = (v: unknown, max: number) => str(v, max) || undefined;

/** https links only, without passwords or sign-in tokens; Dropbox and Drive keep the key that makes the link work. */
export function packUrl(raw: unknown): string | undefined {
  const clean = publicUrl(typeof raw === "string" ? raw.slice(0, 1000) : undefined);
  if (!clean) return undefined;
  const u = new URL(clean), from = new URL((raw as string).trim());
  if (/(^|\.)(dropbox\.com|google\.com)$/.test(u.hostname)) for (const k of ["rlkey", "resourcekey"]) { const v = from.searchParams.get(k); if (v) u.searchParams.set(k, v); }
  return u.toString();
}
export function cleanLinks(raw: unknown): PackLink[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).slice(0, 60).flatMap((l): PackLink[] => {
    const x = (l ?? {}) as Record<string, unknown>, url = packUrl(x.url);
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ title: str(x.title, 100) || new URL(url).hostname, url }];
  }).slice(0, 20);
}

/** Check and trim an item from outside. null when it is not a valid share of a known kind and version. */
export function validateShared(raw: unknown): SharedItem | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== SHARE_VERSION) return null;
  const title = str(o.title, 120);
  const course = optStr(o.course, 120);
  if (o.t === "deck") {
    if (!Array.isArray(o.cards)) return null;
    const cards = o.cards.slice(0, LIMITS.cards).flatMap((c): SharedCard[] => {
      const x = (c ?? {}) as Record<string, unknown>;
      const f = str(x.f, 2000), b = str(x.b, 4000);
      return f ? [{ f, b, src: optStr(x.src, 120) }] : [];
    });
    return cards.length ? { v: 1, t: "deck", title, course, cards } : null;
  }
  if (o.t === "quiz") {
    if (!Array.isArray(o.qs)) return null;
    const qs = o.qs.slice(0, LIMITS.questions).flatMap((q): QuizQ[] => {
      const x = (q ?? {}) as Record<string, unknown>;
      const text = str(x.q, 600), explain = str(x.explain, 1500);
      if (!text) return [];
      if (Array.isArray(x.options)) {
        const options = x.options.map((v) => str(v, 300)).filter(Boolean).slice(0, 6);
        const a = Number(x.answer);
        if (options.length < 2 || !Number.isInteger(a) || a < 0 || a >= options.length) return [];
        return [{ q: text, options, answer: a, explain, source: optStr(x.source, 120) }];
      }
      const ans = str(x.answer, 1500);
      return ans ? [{ q: text, answer: ans, explain, source: optStr(x.source, 120) }] : [];
    });
    return qs.length ? { v: 1, t: "quiz", title, course, qs } : null;
  }
  if (o.t === "free") {
    const mask = str(o.mask, 40);
    if (!/^[\w-]{20,40}$/.test(mask)) return null;
    return { v: 1, t: "free", title, name: str(o.name, 40) || "?", mask };
  }
  if (o.t === "rubric") {
    const set = cleanSet(o.set);
    return set ? { v: 1, t: "rubric", title, course, set: { max: set.max, from: set.from, items: set.items.map(({ text, pts, cat }) => ({ text, pts, ...(cat ? { cat } : {}) })) } } : null;
  }
  if (o.t === "starter") {
    const d = cleanDraft({ ...o, staff: [], books: [], links: [], minHomework: undefined }), links = cleanLinks(o.links), credits = Number(o.credits);
    if (isEmptyDraft(d) && !links.length) return null;
    const { staff: _s, books: _b, ...rest } = d;
    return { v: 1, t: "starter", title, course, code: optStr(o.code, 40), inst: optStr(o.inst, 80), credits: credits >= 0.5 && credits <= 40 ? Math.round(credits * 4) / 4 : undefined, ...(o.policy === "best" ? { policy: "best" as const } : {}), ...rest, links };
  }
  if (o.t === "chapters") {
    if (!Array.isArray(o.recs)) return null;
    const recs = o.recs.slice(0, 100).flatMap((r): SharedRec[] => {
      const x = (r ?? {}) as Record<string, unknown>;
      const marks = (Array.isArray(x.marks) ? x.marks : []).slice(0, 100).flatMap((m) => {
        const y = (m ?? {}) as Record<string, unknown>, at = Number(y.t), name = str(y.title, 120);
        return name && Number.isFinite(at) && at >= 0 && at < 360_000 ? [{ t: Math.floor(at), title: name, note: optStr(y.note, 500) }] : [];
      }).sort((a, b) => a.t - b.t);
      return marks.length ? [{ name: str(x.name, 200) || "?", url: publicUrl(str(x.url, 1000)), marks }] : [];
    });
    return recs.length ? { v: 1, t: "chapters", title, course, recs } : null;
  }
  if (o.t === "cheatsheet") {
    if (!Array.isArray(o.groups)) return null;
    let left = LIMITS.sheetNotes;
    const groups = o.groups.slice(0, LIMITS.groups).flatMap((g) => {
      const x = (g ?? {}) as Record<string, unknown>;
      if (!Array.isArray(x.notes)) return [];
      const notes = x.notes.slice(0, Math.max(0, left)).flatMap((n): SheetNote[] => {
        const y = (n ?? {}) as Record<string, unknown>;
        const body = str(y.body, 20_000);
        return body ? [{ title: str(y.title, 200), body }] : [];
      });
      left -= notes.length;
      return notes.length ? [{ unit: str(x.unit, 120), notes }] : [];
    });
    if (!groups.length) return null;
    const cols = [2, 3, 4].includes(Number(o.cols)) ? (Number(o.cols) as 2 | 3 | 4) : 3;
    const pt = Math.min(11, Math.max(7, Number(o.pt) || 8));
    return { v: 1, t: "cheatsheet", title, course, cols, pt, dir: o.dir === "ltr" ? "ltr" : "rtl", titles: o.titles !== false, groups };
  }
  return null;
}

/** Quiz score: multiple choice by index; an open question counts when self-marked right (true), or when a
 * typed answer matches after normalising. */
export function scoreQuiz(qs: QuizQ[], picks: (number | string | boolean | null)[]): { correct: number; total: number; right: boolean[] } {
  const norm = (s: string) => s.normalize("NFKC").replace(/[\u0591-\u05C7]/g, "").replace(/[\s"'׳״.,;:!?()-]+/g, " ").trim().toLowerCase();
  const right = qs.map((q, i) => {
    const p = picks[i];
    if (p === null || p === undefined) return false;
    if (q.options) return p === q.answer;
    if (typeof p === "boolean") return p;
    return typeof p === "string" && typeof q.answer === "string" && norm(p) !== "" && norm(p) === norm(q.answer);
  });
  return { correct: right.filter(Boolean).length, total: qs.length, right };
}
