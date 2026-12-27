/**
 * Suggestions for the calendar from course messages, in Hebrew and English. What a message means is read by
 * algorithms/messageIntent.ts; here the messages of all courses become one list: newest first, each event once, and an
 * event a later message moved or cancelled is not offered with its old date. Runs on the device. Every suggestion keeps
 * the sentence it came from, and nothing reaches the calendar without an approval.
 */
import type { ClassSlot } from "../db/db";
import type { PersonalKind } from "../planner/personal";
import { cosine, vectors } from "../algorithms/hebrewText";
import { datesIn, kindIn, MAKEUP, sentences, timeIn, understand, type Change, type Intent } from "../algorithms/messageIntent";
import { signaturesIn } from "../algorithms/entitySignature";

export type CardIntent = Exclude<Intent, "grades">;
export interface Candidate {
  key: string;
  title: string;
  kind: PersonalKind;
  /** yyyy-mm-dd; "" when an amount of time was given and the deadline is not known yet. */
  date: string;
  allDay: boolean;
  start: string; // HH:MM
  end: string;
  courseId: string;
  /** What to do with it: add (as before), move, cancel, or more time. */
  intent?: CardIntent;
  oldDate?: string; addHours?: number;
  /** The assignment that got more time (calendar/applyEvent.ts). */
  target?: string;
  /** The last day, when it takes several days. */
  endDate?: string;
  /** `start` is when it closes; there is no end ("עד 11:30"). */
  until?: boolean;
  /** The classes in the timetable it is about, on `date`. */
  slots?: { id: string; kind: ClassSlot["kind"]; start: string; end: string }[];
  change?: Change;
  alt?: { time: { start: string; end: string } | null; quote: string };
  /** Something one may attend instead of what was cancelled: offered, never chosen in advance. */
  optional?: boolean;
  /** Put off without a date: this many days after what is in the calendar. Without a match the student chooses the date. */
  shift?: number;
  /** The date a known deadline has now, "yyyy-mm-dd HH:MM". */
  was?: string;
  sent?: number;
  confidence?: number;
  source: { id: string; subject: string; snippet: string };
}
export interface SourceMsg { id: string; courseId: string; subject: string; text: string; created: number }

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** All dates mentioned in a sentence, relative to when the message was written. */
export const findDates = (s: string, ref: Date): Date[] => datesIn(s, ref).map((f) => f.date);
export const findTime = timeIn;
export const kindOf = kindIn;

function titleFor(sentence: string, subject: string, kind: PersonalKind): string {
  const clean = sentence.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  const base = kind === "task" || clean.length > 90 ? subject || clean : clean;
  return base.length > 90 ? `${base.slice(0, 87)}…` : base;
}

/** Two messages of one course within a day that say the same (an announcement and its email). */
function repeats(msgs: SourceMsg[]): Set<string> {
  const work = msgs.map((m) => signaturesIn(`${m.subject}. ${m.text}`).sort().join()); // "exercise 4 is due" and "exercise 5 is due" are two messages
  const out = new Set<string>(), v = vectors(msgs.map((m) => `${m.subject} ${m.text.slice(0, 1500)}`));
  for (let i = 0; i < msgs.length; i++) for (let j = 0; j < i; j++) if (!out.has(msgs[j].id) && msgs[i].courseId === msgs[j].courseId && Math.abs(msgs[i].created - msgs[j].created) < 86400 && work[i] === work[j] && cosine(v[i], v[j]) > 0.8) { out.add(msgs[i].id); break; }
  return out;
}
/** Which numbered piece of work a sentence, or else its subject, is about, in either language. */
const numbered = (quote: string, subject: string) => signaturesIn(quote)[0] ?? signaturesIn(subject)[0];

