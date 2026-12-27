/**
 * What a course message asks a student to do, in Hebrew and English, without AI: an event is new, moved (from one date
 * to another), cancelled, has more time, or grades are out. Each sentence is read for its meaning first and only then
 * for its dates, so "is cancelled" never becomes a new event and "exercise 4.2" never becomes February. Pure.
 */
import type { PersonalKind } from "../planner/personal";

export type Intent = "new" | "move" | "cancel" | "extend" | "grades" | "update";
/** A class that stays but is different this once: another teacher, another room (or Zoom), another hour. */
export interface Change { what: "sub" | "room" | "time"; location?: string }
export interface MsgEvent {
  intent: Intent; kind: PersonalKind;
  date?: Date; oldDate?: Date;
  /** The last day, when it is about several days ("בין ה-27 ל-30"). */
  endDate?: Date;
  /** The hour is when it closes ("עד 11:30"), never when it begins; start and end are the same. */
  cutoff?: boolean;
  change?: Change;
  /** Something one may attend instead ("ניתן להגיע ל…"). Only a remark: it never sets the date of what the message is about. */
  alt?: { time: MsgEvent["time"]; quote: string; /** Only when the offer names a day of its own. */ date?: Date };
  /** Put off by this many days without a date ("נדחה לשבוע הבא"): counted from what is in the calendar. */
  shift?: number;
  /** More time given as an amount, without a date: counted from the deadline there was. */
  addHours?: number;
  time: { start: string; end: string } | null;
  confidence: number; quote: string;
  /** Put off without saying until when; a new date later in the same message completes it. */
  putOff?: boolean;
}

const HE_DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"], EN_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const HE_MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"], EN_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const HD = HE_DAYS.join("|"), ED = EN_DAYS.join("|"), HM = HE_MONTHS.join("|"), EM = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const NUMS: Record<string, number> = { "שלושה": 3, "שלוש": 3, "ארבעה": 4, "ארבע": 4, "חמישה": 5, "חמש": 5, "שישה": 6, "עשרה": 10, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
const num = (s: string) => NUMS[s.toLowerCase()] ?? +s;
const N = `\\d{1,3}|${Object.keys(NUMS).join("|")}`;

const pad = (n: number) => String(n).padStart(2, "0");
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** A year for a date written without one: "5/1" in a December message is next January. */
function withYear(day: number, month: number, year: number | undefined, ref: Date): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let y = year ?? ref.getFullYear(); if (y < 100) y += 2000;
  let d = new Date(y, month - 1, day);
  if (d.getMonth() !== month - 1) return null;
  if (year === undefined && d.getTime() < ref.getTime() - 60 * 86400e3) d = new Date(y + 1, month - 1, day);
  return d;
}

