/**
 * Finds calendar candidates in course messages (Hebrew and English): a date (12/3, 12.3.26, "יום רביעי",
 * "מחר", "March 12", "12 במרץ"), an optional time or range, and what it is (exam, submission, meeting such as
 * office hours or a room change, or a task). Runs on the device; nothing is sent anywhere. Every candidate keeps
 * the sentence it came from, so the user sees why it was suggested and approves it before it reaches the calendar.
 */
import type { PersonalKind } from "../planner/personal";

export interface Candidate {
  key: string;
  title: string;
  kind: PersonalKind;
  date: string; // yyyy-mm-dd
  allDay: boolean;
  start: string; // HH:MM
  end: string;
  courseId: string;
  source: { id: string; subject: string; snippet: string };
}
export interface SourceMsg { id: string; courseId: string; subject: string; text: string; created: number }

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const HE_DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const EN_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const HE_MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const EN_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const KINDS: [PersonalKind, RegExp][] = [
  ["exam", /מבחן|בחינה|בוחן|מועד [אבג]|\bquiz\b|\bexam\b|\bmidterm\b|\bfinal\b/i],
  ["homework", /הגשה|להגיש|יוגש|תאריך אחרון|דדליין|תרגיל בית|\bdue\b|\bdeadline\b|\bsubmit|\bsubmission\b/i],
  ["meeting", /שעות קבלה|שעת קבלה|תרגול|הרצאה|מפגש|סדנה|חזרה|שיעור|\boffice hours?\b|\blecture\b|\btutorial\b|\brecitation\b|\bmeeting\b|\bsession\b|\breview\b/i],
];

/** Picks a year so the date is not far in the past relative to the message (Dec message, "5/1" = next January). */
function withYear(day: number, month: number, year: number | undefined, ref: Date): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let y = year ?? ref.getFullYear();
  if (y < 100) y += 2000;
  let d = new Date(y, month - 1, day);
  if (d.getMonth() !== month - 1) return null;
  if (year === undefined && d.getTime() < ref.getTime() - 60 * 86400e3) d = new Date(y + 1, month - 1, day);
  return d;
}

/** All dates mentioned in a sentence, relative to when the message was written. */
export function findDates(s: string, ref: Date): Date[] {
  const out: Date[] = [];
  const add = (d: Date | null) => { if (d && !out.some((x) => ymd(x) === ymd(d))) out.push(d); };
  for (const m of s.matchAll(/(?<![\d:])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?![\d:])/g)) add(withYear(+m[1], +m[2], m[3] ? +m[3] : undefined, ref));
  for (const m of s.matchAll(new RegExp(`(\\d{1,2})\\s*(?:ב|ל)?(${HE_MONTHS.join("|")})`, "g"))) add(withYear(+m[1], HE_MONTHS.indexOf(m[2]) + 1, undefined, ref));
  for (const m of s.matchAll(new RegExp(`\\b(${EN_MONTHS.join("|")})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b|\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${EN_MONTHS.join("|")})[a-z]*\\b`, "gi"))) {
    const mon = (m[1] ?? m[4]).toLowerCase().slice(0, 3), day = +(m[2] ?? m[3]);
    add(withYear(day, EN_MONTHS.indexOf(mon) + 1, undefined, ref));
  }
  const rel = (n: number) => { const d = new Date(ref); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
  if (/\bמחר\b|(^|\s)מחר(?=[\s,.]|$)|\btomorrow\b/i.test(s)) add(rel(1));
  if (/(^|\s)(היום|הערב)(?=[\s,.]|$)|\btoday\b|\btonight\b/i.test(s)) add(rel(0));
  const weekday = (i: number, next: boolean) => { let n = (i - ref.getDay() + 7) % 7; if (n === 0 || next) n += n === 0 ? 7 : 0; return rel(n); };
  for (const m of s.matchAll(new RegExp(`(?:ב?יום\\s+)(${HE_DAYS.join("|")})(\\s+הבא)?`, "g"))) add(weekday(HE_DAYS.indexOf(m[1]), !!m[2]));
  for (const m of s.matchAll(new RegExp(`\\b(next\\s+)?(${EN_DAYS.join("|")})\\b`, "gi"))) add(weekday(EN_DAYS.indexOf(m[2].toLowerCase()), !!m[1]));
  return out;
}