/** Candidates from messages, skipping past dates and ones the user already has or dismissed. */
export function extractCandidates(msgs: SourceMsg[], opts: { now?: Date; known?: Set<string>; dismissed?: Set<string> } = {}): Candidate[] {
  const now = opts.now ?? new Date(), today = ymd(now);
  const sorted = [...msgs].sort((a, b) => b.created - a.created), again = repeats(sorted);
  const out = new Map<string, Candidate>();
  /** What newer messages already settled: an old date of a kind, or a numbered assignment. */
  const settled = new Set<string>(), seen = new Set<string>();
  for (const msg of sorted) {
    if (again.has(msg.id)) continue;
    const events = understand(msg.text, msg.subject, new Date(msg.created * 1000)), after: string[] = [];
    for (const e of events) {
      if (e.intent === "grades" || (e.intent === "cancel" && !e.date)) continue;
      const date = e.date ? ymd(e.date) : "", oldDate = e.oldDate && ymd(e.oldDate), c = msg.courseId, no = e.kind === "homework" ? numbered(e.quote, msg.subject) : undefined;
      if (oldDate) after.push(`${c}|${oldDate}|${e.kind}`);
      if (e.intent !== "new" && no) after.push(`${c}|#${no}`);
      if (e.intent !== "new") after.push(`${c}|${date}|${e.kind}`);
      const last = e.endDate ? ymd(e.endDate) : date, over = last === today && !!e.time && `${pad(now.getHours())}:${pad(now.getMinutes())}` > e.time.end;
      if (date && (last < today || over)) continue; // read by when it was sent, so it may be long gone
      if (!date && !e.addHours && !e.shift && e.intent !== "update") continue; // no date, no card: never "today"
      if (settled.has(`${c}|${date}|${e.kind}`) || (no && settled.has(`${c}|#${no}`) && e.kind === "homework")) continue;
      const same = `${c}|${date}|${e.kind}|${e.addHours ?? ""}${e.intent === "new" && MAKEUP.test(e.quote) ? "|makeup" : ""}`; // the time may be missing in one of two messages
      const twin = seen.has(same) && [...out.values()].find((x) => !x.optional && x.courseId === c && x.date === date && x.kind === e.kind);
      const said = twin && no ? numbered(twin.source.snippet, twin.source.subject) : undefined, another = !!said && said !== no; // exercises 4 and 5, both for Thursday
      if (seen.has(same) && !another && !(twin && !twin.allDay && e.time && twin.start !== e.time.start)) continue;
      const base = `${c}|${date}|${e.time?.start ?? ""}|${e.kind}${another ? `|${no}` : ""}`, key = e.intent === "new" ? base : `${e.intent}:${base}${e.addHours ? `|+${e.addHours}|${msg.id}` : date ? "" : `|${msg.id}`}`;
      if (e.alt?.time && !seen.has(same)) {
        const on = e.alt.date ? ymd(e.alt.date) : date, k = `alt:${c}|${on}|${e.alt.time.start}`;
        if (on && (on > today || (on === today && `${pad(now.getHours())}:${pad(now.getMinutes())}` <= e.alt.time.end)) && !opts.dismissed?.has(k)) out.set(k, { key: k, title: titleFor(e.alt.quote, msg.subject, "meeting"), kind: "meeting", date: on, allDay: false, ...e.alt.time, courseId: c, intent: "new", optional: true, sent: msg.created, confidence: e.confidence, source: { id: msg.id, subject: msg.subject, snippet: e.alt.quote } });
      }
      if (out.has(key) || opts.dismissed?.has(key) || (e.intent !== "cancel" && opts.known?.has(base))) continue;
      seen.add(same);
      out.set(key, {
        key, title: titleFor(e.quote, msg.subject, e.kind), kind: e.kind, date, allDay: !e.time, start: e.time?.start ?? "09:00", end: e.time?.end ?? "10:00", courseId: c,
        intent: e.intent, oldDate, addHours: e.addHours, endDate: e.endDate && ymd(e.endDate), until: e.cutoff, change: e.change, alt: e.alt && { time: e.alt.time, quote: e.alt.quote }, shift: e.shift, sent: msg.created, confidence: e.confidence, source: { id: msg.id, subject: msg.subject, snippet: e.quote },
      });
    }
    for (const x of after) settled.add(x);
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

/** The key an existing calendar item would have, so a candidate already added is not offered again. */
export const knownKey = (courseId: string | undefined, due: number, allDay: boolean | undefined, kind: PersonalKind | undefined) => {
  const d = new Date(due * 1000);
  return `${courseId ?? ""}|${ymd(d)}|${allDay ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`}|${kind ?? "homework"}`;
};

/** Key-points summary of messages without AI: sentences that carry a date, a change or an instruction. */
export function keyPoints(msgs: SourceMsg[], max = 8): { text: string; source: SourceMsg }[] {
  const IMPORTANT = /שינוי|הוחלף|עבר|מבוטל|בוטל|נדחה|הוארך|חובה|חשוב|תזכורת|להגיש|הגשה|מבחן|בוחן|כיתה|חדר|אולם|זום|zoom|קישור|changed?|moved|cancel+ed|postponed|extended|required|important|reminder|due|exam|quiz|room|link/i;
  const seen = new Set<string>();
  const out: { text: string; source: SourceMsg; score: number }[] = [];
  for (const m of [...msgs].sort((a, b) => b.created - a.created)) {
    for (const s of sentences(m.text)) {
      const score = (IMPORTANT.test(s) ? 2 : 0) + (findDates(s, new Date(m.created * 1000)).length ? 2 : 0) + (findTime(s) ? 1 : 0);
      const norm = s.toLowerCase();
      if (score < 2 || seen.has(norm) || s.length > 300) continue;
      seen.add(norm);
      out.push({ text: s, source: m, score });
    }
  }
  return out.sort((a, b) => b.score - a.score || b.source.created - a.source.created).slice(0, max).map(({ text, source }) => ({ text, source }));
}