/** Words that come before a number which is not a date: "סעיף 3.4", "room 5.1", "v3.1". */
const NUMBERING = /(?:תרגול(?:ים)?|תרגיל(?:ים|י בית| בית)?|שיעור(?:ים)?|הרצא(?:ה|ות)|סעי(?:ף|פים)|פרק(?:ים)?|שאל(?:ה|ות)|גרס(?:ה|ת)|חדר|כיתה|בניין|אולם|עמוד(?:ים)?|חלק|מצגת|טבלה|איור|משפט|הגדרה|נוסחה|יחידה|נושא|מטלה|גיליון|שלב|דוגמה|ציון|ממוצע|משקל|python|java|matlab|version|ver|v|ex(?:ercise)?|hw|homework|lec(?:ture)?|tutorial|sec(?:tion)?|ch(?:apter)?|part|lab|quiz|fig(?:ure)?|eq(?:uation)?|table|question|room|building|page|unit|problem|theorem|slides?)s?\.?\s*(?:מס(?:פר|')?|no\.?|#)?\s*$/i;
const MEASURE = /^\s*(?:%|אחוז|נקודות|נק'|נק״|נ"ז|נ״ז|שעות|points?|pts|percent|hours|credits|ומעלה)/i;
const GRADEISH = /(?:ציון|ממוצע|משקל|average|grade|weight|score)(?:\s+\S+){0,3}\s*$/i;
/** What makes a plain "12.1" a date. */
const DATEISH = /(?:^|[\s(,:–—-])(?:(?:ו|ש|כש)?(?:ב|ל|מ|מה|ה|עד|עד ל|בתאריך|לתאריך|תאריך|מתאריך|מועד [אבגד]['׳]?|יום \S{1,6}|on|by|due|from|to|until|before|is|date|הוא|היא|חדש|במקום|ולא|instead of)[\s:-]*-?\s*|[(,:]\s*)$/i;

interface Found { date: Date; endDate?: Date; habit?: boolean; at: number; end: number; weekday?: boolean; soft?: boolean }
/** A day of the month without a month: this month, or the next one when it has passed. `week`: "in the week after" looks from next Sunday on. */
function monthless(day: number, ref: Date, week = false, last = day): Date | null {
  const today = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()), from = new Date(today);
  if (week) from.setDate(from.getDate() + 7 - from.getDay());
  const at = (n: number, floor: Date) => { for (let i = 0; i < n; i++) { const d = new Date(ref.getFullYear(), ref.getMonth() + i, day), e = new Date(ref.getFullYear(), ref.getMonth() + i, last); if (d.getDate() === day && (last < day || e.getDate() === last) && (last < day ? d : e) >= floor) return d; } return null; };
  const d = at(4, from);
  return week && d && +d - +from > 14 * 864e5 ? at(4, today) : d;
}
const NEXT_WEEK = /ב?שבוע (?:הבא|שאחרי|שלאחר מכן)|\b(?:next week|the week after|the following week)\b/i;
/** Several days as one: "בין ה-27 ל-30", "27-30.1", "מה-27 עד ה-30", "מיום א׳ עד יום ד׳", "January 3-6". */
function rangesIn(s: string, ref: Date): Found[] {
  const out: Found[] = [], week = NEXT_WEEK.test(s), moved = /נדח|הוזז|הועבר|עבר|\b(?:mov|postpon|shift|push|chang|reschedul)/i.test(s);
  const add = (a: Date | null, b: Date | null, m: RegExpMatchArray) => { if (a && b && b > a && +b - +a < 62 * 864e5) out.push({ date: a, endDate: b, at: m.index!, end: m.index! + m[0].length }); };
  const M = `(?:\\s*(?:ב|ל)?(${HM})|[./](\\d{1,2})(?:[./](\\d{4}|\\d{2}))?)?`;
  for (const m of s.matchAll(new RegExp(`(?<![\\d:./])((?:בין|(?:ה|ב)?(?:תאריכים|ימים))\\s+|(?<![א-ת])[בלמה]?ה?-?\\s?)?(ה-?\\s?)?(\\d{1,2})${M}\\s*(עד|ל|[-–—])-?\\s*(ה-?\\s?)?(\\d{1,2})${M}(?![\\d:]|[./]\\d)`, "g"))) {
    const lead = m[1] ?? "", between = /בין/.test(lead), days = /תאריכים|ימים/.test(lead), before = s.slice(0, m.index), after = s.slice(m.index + m[0].length);
    const m2 = m[10] ? HE_MONTHS.indexOf(m[10]) + 1 : m[11] ? +m[11] : 0, m1 = m[4] ? HE_MONTHS.indexOf(m[4]) + 1 : m[5] ? +m[5] : 0, a = +m[3], b = +m[9];
    if (m[7] === "ל" && !between || m[7] === "עד" && !lead.trim() && !m[2] && !m1 || NUMBERING.test(before) || GRADEISH.test(before) || MEASURE.test(after)) continue;
    const y = m[12] ?? m[6];
    if (m2) { const last = withYear(b, m2, y ? +y : undefined, ref); if (last) add(new Date(last.getFullYear() - ((m1 || m2) > m2 ? 1 : 0), (m1 || (a > b ? m2 - 1 : m2)) - 1, a), last, m); continue; }
    // Without a month it must say that these are days: "ה-27", "בתאריכים", or numbers no clock has. "בין 16 ל-18" stays an hour.
    if (m1 || !(days || /ה-?\s?$/.test(lead) || m[2] || m[8] || /^\s*לחודש/.test(after) || ((between || lead) && (a > 23 || b > 24))) || !/^\s*(?:$|[,.;:)!–-]|לחודש|ב|ו|כולל)/.test(after)) continue;
    const from = monthless(a, ref, week, b); if (from) add(from, new Date(from.getFullYear(), from.getMonth() + (b < a ? 1 : 0), b), m);
  }
  for (const m of s.matchAll(new RegExp(`\\b(?:(between|from)\\s+)?(?:the\\s+)?(${EM})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(-|–|to|and|until|through)\\s*(?:the\\s+)?(?:(${EM})\\.?\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)`, "gi"))) {
    if ((/and/i.test(m[4]) && !/between/i.test(m[1] ?? "")) || (/to/i.test(m[4]) && moved)) continue;
    const mon = (x: string) => EN_MONTHS.indexOf(x.toLowerCase().slice(0, 3)) + 1; add(withYear(+m[3], mon(m[2]), undefined, ref), withYear(+m[6], mon(m[5] ?? m[2]), undefined, ref), m);
  }
  for (const m of s.matchAll(/\b(?:between|from)\s+the\s+(\d{1,2})(?:st|nd|rd|th)\s+(?:and|to|until|through)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)/gi)) if (!moved) { const from = monthless(+m[1], ref, week, +m[2]); if (from) add(from, new Date(from.getFullYear(), from.getMonth() + (+m[2] < +m[1] ? 1 : 0), +m[2]), m); }
  const D = `(${HD}|[א-וש](?=['׳]|[\\s,.:;-]|$))['׳]?`;
  for (const m of s.matchAll(new RegExp(`(?<![א-ת])(?:(מ)|(בין)\\s+)(?:ה)?יום\\s+${D}\\s*(עד|ל|-|–)-?\\s*(?:ל)?(?:ה)?(?:יום\\s+)?${D}`, "g"))) {
    if (m[4] === "ל" && !m[2]) continue; // "מיום שני ליום רביעי" is a move
    const i = (x: string) => (x.length === 1 ? "אבגדהוש".indexOf(x) : HE_DAYS.indexOf(x)), from = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()); let n = (i(m[3]) - ref.getDay() + 7) % 7 || 7;
    if (week && n <= 6 - ref.getDay()) n += 7;
    from.setDate(from.getDate() + n); const to = new Date(from); to.setDate(to.getDate() + ((i(m[5]) - i(m[3]) + 7) % 7)); add(from, to, m);
  }
  return out;
}

/** Every date in a sentence, where it stands, in reading order. "יום חמישי 31.12" is one. */
export function datesIn(text: string, ref: Date): Found[] {
  const out = rangesIn(text, ref).filter((x, i, all) => !all.some((y, j) => j < i && x.at < y.end && y.at < x.end));
  let s = text; for (const x of out) s = s.slice(0, x.at) + " ".repeat(x.end - x.at) + s.slice(x.end);
  const add = (date: Date | null, m: RegExpMatchArray, more: Partial<Found> = {}) => { if (date) out.push({ date, at: m.index!, end: m.index! + m[0].length, ...more }); };
  const rel = (n: number) => { const d = new Date(ref); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
  let bad = -1; // where a number that is no date ended: "פרקים 1.1 עד 2.3" rules out both
  for (const m of s.matchAll(/(?<![\d:.])(\d{1,2})([./])(\d{1,2})(?:[./](\d{4}|\d{2}))?(?![\d:]|\.\d)/g)) {
    const before = s.slice(0, m.index), after = s.slice(m.index + m[0].length);
    const titled = /(?:הגש|מועד|תאריך|מבחן|בחינה|בוחן|דדליין)[^:]{0,40}:\s*$/.test(before); // "מועד ההגשה: 10.1"
    const chained = bad >= 0 && /^\s*(?:עד|ו-?|,|-|–|to|and|or|או)\s*$/i.test(s.slice(bad, m.index));
    if (NUMBERING.test(before) || MEASURE.test(after) || GRADEISH.test(before) || chained || (!m[4] && m[2] === "." && +m[1] <= 12 && !titled && !DATEISH.test(before) && !/^\s*(?:ב?שעה|at\s|ב-?\d{1,2}:|\d{1,2}:\d)/i.test(after))) { bad = m.index + m[0].length; continue; }
    add(withYear(+m[1], +m[3], m[4] ? +m[4] : undefined, ref), m);
  }
  for (const m of s.matchAll(new RegExp(`(\\d{1,2})\\s*(?:ב|ל)?(${HM})(?:\\s+(20\\d\\d))?`, "g"))) add(withYear(+m[1], HE_MONTHS.indexOf(m[2]) + 1, m[3] ? +m[3] : undefined, ref), m);
  for (const m of s.matchAll(new RegExp(`\\b(${EM})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?|\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${EM})\\b(?:,?\\s+(20\\d\\d))?`, "gi"))) {
    const y = m[3] ?? m[6]; add(withYear(+(m[2] ?? m[4]), EN_MONTHS.indexOf((m[1] ?? m[5]).toLowerCase().slice(0, 3)) + 1, y ? +y : undefined, ref), m);
  }
  for (const m of s.matchAll(/ב-?\s?(\d{1,2})\s+לחודש/g)) { let d = new Date(ref.getFullYear(), ref.getMonth(), +m[1]); if (d < rel(0)) d = new Date(ref.getFullYear(), ref.getMonth() + 1, +m[1]); if (d.getDate() === +m[1]) add(d, m); }
  // "עד ה-27", "ב-28": a bare day of the month, when it cannot be an hour. After a weekday or "tomorrow" only when it is that very day.
  for (const m of s.matchAll(/(?<![א-ת\d])(?:(?:עד\s+)?(?:ל|ב)?ה-\s?(\d{1,2})|(?:עד\s+|ב-|ל-|בתאריך\s+)(2[4-9]|3[01]))(?=\s*(?:$|[,;)!]|\.(?!\d)|בשעה|לחודש|בחדר|ב-?\d{1,2}:))/g)) if (!/\d\s*$/.test(s.slice(0, m.index)) && /עד|[לב]ה?-|בתאריך|יום\s+$/.test(s.slice(0, m.index) .slice(-5) + m[0])) add(monthless(+(m[1] ?? m[2]), ref, NEXT_WEEK.test(s)), m);
  const word = (re: string, n: number) => { for (const m of s.matchAll(new RegExp(re, "gi"))) add(rel(n), m, { soft: true }); };
  word("(?<![א-ת])(?:[בלהמש]|של )?מחרתיים(?![א-ת])|\\bday after tomorrow\\b", 2);
  word("(?<![א-ת])[לשמ]?מחר(?![א-ת])|(?<!after )\\btomorrow\\b", 1);
  word("(?<![א-ת])(?:היום|הערב|הלילה)(?![א-ת])|\\btoday\\b|\\btonight\\b", 0);
  word("בעוד שבוע(?![א-ת])|\\bin a week\\b", 7); word("בעוד שבועיים|\\bin two weeks\\b", 14); word("בעוד יומיים", 2);
  for (const m of s.matchAll(new RegExp(`(?:בעוד|in)\\s+(${N})\\s+(ימים|יום|שבועות|days?|weeks?)`, "gi"))) add(rel(num(m[1]) * (/שבוע|week/i.test(m[2]) ? 7 : 1)), m, { soft: true });
  word("סוף השבוע|\\b(?:end of the week|the weekend)\\b", (6 - ref.getDay() + 7) % 7);
  // Weekdays. A week starts on Sunday in Hebrew and on Monday in English; "הבא" / "next" is a day of the week after this one.
  const nextWeek = NEXT_WEEK.test(text) && !/ל(?:שבוע הבא|שבוע שאחרי)|to next week/i.test(text);
  const day = (i: number, next: boolean, en: boolean) => {
    let n = (i - ref.getDay() + 7) % 7 || 7;
    const left = en ? (7 - ref.getDay()) % 7 : 6 - ref.getDay(); // days left in this week
    if ((next || nextWeek) && n <= left) n += 7;
    return rel(n);
  };
  const idx = (x: string) => (x.length === 1 ? "אבגדהוש".indexOf(x) : HE_DAYS.indexOf(x));
  for (const m of s.matchAll(new RegExp(`(?<![א-ת])(?:[בלמוה]|של |ול|וב|מה|שב)?(?:יום|ימי)\\s+(${HD}|[א-וש](?=['׳]|[\\s,.:;-]|$))['׳]?((?:\\s*(?:,|ו|או)\\s*-?ב?(?:${HD})(?![א-ת]))*)(\\s+הבא)?`, "g"))) {
    add(day(idx(m[1]), !!m[3], false), m, { weekday: true, soft: true, habit: /ימי\s/.test(m[0]) });
    for (const x of m[2].matchAll(new RegExp(HD, "g"))) out.push({ date: day(HE_DAYS.indexOf(x[0]), !!m[3], false), at: m.index + 1, end: m.index + m[0].length, weekday: true, soft: true });
  }
  for (const m of s.matchAll(new RegExp(`\\b(next\\s+|this\\s+|last\\s+)?(${ED})\\b`, "gi"))) if (!/last/i.test(m[1] ?? "")) add(day(EN_DAYS.indexOf(m[2].toLowerCase()), /next/i.test(m[1] ?? ""), true), m, { weekday: true, soft: true });
  for (const m of s.matchAll(new RegExp(`(?:מחר|(?:יום|ימי)\\s+(?:${HD}|[א-ו]['׳]?))\\s*,?\\s*(?:ב-|ה-)?(\\d{1,2})(?![\\d:./])`, "g"))) { const f = out.find((x) => x.soft && x.date.getDate() === +m[1] && x.at < m.index + m[0].length && x.end > m.index); if (f) f.soft = false; }
  out.sort((a, b) => a.at - b.at || a.end - b.end);
  // "לתרגול של ימי שני מחר": the group is named by its day; the date is tomorrow.
  if (out.some((x) => x.habit) && out.some((x) => !x.habit)) for (let i = out.length - 1; i >= 0; i--) if (out[i].habit) out.splice(i, 1);
  // A weekday right beside a written date only repeats it.
  const near = (a: Found, b: Found) => /^[\s,(ה'׳-]{0,4}(?:הקרוב|הבא|the)?[\s,(ב-]{0,4}$/.test(s.slice(Math.min(a.end, b.end), Math.max(a.at, b.at)));
  return out.filter((f) => !(f.weekday && out.some((g) => !g.weekday && g !== f && near(f, g)))).filter((f, i, list) => list.findIndex((g) => sameDay(g.date, f.date)) === i);
}

/** A time or a range: "14:30", "בשעה 9", "8 בבוקר", "10:00-12:00", "בין 16 ל-18", "6pm-8pm", "בחצות" (the end of that day). */
export function timeIn(s: string): { start: string; end: string } | null {
  const hm = (h: number, m = 0) => (h === 24 ? "23:59" : h >= 0 && h < 24 && m >= 0 && m < 60 ? `${pad(h)}:${pad(m)}` : null);
  const later = (t: string) => { const [h, m] = t.split(":").map(Number); return `${pad(Math.min(23, h + 1))}:${pad(h + 1 > 23 ? 59 : m)}`; };
  const one = (a: string | null, b?: string | null) => (a ? { start: a, end: b ?? later(a) } : null);
  // At a university "2:30" is the afternoon, unless it says otherwise (at night, AM, or written "02:30").
  const day = (h: string, end: number) => (+h >= 1 && +h <= 6 && !h.startsWith("0") && !/^\s*(?:בלילה|לפנות בוקר|בבוקר|a\.?m\b)/i.test(s.slice(end)) ? +h + 12 : +h);
  const over = (x: RegExpExecArray) => x.index + x[0].length;
  const range = (x: RegExpExecArray) => { const a = hm(day(x[1], over(x)), +(x[2] ?? 0)), b = hm(day(x[3], over(x)), +(x[4] ?? 0)); return a && b && b > a ? { start: a, end: b } : null; };
  let m = /(\d{1,2}):(\d{2})\s*(?:[-–—]|עד|to|until)\s*(?:ל?ה?שעה\s+|ל-?)?(\d{1,2}):(\d{2})(?!\s*[ap]\.?m)/i.exec(s);
  if (m) { const r = range(m); if (r) return r; }
  const NOT_DAYS = `(?!\\d|[./]\\d|\\s*(?:ב|ל)?(?:${HM})|\\s*לחודש)`;
  m = new RegExp(`בין\\s+(?:השעות\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(?:ל-?|עד\\s+|-)\\s*(\\d{1,2})(?::(\\d{2}))?${NOT_DAYS}`).exec(s) ?? new RegExp(`(?<![א-ת])מ(?:ה?שעה\\s+|-\\s?)(\\d{1,2})(?::(\\d{2}))?\\s*עד\\s+(?:ה?שעה\\s+)?(\\d{1,2})(?::(\\d{2}))?${NOT_DAYS}`).exec(s) ?? /\bfrom\s+(\d{1,2})(?::(\d{2}))?\s+(?:to|until|till)\s+(\d{1,2})(?::(\d{2}))?(?!\d|\s*[ap]\.?m)/i.exec(s);
  if (m && !NUMBERING.test(s.slice(0, m.index)) && !MEASURE.test(s.slice(over(m)))) { const r = range(m); if (r) return r; }
  const pm = (h: string, min: string | undefined, half: string) => hm((+h % 12) + (/p/i.test(half) ? 12 : 0), +(min ?? 0));
  m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(s);
  if (m) { const r = one(pm(m[1], m[2], m[3] ?? m[6]), pm(m[4], m[5], m[6])); if (r) return r; }
  m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(s);
  if (m) { const r = one(pm(m[1], m[2], m[3])); if (r) return r; }
  m = /(?:בשעה\s+|ב-?\s?)(\d{1,2})(?::(\d{2}))?\s+(בבוקר|לפנות בוקר|בצהריים|אחר הצהריים|אחה"צ|אחה״צ|בערב|בלילה)/.exec(s);
  if (m) { const h = +m[1], r = one(hm(h < 12 && (/ערב|אח|לילה/.test(m[3]) || (/בצהריים/.test(m[3]) && h < 6)) ? h + 12 : h, +(m[2] ?? 0))); if (r) return r; }
  m = /(?<![\d./])(\d{1,2}):(\d{2})(?!\d|[./]\d)/.exec(s);
  if (m) { const r = one(hm(day(m[1], over(m)), +m[2])); if (r) return r; }
  m = /[בל]?שעה\s+(\d{1,2})(?![\d./:])/.exec(s) ?? /\bat\s+(\d{1,2})(?![\d./:]|\s*%)/i.exec(s);
  if (m) { const r = one(hm(day(m[1], over(m)))); if (r) return r; }
  if (/חצות(?! היום)|\bmidnight\b/i.test(s)) return { start: "23:59", end: "23:59" };
  return null;
}

/** When it closes: the hour after "until", else the end of a range, else the only hour there is. */
const UNTIL_AT = /(?:(?<![א-ת])(?:עד|לפני)|יאוחר מ|\b(?:by|until|till|before|due(?: at)?|than))[\s-]*(?:ל?ה?שעה\s+|ל-?|at\s+)?(?=\d{1,2}(?::\d{2})?(?![\d./]))/i;
function closing(s: string): MsgEvent["time"] {
  const u = UNTIL_AT.exec(s), t = u ? timeIn(s.slice(u.index + u[0].length).replace(/^(\d{1,2})(?!\d|:)/, "$1:00")) : null, all = t ?? timeIn(s);
  if (!all) return null;
  const single = !!t || !/:\d{2}\s*(?:[-–—]|עד|to|until|ל-?)\s*\d|בין\s+(?:השעות\s+)?\d|(?<![א-ת])מ-?\d{1,2}\s+עד|\bfrom \d/i.test(s), at = single ? all.start : all.end; return { start: at, end: at };
}

const EXAM = /מבחן|מבחנים (?=בעל|ייער|יתקיי|יהיו)|בחינ|בוחן|מועד [אבג](?=['׳\s,.:]|$)|\bquiz|\bexam|\bmidterm|\bfinal\b/i;
const HAND = /(?<![א-ת])שלחו(?![א-ת])|\bsend\b(?! (?:me|us) (?:questions|an email))|\bcloses\b|הגש(?:ה|ת)|להגיש|תגיש|יוגש|תוגש|מוגש|תאריך אחרון|דדליין|\bdue\b|\bdeadline\b|\bsubmit|\bsubmission\b|\bhand in\b/i;
const TASK = /תרגיל|גיליון|מטלה|עבודה|פרויקט|תרגילי|\bhomework\b|\bhw\s?\d*\b|\bassignment\b|\bproject\b|\bproblem set\b|\blab report\b|שיעורי בית/i;
const MEET = /קבלת קהל|(?<![א-ת])נפגשים(?![א-ת])|\bwe meet\b|\bjoin us\b|שעות (?:ה)?קבלה|שעת (?:ה)?קבלה|תרגול|הרצא[הת]|הרצאות|מפגש|פגישה|ניפגש|סדנ[הת]|שיעור(?!י)|מעבדה|וובינר|\boffice hours?\b|\blecture|\btutorial|\brecitation|\bmeeting|\bsession|\bclass\b|\blab\b(?! report)/i;
const MEET_FIRST = /(?:סדנ[הת]|מפגש|שיעור|תרגול|מרתון)\s+(?:ה)?חזרה|\breview (?:session|class)\b/i;
export function kindIn(s: string): PersonalKind {
  if (MEET_FIRST.test(s)) return "meeting";
  if (/(?:להירשם|הרשמה|ערעור|לערער|register|registration|appeal)/i.test(s)) return "task";
  return EXAM.test(s) ? "exam" : HAND.test(s) ? "homework" : MEET.test(s) ? "meeting" : TASK.test(s) ? "homework" : "task";
}

const EVENTISH = "הרצא[הת]|הרצאות|תרגול(?:ים)?|שיעור(?:ים)?|מעבד[הת]|שעות קבלה|שעת קבלה|מפגש|פגישה|סדנה|בוחן|מבחן|בחינה|לימודים";
// A meaning said and denied ("לא נדחה", "אין שינוי", "not cancelled") is taken out before looking for meanings.
const DENIED = new RegExp(`(?:לא|אינ[הו]|איננ[הו]|אין|בלי|ללא)\\s+(?:(?:תהיה|יהיה|יהיו|תינתן|תינתנה|ניתן|ניתנת|יינתנו|אוכל לתת|נוכל לתת|ניתנות|תהיינה|צפוי\\S*)\\s+)?(?:נדח\\S*|יידח\\S*|תידח\\S*|דחיי?\\S*|בוטל\\S*|מבוטל\\S*|יבוטל\\S*|תבוטל\\S*|ביטול\\S*|שינוי\\S*|הארכ\\S*|הוארכ\\S*|הוארך|הוזז\\S*|זז\\S*)|\\b(?:not|never|won't|isn't|no)\\s+(?:be\\s+|been\\s+|further\\s+|going to\\s+)?(?:cancel\\w*|postpon\\w*|mov(?:e|ed|ing)|extend\\w*|extensions?|reschedul\\w*|chang\\w*)`, "gi");
const CANCEL = new RegExp(`לא\\s+(?:תצא|ת?צא|ייצא|יצא|יצאו)\\s+לפועל|\\bwon't be (?:holding|having|teaching)\\b|(?<![א-ת])ביטול(?![א-ת])|מתבטל|לבטל|(?<![א-ת])[אנמ]בטל(?:ים)?(?![א-ת])|ביטלנו|(?<![א-ת])[וש]{0,2}אין\\s+(?:מחר\\s+|היום\\s+|השבוע\\s+)?ה?(?:${EVENTISH})(?![א-ת])|לא\\s+(?:תערך|תיערך|ת?ועבר|תועבר|יועבר|אעביר|אקיים|נערכת?|אוכל ללמד|אלמד|(?:תהיה|יהיה)(?=\\s*(?:$|[,.])))|אין צורך להגיע|נוותר על|מוותרים על|ירד(?:ה)? מה(?:לוח|מערכת|פרק)|הוסר(?:ה)? מה|(?<![א-ת])נופלת?(?![א-ת])|\\bcancel(?:s|l?ing|l?ation)?\\b|\\bwill not happen\\b|\\bnot taking place\\b|\\b(?:is|are) off\\b|\\bskipping\\b|\\bdropped\\b|\\bwon't be (?:an? |any )?(?:lecture|class|tutorial|recitation|lab|quiz|session|meeting)|בוטל|מבוטל|יבוטל|תבוטל|לא\\s+(?:תתקיים|יתקיים|יתקיימו|תתקיימנה|מתקיימ\\S*|מתקיים|נקיים|נפגש|ניפגש|ייער\\S*|תיערך|יהיו?\\s+(?:${EVENTISH})|תהיה\\s+(?:${EVENTISH}))|(?<![א-ת])אין\\s+(?:מחר\\s+|היום\\s+|השבוע\\s+)?(?:${EVENTISH})(?![א-ת])|\\bcancel+ed\\b|\\bcalled off\\b|\\bwill not (?:take place|be held|meet)\\b|\\bwon't (?:take place|be held|meet)\\b|\\bno (?:lecture|class|classes|tutorial|recitation|lab|office hours|session)\\b`, "i");
const MOVE = /שהי(?:ה|תה|ו) (?:אמור|צריך|צריכ)|ולא עד(?= )|\b(?:later|earlier) than planned\b|(?<![א-ת])זז(?:ה|ים|ות)?(?![א-ת])|מקדימ|(?<![א-ת])נקדים|הקדמנו|מעבירים|העברנו|נעביר את|מזיזים|הזזנו|(?:תאריך|מועד) (?:ה)?(?:חדש|מעודכן)|(?:תאריך|מועד)\S*\s(?:[^\d,]{0,28}\s)?(?:השתנה|עודכן|שונה)|(?<!אין )(?:חל )?שינוי ב(?:מועד|תאריך|זמן)|חל שינוי|שינינו את|(?<![א-ת])דחייה:|נקבע(?:ה|ו)? מחדש|מאוחר יותר|(?<![א-ת])אלא (?=ב|ל|מחר)|(?:ייערך|יתקיים|תתקיים|יהיה|תהיה) בסוף(?:ו של דבר)? (?=ב|מחר)|\bdelayed\b|\bbrought forward\b|\bshift(?:s|ing)\b|\breschedul(?:e|ing)\b|\bnew (?:date|time) (?:for|of)\b|\bchange of date\b|\bchanged the (?:date|time)\b|\brather than (?=on |next |\d|(?:sun|mon|tues|wednes|thurs|fri|satur)day)|\bwill now (?:take place|be)\b|\bwill be (?:held )?[^.]{3,40} instead\b(?! of)|\bpostpone\b|\bmove (?:the|our|your)\b|לדחות|דוחים|דחינו|דחיתי|להזיז|נדח(?:ה|ית|תה|ו)(?![א-ת])|[ית]ידח(?:ה|ו)|יידח|נדחים|הוזז|מוזז|[ית]וזז|(?<![א-ת])ש?עבר(?:ה|ו)?(?![א-ת])|(?<![א-ת])עובר(?:ת|ים|ות)?(?![א-ת])|(?<!לא )[יתמ]ועבר|הועבר|הוקדמ|הוקדם|יוקדם|תוקדם|שונה ל|תאריך חדש|מועד חדש|במקום(?= *(?:ב|ל|יום)?-?\s?(?:\d|יום))|ולא ב-?(?:\d|יום)|\brescheduled\b|\bmoved\b|\bpostponed\b|\bpushed\b|\bshifted\b|\binstead of (?=(?:on )?(?:\d|(?:sun|mon|tues|wednes|thurs|fri|satur)day|today|tomorrow|next|the (?:\d|original)))/i;
const MORE = /תאריך (?:ה)?יעד (?:ה)?(?:מעודכן|חדש)|(?:פתחנו|נפתחה?) מחדש(?=.*הגש)|\b(?:\d+|two|three|four|five|a few) more (?:days|hours|weeks)\b|(?<![א-ת])ארכה(?![א-ת])|האריכו|(?:הגשה|דדליין|להגשה)\S*\s(?:[^\d,]{0,24}\s)?עודכן|עדכנו את ה?(?:דדליין|מועד ההגשה)|(?:זמן|ימים|יומיים|שעות) נוס[פף](?!\S*.{0,15}(?:במבחן|בבחינה))|תוספת זמן(?!.{0,15}(?:במבחן|בבחינה|בבוחן))|הוספנו (?=זמן|שבוע|יום|יומיים|עוד|\d)|הגש(?:ה|ות) מאוחר(?!.*(?:(?<!ל)לא |אסור))|דחייה בהגשה|יתקבל\S* גם|להגיש (?:[^\d,]{0,24} )?גם (?=ב|עד|מחר)|ההגשה\S*\s(?:[^,]{0,30}\s)?(?:תישאר|נשארת) פתוחה|\bmore time\b|\bnow due\b|\bnew due date\b|\bstays? open\b|\blate submissions?\b(?!.*\bnot\b)|\bdue\b[^.]{0,20}\blater\b|\bgets?\b[^.]{0,14}\bmore\b|\badded\b(?=[^.]{0,14}(?:day|hour|week))|\bextra\b(?! office)(?=[^.]{0,14}(?:day|hour|week))|\bdeadline\b[^.]{0,30}\bis now\b|\bnow have until\b|הוארכ|הוארך|[יתמ]וארך|תוארכ|הארכ(?:ה|ת|תי|נו)|מאריכ|(?:מועד|תאריך) (?:ה)?הגשה (?:ה)?חדש|\bextended\b|\bextension\b|\bextra (?:time|days?|hours?)\b/i;
const GRADES = /(?<![א-ת])תוצאות(?![א-ת])|\bmarks\b|\bresults\b|\bgraded\b|\bgrading\b|(?<![א-ת])ו?ה?ציונ|(?<![א-ת])ו?ה?ציון(?![א-ת])|\bgrades?\b|\bscores?\b/i, OUT = /מוכנ(?:ים|ות)|מופיע|(?<![א-ת])יצאו|הוז[נן]|הזנו|העלינו|פרסמנו|(?:אפשר|ניתן|יכולים) (?:כבר )?לראות|מחכ(?:ה|ים) לכם|קיבלתם ציון|(?<![א-ת])יש (?:כבר )?ציונים|(?:ציונ\S*|תוצאות)[^.]{0,30} (?:כבר )?(?:ב(?:מודל|אתר|מערכת)|נמצאים|עודכנו)|\bentered\b|\bvisible\b|\bonline\b|\bare in\b|\bon (?:moodle|the (?:site|website))\b|\b(?:view|see|check) (?:your|moodle)\b|\bhas been graded\b|\bfinished grading\b|פורסמ|פורסם|התפרסמ|(?<![א-ת])על(?:ה|ו|תה)(?![א-ת])|הועלו|זמינ|\bposted\b|\bavailable\b|\bpublished\b|\breleased\b|\buploaded\b|\bare (?:out|up)\b/i;
/** An offer, not the news: "ניתן להגיע להרצאה של…". */
const OPTIONAL = /(?<!לא )(?<![א-ת])(?:ניתן|אפשר|תוכלו|יכולים|מוזמנים|מוזמנות)\s+(?:גם\s+)?(?:להגיע|להצטרף|להשלים|לבוא|להשתתף)|(?:אתם\s+)?מוזמנים להגיע|(?<![א-ת])לחלופין|במקום זאת (?:ניתן|אפשר)|(?<![א-ת])(?:מי|אלה|כל מי) ש(?:מעוניי[נן]\S*|רוצה|רוצים)|\byou (?:may|can|could|are welcome to) (?:also )?(?:attend|join|come)|\balternatively\b|\bthose who (?:wish|want)/i;
const SUB = /(?<![א-ת])(?:יחליפו|יחליף|תחליף|החליף|מחליפ(?:ה|ים|ות)|מחליף|החליפו?)(?![א-ת])|ממלאת? מקום|\bsubstitut(?:e|es|ing)\b|\b(?:will|is) (?:replac|cover|fill)\S* (?:in )?(?:for )?/i;
const PLACE = /(?<![א-ת])(?:ה?שינוי|החלפת|שונה|שונתה|הוחלפה?)\s+(?:ה?חדר|ה?כיתה|ה?מיקום|ה?אולם)|\broom change\b|\b(?:moves?|chang(?:es?|ing)) rooms?\b/i;
const WENT = /(?<![א-ת])ש?(?:עברה?|עוברת?|יעבור|תעבור|[הית]ועברה?|הוחלפה?|שונה)(?![א-ת])|\b(?:mov(?:e[ds]?|ing)|chang(?:e[ds]?|ing)|switch(?:ed|es))\b/i;
/** "302", "אולם 1", "Zoom". */
const ROOM_AT = /(?<![א-ת])[בלמה]?-?((?:חדר|כיתה|כיתת|אולם|אודיטוריום|בניין)\s+[^\s,;]+(?:\s+\d{1,3}(?![\d:.])|\s+(?:חדר|קומה)\s+\d+)?)|\b((?:room|hall|building|auditorium)\s+[^\s,;]+)/gi;
const ZOOM = /(?<![א-ת])(?:[בל]ה?)?זום(?![א-ת])|\b(?:on|to|via|over|in) zoom\b/i;
const CLOCK_TO = /(?:הוקד\S*|[יתמ]וקדם\S*|נדח\S*|[יתנ]ידח\S*|הוזז\S*|זז\S*|עבר\S*|הועבר\S*|\bmoved|\bpushed|\bshifted|\bpostponed)[^.]{0,40}?\s(?:ל(?:-?\s?(?=\d{1,2}:\d)|שעה\s)|to\s+(?=\d{1,2}(?::|\s*[ap]m)))/i, CLOCK_AT = /(?:[יתמ]תחיל\S*|\b(?:will )?starts?)[^.]{0,30}?(?:במקום|ולא|\binstead of|\brather than)/i;
/** What is different about a class that still takes place. */
function changeIn(s: string): Change | null {
  if (SUB.test(s)) return { what: "sub" };
  const lieu = /במקום|\binstead of/i.exec(s), rooms = [...(lieu ? s.slice(0, lieu.index) : s).matchAll(ROOM_AT)].map((m) => (m[1] ?? m[2]).replace(/[.:)]+$/, "")), location = ZOOM.test(s) ? "Zoom" : rooms.at(-1) ?? /\b(?:in|to) ((?:[A-Z]\S*\s)+(?:\d+\s)?)instead of/.exec(s)?.[1].trim();
  return location ? { what: "room", location } : PLACE.test(s) ? { what: "room" } : null;
}
/** Put off by a week or two without a date. */
const shiftOf = (s: string) => (/ל?שבוע (?:הבא|שאחרי)|\bto next week\b|\bby a week\b|(?<![א-ת])ב(?:עוד )?שבוע(?![א-ת])/i.test(s) ? 7 : /שבועיים|\btwo weeks\b/i.test(s) ? 14 : /(?<![א-ת])ביום(?=\s*(?:$|[,.]))|\bby a day\b/i.test(s) ? 1 : /ביומיים|\bby two days\b/i.test(s) ? 2 : 0);
const ASKS = /\?|^(?:האם|מתי|מישהו|מישהי|איפה|למה)(?![א-ת])|^(?:when|does|do|is|are|can|could|has anyone|anyone)\b/i;
const SHARED = /עלה לאתר|עלתה לאתר|הועל(?:ה|ו|תה)|העליתי|זמינ(?:ה|ים|ות)?|תוקנ|מצורפ|\buploaded\b|\bupdated\b|\bonline\b|\bavailable\b|\battached\b/i;
const DUTY = /\bregistration\b|יש ל|נא ל|חובה|תזכורת|לא לשכוח|חשוב|להירשם|הרשמה|ערעור|לערער|please|reminder|don'?t forget|important|must|register|appeal/i;

/** Days or hours of extra time: "48 שעות", "יומיים", "בשבוע", "24 hour". */
function amount(s: string): number | undefined {
  const m = new RegExp(`(?<![\\d./:])(${N})[\\s-]+(שעות|שעה|ימים|ימי|יום|שבועות|hours?|days?|weeks?)`, "i").exec(s);
  if (m) { const n = num(m[1]); return n * (/שע|hour/i.test(m[2]) ? 1 : /שבוע|week/i.test(m[2]) ? 168 : 24); }
  if (/יומיים/.test(s)) return 48;
  if (/לשבוע (?:הבא|שאחרי)|\bto next week\b/i.test(s)) return 168;
  if (/שבועיים/.test(s)) return 336;
  if (/(?<![א-ת])(?:ב|של |עוד |ל)?שבוע(?![א-ת])(?! ה)|\ba week\b/i.test(s)) return 168;
  return /(?<![א-ת])(?:ב|של |עוד )יום(?! \S+['׳]?)(?![א-ת])|\ba day\b/i.test(s) ? 24 : undefined;
}

const sentences = (text: string) => text.split(/\n+|(?<=[!?])\s+|(?<=[^\d\s]{2}|\d{2}:\d{2}|\d[./]\d{1,2})(?<!\b(?:prof|dr|mr|ms|mrs|no))\.\s+/i).map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length > 3);
const OLD_BEFORE = /(?:(?:אמור|צריך|צריכ)\S*\s+(?:\S+\s+)?(?:ב|ל)-?|ולא\s+עד\s+(?:ה-?)?|(?<![א-ת])של\s+(?:ה-?)?|(?:ה)?מתוכנ\S*\s+|(?<![א-ת])לא\s+(?:ב|ל)?-?|\brather than\s+(?:on\s+)?|\bplanned\s+(?:for\s+|on\s+)?|(?<![א-ת])(?:מ|מה)-?\s?|(?<![א-ת])מתאריך\s|ש?(?:נקבע|תוכנ)\S*\s+(?:ל|ב)-?|(?:ה)?מתוכנ\S*\s+(?:ל|ב)-?|במקום\s+(?:ב|ל)?-?|ולא\s+(?:ב|ל)?-?|(?<!extended |later )\bfrom\s+|\binstead of\s+(?:on\s+)?|\bnot\s+(?:on\s+)?)$/i;

/** One sentence. `subject` helps to know what it is about when the sentence itself does not say. */
function read(full: string, subject: string, ref: Date): MsgEvent[] {
  if (ASKS.test(full)) return [];
  if (/(?:אין|לא יהיו?|ללא) שינוי|נשאר(?:ת|ים)? (?:ב|כפי|כמו)|\bhas not changed\b|\bstays? on\b/i.test(full) && !/,.*(?:נדח|בוטל|moved|cancel)/i.test(full)) return []; // says that nothing changed
  const s = full.replace(DENIED, (x) => " ".repeat(x.length)).replace(/(?:שבוע|שנה|חודש|סמסטר|יום|שיעור|פעם)\s+ש?עבר(?:ה)?(?![א-ת])/g, (x) => " ".repeat(x.length)), denied = s !== full;
  const all = datesIn(s, ref); let clean = s; for (const f of all) if (f.endDate) clean = clean.slice(0, f.at) + " ".repeat(f.end - f.at) + clean.slice(f.end);
  const time = timeIn(clean);
  const own = kindIn(s), named = own !== "task" || TASK.test(s), kind = own !== "task" || /ערעור|לערער|הירשם|הרשמה|register|appeal/i.test(s) ? own : kindIn(subject);
  const quote = full.length > 220 ? `${full.slice(0, 217)}…` : full;
  const ev = (intent: Intent, x: Partial<MsgEvent> = {}, sure = 0.92): MsgEvent => ({ intent, kind, time, quote, confidence: Math.max(0.3, sure - (named ? 0 : 0.15) - (denied ? 0.1 : 0)), ...x });
  /** "עד 11:30" of something handed in is the moment it closes; of a class or an exam it is only its end, so the start is not known. */
  const timed = (kind: PersonalKind, part: string): Partial<MsgEvent> => {
    if (kind === "homework" || (kind === "task" && UNTIL_AT.test(part))) { const t = closing(part) ?? (part === clean ? null : closing(clean)); return { time: t, cutoff: t ? true : undefined }; }
    const t = timeIn(part), u = UNTIL_AT.exec(part);
    return { time: t && u && !/\d\s*(?:[-–—]|עד|to|until|till)\s*\d/i.test(part) && !timeIn(part.slice(0, u.index)) ? null : t };
  };
  const soft = (f?: Found) => (f?.soft ? 0.06 : 0);
  const isOld = (f: Found) => OLD_BEFORE.test(s.slice(0, f.at)) || !f.endDate && /^(?:מ|מה)יום/.test(s.slice(f.at)) && !/יאוחר\s*$/.test(s.slice(0, f.at));
  const out: MsgEvent[] = [];

  if (GRADES.test(s) && OUT.test(s) && !/ייפורסמ|יפורסמ|יעלו|תעלה|כשנסיים|עדיין|will be|\bnot\b[^.]*\byet\b|משקל|הרכב|נוסחת/i.test(s)) {
    out.push(ev("grades", { time: null }));
    const appeal = /ערעור|לערער|appeal|regrade/i.exec(s), f = appeal && all.find((x) => x.at > appeal.index && !isOld(x));
    if (f) out.push(ev("new", { kind: "task", date: f.date, endDate: f.endDate, ...timed("task", clean) }));
    return out;
  }
  const change = MEET.test(s) && !CANCEL.test(s.replace(/תועבר|יועבר|מועבר/g, "")) && !/בודק|\bgrader\b/i.test(s) ? changeIn(s) : null, went = change && (change.what === "sub" || WENT.test(s) || PLACE.test(s) || (change.location === "Zoom" && !time) || (!!change.location && /במקום|\binstead of/i.test(s)));
  if (went && all.length <= 1) return [ev("update", { kind: "meeting", date: all[0]?.date, time: null, change }, 0.9)];
  if (MEET.test(s) && !EXAM.test(s) && !HAND.test(s) && all.length <= 1) {
    const to = CLOCK_TO.exec(s), at = CLOCK_AT.test(s) ? timeIn(s) ?? timeIn(s.replace(/(?<=\bat |\bfrom |ב-?)(\d{1,2})(?=\s)/, "$1:00")) : to ? timeIn(s.slice(to.index + to[0].length).replace(/^(\d{1,2})(?!\d|:|\s*[ap]m)/i, "$1:00")) : null;
    if (at) return [ev("update", { kind: "meeting", date: all[0]?.date, time: at, change: { what: "time" } }, 0.88)];
  }
  const deadline = HAND.test(s) || (TASK.test(s) && !EXAM.test(s) && !MEET.test(s)), more = MORE.test(s) || (/עוד\s/.test(s) && /להגש|להגיש/.test(s) && !all.length && amount(s)), move = MOVE.exec(s);
  if (more || (move && deadline)) {
    const fresh = all.filter((f) => !isOld(f)), f = fresh.at(-1), first = move && fresh.length > 1 && /נדח|moved|pushed|הוזז/i.test(move[0]) ? fresh[0] : all.find(isOld);
    if (!f && move && /לשבוע (?:הבא|שאחרי)|\bto next week\b/i.test(s)) return [ev("extend", { kind: "homework", addHours: 168, shift: 7, time: null }, 0.8)];
    if (f) return [ev("extend", { kind: "homework", date: f.date, oldDate: first && first !== f ? first.date : undefined, ...timed("homework", clean) }, 0.92 - soft(f))];
    const h = amount(s);
    return h ? [ev("extend", { kind: "homework", addHours: h, time: null }, 0.85)] : [];
  }
  const shift = move && /נדח|[ית]ידח|דחי|דוחים|הוזז|postpon|pushed|moved/i.test(s) && named && all.length <= 1 && (!all.length || isOld(all[0]) || all[0].at < move.index || /של\s*$/.test(s.slice(0, all[0].at))) ? shiftOf(all.length ? s.slice(all[0].end) : s) : 0;
  if (shift && kind !== "task") {
    const from = all[0]?.date, to = from && new Date(from.getFullYear(), from.getMonth(), from.getDate() + shift);
    return [ev("move", { date: to, oldDate: from, shift: from ? undefined : shift, time: null }, 0.8)];
  }
  const cancel = CANCEL.exec(s);
  const again = cancel && all.length > 1 && /(?:ו|ש)?[תי](?:תקיי(?:ם|מו)|יער\S*|ועבר\S*)|במקום זאת|\binstead\b/i.exec(s.slice(cancel.index + cancel[0].length));
  if (move || (again && !new RegExp(`[,;]\\s*(?:${EVENTISH})`).test(s))) {
    const at = move?.index ?? cancel!.index, olds = all.filter(isOld);
    const fresh = all.filter((f) => !olds.includes(f)), before = !olds.length && fresh.length > 1 ? fresh.find((f) => f.at < at) : undefined;
    const to = fresh.filter((f) => f !== before).at(-1), from = olds[0] ?? before;
    if (to && !(from == null && to.at < at && /^(?:נדח|הוזז|postponed)/i.test(move?.[0] ?? "")) && (named || kind !== "task")) return [ev("move", { date: to.date, endDate: to.endDate, oldDate: from?.date }, 0.94 - (from ? 0 : 0.08) - soft(to))];
    if (move && /נדח|דח|postponed/i.test(move[0]) && all.length === 1 && named) return [ev("cancel", { date: all[0].date, putOff: true }, 0.75)]; // put off, no new date yet
    if (!cancel) return [];
  }
  // One thing per clause from here on; a clause with no date of its own lends its time to the others.
  const parts: string[] = [];
  for (const c of s.split(/(?<=[,;])\s+(?!\d)|\s+(?=אבל|אך|but )/i)) {
    if (parts.length && !(datesIn(parts.at(-1)!, ref).length && datesIn(c, ref).length && (kindIn(c) !== "task" || TASK.test(c)))) parts[parts.length - 1] += ` ${c}`; else parts.push(c);
  }
  for (const c of parts) {
    const dates = parts.length > 1 ? datesIn(c, ref) : all; let bare = c; for (const f of dates) if (f.endDate) bare = bare.slice(0, f.at) + " ".repeat(f.end - f.at) + bare.slice(f.end);
    const k0 = kindIn(c), k = k0 !== "task" ? k0 : kind;
    if (CANCEL.test(c)) {
      if (k === "task") continue;
      if (dates.length) for (const f of dates.slice(0, 4)) out.push(ev("cancel", { kind: k, date: f.date, time: null }, 0.92 - soft(f)));
      else out.push(ev("cancel", { kind: k, time: null }, 0.6));
      continue;
    }
    if (/לא\s+(?:יכלול|תכלול|כולל|יכסה)|(?:won't|not) (?:cover|include)/i.test(c)) continue;
    for (const f of dates.slice(0, 4)) {
      const lead = c.slice(0, f.at);
      const old = OLD_BEFORE.test(lead) || (!f.endDate && /^מ(?:ה)?יום/.test(c.slice(f.at)) && !/יאוחר\s*$/.test(lead));
      if (f.soft && /(?:^|\s)נפתחה?\s|^\s*(?:ה?הרשמה )?נפתח/.test(c.slice(f.end, f.end + 8)) || /(?:נפתחה?|נפתחו)\s+(?:\S+\s+)?$/.test(lead)) continue; // "היום נפתחה ההרשמה": when it was written, not when something happens
      if (old || /(?:של|מה?הרצאה של|מה?תרגול של)\s*$/.test(lead) || (/התקיימ|שהתקיים|שהוגש|הוגשה|נבדק|took place|was held/i.test(c))) continue;
      const until = /(?:עד|לא יאוחר|\bby|\bbefore|\bdue|\buntil)[^,;]{0,14}$/i.test(lead);
      if (SHARED.test(c) && !until) continue;
      if (k === "task" && !(DUTY.test(c) || (TASK.test(c) && until))) continue;
      if (!named && k0 === "task" && !until && !DUTY.test(c) && !time) continue; // the subject alone is not enough
      const held = /(?:בחינ\S*|מבחן|מבחנים|בוחן)\s[^,.]{0,50}(?:[יתנ]תקיי\S*|[יתנ]יער\S*|[יתנ]הי\S*)[^.]{0,40}$/.test(lead) ? "exam" : k; // the registration is a task, the exam itself is an exam
      out.push(ev("new", { kind: held, date: f.date, endDate: f.endDate, change: held === "meeting" ? change ?? undefined : undefined, ...timed(held, bare) }, 0.92 - soft(f)));
    }
  }
  return out;
}

/** What a whole message says, the clearest reading of each date once. */
export function understand(text: string, subject: string, ref: Date): MsgEvent[] {
  const all = sentences(`${text}\n${subject}`), offers: string[] = [];
  const main = all.flatMap((s) => { const m = OPTIONAL.exec(s); if (!m) return [s]; offers.push(s.slice(m.index)); const head = s.slice(0, m.index).replace(/[\s,;–-]+$/, ""); return head.length > 3 ? [head] : []; });
  const news = offers.length ? gather(main, subject, ref) : [], first = news.find((e) => e.intent === "cancel" || e.intent === "move" || e.intent === "update");
  // Next to a cancellation an offer is a remark on it. Without one ("אפשר להגיע לשעות הקבלה ב-4.1") it is what the message is about.
  if (!first) return gather(all, subject, ref);
  const o = offers.find((x) => timeIn(x)) ?? offers[0]; const own = datesIn(o, ref)[0]?.date; first.alt = { time: timeIn(o), ...(own ? { date: own } : {}), quote: o.length > 160 ? `${o.slice(0, 157)}…` : o };
  return news;
}
/** A class given instead of one that did not take place. */
export const MAKEUP = /השלמה|\bmake-?\s?up\b/i;
function gather(list: string[], subject: string, ref: Date): MsgEvent[] {
  const out: MsgEvent[] = [];
  for (const s of list) for (const e of read(s, subject, ref)) {
    // The same cancellation said twice, once without its date.
    if (e.intent === "cancel" && !e.date && out.some((x) => x.intent === "cancel" && x.date)) continue;
    // A make-up class on the very day of the cancelled one is a second thing, not more about the first.
    if (e.intent === "new" && MAKEUP.test(e.quote) && out.some((x) => x.intent === "cancel" && x.date && e.date && sameDay(x.date, e.date)) && e.time) { out.push(e); continue; }
    const twin = out.find((x) => (e.date && x.date ? sameDay(e.date, x.date) || (x.oldDate && sameDay(x.oldDate, e.date)) : x.intent === e.intent && (e.intent === "grades" || (!e.date && !x.date))));
    const put = e.intent === "new" ? out.find((x) => (x.putOff || x.shift) && x.kind === e.kind) : undefined;
    if (put && !twin) { Object.assign(put, { ...e, intent: "move", oldDate: put.date, putOff: undefined, shift: undefined }); continue; }
    if (!twin) out.push(e); else if (!twin.time && e.time && twin.intent !== "update" && e.intent !== "update") { twin.time = e.time; twin.cutoff = e.cutoff; }
    if (twin?.change && e.change?.location && !twin.change.location) twin.change = e.change;
  }
  return out;
}
export { sentences };