/** A time or time range in a sentence: "14:30", "בשעה 14", "10:00-12:00", "בין 16 ל-18", "2pm". */
export function findTime(s: string): { start: string; end: string } | null {
  const hm = (h: number, m = 0) => (h >= 0 && h < 24 && m >= 0 && m < 60 ? `${pad(h)}:${pad(m)}` : null);
  let m = /(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/.exec(s);
  if (m) { const a = hm(+m[1], +m[2]), b = hm(+m[3], +m[4]); if (a && b) return { start: a, end: b }; }
  m = /בין\s+(?:השעות\s+)?(\d{1,2})(?::(\d{2}))?\s+(?:ל-?|עד\s+)(\d{1,2})(?::(\d{2}))?/.exec(s);
  if (m) { const a = hm(+m[1], +(m[2] ?? 0)), b = hm(+m[3], +(m[4] ?? 0)); if (a && b) return { start: a, end: b }; }
  m = /(?<![\d./])(\d{1,2}):(\d{2})(?!\d|[./]\d)/.exec(s);
  if (m) { const a = hm(+m[1], +m[2]); if (a) return { start: a, end: plusHour(a) }; }
  m = /בשעה\s+(\d{1,2})(?![\d./:])/.exec(s);
  if (m) { const a = hm(+m[1]); if (a) return { start: a, end: plusHour(a) }; }
  m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(s);
  if (m) { let h = +m[1] % 12; if (m[3].toLowerCase() === "pm") h += 12; const a = hm(h, +(m[2] ?? 0)); if (a) return { start: a, end: plusHour(a) }; }
  return null;
}
const plusHour = (t: string) => { const [h, m] = t.split(":").map(Number); return `${pad(Math.min(23, h + 1))}:${pad(h + 1 > 23 ? 59 : m)}`; };

export const kindOf = (s: string): PersonalKind => KINDS.find(([, re]) => re.test(s))?.[0] ?? "task";

/** Sentences, splitting on line breaks and sentence ends but not inside dates like 12.3.26. */
const sentences = (text: string) => text.split(/\n+|(?<=[!?])\s+|(?<=[^\d])\.\s+/).map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length > 3);

function titleFor(sentence: string, subject: string, kind: PersonalKind): string {
  const clean = sentence.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  const base = kind === "task" || clean.length > 90 ? subject || clean : clean;
  return base.length > 90 ? `${base.slice(0, 87)}…` : base;
}

/** Candidates from messages, newest first, skipping past dates and ones the user already has or dismissed. */
export function extractCandidates(msgs: SourceMsg[], opts: { now?: Date; known?: Set<string>; dismissed?: Set<string> } = {}): Candidate[] {
  const now = opts.now ?? new Date();
  const today = ymd(now);
  const out = new Map<string, Candidate>();
  for (const msg of [...msgs].sort((a, b) => b.created - a.created)) {
    const ref = new Date(msg.created * 1000);
    for (const s of sentences(`${msg.text}\n${msg.subject}`)) {
      const dates = findDates(s, ref);
      if (!dates.length) continue;
      const kind = kindOf(s) !== "task" ? kindOf(s) : kindOf(msg.subject);
      if (kind === "task" && !/תזכורת|לא לשכוח|reminder|don'?t forget|חשוב|important|שינוי|change|מבוטל|בוטל|cancel/i.test(`${s} ${msg.subject}`)) continue;
      const time = findTime(s);
      for (const d of dates.slice(0, 3)) {
        const date = ymd(d);
        if (date < today) continue;
        const title = titleFor(s, msg.subject, kind);
        const key = `${msg.courseId}|${date}|${time?.start ?? ""}|${kind}`;
        if (out.has(key) || opts.known?.has(key) || opts.dismissed?.has(key)) continue;
        out.set(key, {
          key, title, kind, date, allDay: !time, start: time?.start ?? "09:00", end: time?.end ?? "10:00", courseId: msg.courseId,
          source: { id: msg.id, subject: msg.subject, snippet: s.length > 220 ? `${s.slice(0, 217)}…` : s },
        });
      }
    }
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
