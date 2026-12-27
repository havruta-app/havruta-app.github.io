/**
 * Which course an email belongs to. Several signs add up: the sender (a staff address or name), the course number
 * (Technion-style codes match in 8- and 6-digit forms), the course's name in any of the ways students write it
 * ("במבני נתונים", "חדוא"), and what the text is about (syllabus topics, open assignments). A course is named only
 * when it clearly leads; otherwise the student chooses, and the sender is remembered.
 */
import { phraseIn, subjectsIn, words } from "../algorithms/hebrewText";
import { codeForms } from "./codes";

export interface CourseSig {
  id: string; name: string; alias?: string; code?: string; shortname?: string; staff: string[];
  /** Names of the staff, syllabus topics and section titles, assignments, and senders the student assigned to it. */
  people?: string[]; topics?: string[]; tasks?: string[]; senders?: string[];
}
export interface MailLike { subject: string; preview: string; from: { address: string; name?: string }; orig?: { from?: { address: string; name?: string }; subject?: string } }

export { codeForms, courseCodeOf } from "./codes";

/** Words every course has, which say nothing about which one it is. */
const COMMON = new Set(words("תרגיל תרגילי תרגול בית שיעורי שיעור הרצאה הרצאות גיליון מטלה עבודה הגשה פתרון פתרונות מבחן בחינה בוחן מועד חזרה מבוא כללי הודעות חומר חומרי עזר שבוע נושא נושאים יחידה פרק חלק סילבוס מידע homework hw assignment exercise lab report week topic general introduction intro lecture tutorial exam quiz project solution solutions course part unit announcements הקלטות recordings קורס"));
const telling = (w: string) => !COMMON.has(w) && w.length > 2 && !/^\d+$/.test(w);
/** A course name without its level: "מבני נתונים 1", "חשבון … 1מ'", "משוואות … ח'". */
const core = (n: string) => { const w = words(n); while (w.length > 1 && /^(?:\d+\S?|\S)$/.test(w.at(-1)!)) w.pop(); return w; };
const level = (n: string) => /(?:^|\s)(\d)\S?(?=\s|$)/.exec(words(n).join(" "))?.[1];

interface Prepared { sig: CourseSig; codes: RegExp[]; names: string[][]; level?: string; subjects: Set<number>; topics: string[][]; tasks: string[][]; people: string[] }
const ready = new WeakMap<CourseSig, Prepared>();
function prepare(sig: CourseSig): Prepared {
  const hit = ready.get(sig); if (hit) return hit;
  const names = [sig.alias, sig.name].filter(Boolean) as string[];
  const parts = [...new Set(names.flatMap((n) => [n, ...n.split(/\s[-–—:|]\s|[()]/)]))].map(core).filter((w) => w.join("").length >= 4 && w.some(telling));
  const p: Prepared = {
    sig, names: parts, level: level(sig.name), subjects: new Set(names.flatMap((n) => [...subjectsIn(n).keys()])),
    codes: codeForms(sig.code ?? "").map((f) => new RegExp(`(^|\\D)${f}(\\D|$)`)),
    topics: (sig.topics ?? []).map(words).filter((w) => w.length <= 5 && w.some(telling)).slice(0, 80), tasks: (sig.tasks ?? []).map((t) => words(t).filter(telling)).filter((w) => w.length && w.length <= 4).slice(0, 40),
    people: (sig.people ?? []).map((n) => words(n).join(" ")).filter((n) => n.includes(" ")),
  };
  ready.set(sig, p); return p;
}

/** The name in a text, less when another level is written after it ("חדו״א 2" is not calculus 1). */
function named(p: Prepared, text: string[], subjects: Map<number, number>): number {
  let s = 0;
  for (const n of p.names) { const f = phraseIn(n, text); s = Math.max(s, f && (n.length > 1 || n[0].length > 4 ? 3 * f : 2.4 * f)); }
  for (const [i, f] of subjects) if (p.subjects.has(i)) s = Math.max(s, 2.6 * f);
  if (s && p.level) {
    const at = text.findIndex((_, i) => [...p.names].some((n) => phraseIn(n, text.slice(i, i + n.length)))), end = at < 0 ? -1 : at + (p.names.find((n) => phraseIn(n, text.slice(at, at + n.length)))?.length ?? 1);
    const after = at >= 0 ? text[end] : text.find((w, i) => i > 0 && i < 4 && /^\d$/.test(w) && telling(text[i - 1]));
    if (after && /^\d$/.test(after) && after !== p.level) s *= 0.4;
  }
  return s;
}

/** Selling, hiring and inviting: a course's name in it does not make it the course's mail. */
const AD = /מבצע(?![א-ת])|(?<![א-ת])הנחה (?:ל|של|על|ב)|(?:שיעור|מורה|מתרגל)\S* פרטי|דרוש(?:ים|ה)?(?![א-ת])|במחיר|למכירה|קורס מקוון|פסיכומטרי|\bsale\b|% off|\bdiscount\b|\bhiring\b|\bcolloquium\b|\btutor\b/i;
interface Read { subject: string[]; preview: string[]; inSubject: Map<number, number>; inPreview: Map<number, number>; digits: string; from: string; who: string; bulk: boolean }
const readMail = (m: MailLike): Read => ({
  subject: words(m.subject), preview: words(m.preview.slice(0, 1500)), inSubject: subjectsIn(m.subject), inPreview: subjectsIn(m.preview.slice(0, 1500)),
  digits: ` ${`${m.subject} ${m.preview}`.replace(/(\d)[\s-](?=\d)/g, "$1")} `, from: m.from.address.toLowerCase(), who: words(m.from.name ?? "").join(" "),
  bulk: AD.test(m.subject) || /^(?:no-?reply|news|info|sales?|shop|marketing|promo|service)@/i.test(m.from.address) && !/\.(?:ac\.[a-z]{2}|edu)$/i.test(m.from.address),
});

function score(m: Read, p: Prepared): number {
  let s = 0;
  if (m.from && p.sig.staff.some((x) => x.toLowerCase() === m.from)) s += 3;
  else if (m.who && p.people.includes(m.who)) s += 2.4;
  if (m.from && p.sig.senders?.includes(m.from)) s += 2.4;
  if (p.codes.some((re) => re.test(m.digits))) s += 3;
  s += Math.max(named(p, m.subject, m.inSubject), 0.5 * named(p, m.preview, m.inPreview));
  let about = 0;
  for (const t of p.topics) about += Math.max(phraseIn(t, m.subject) * (t.length > 1 ? 2 : 1), phraseIn(t, m.preview) * (t.length > 1 ? 1 : 0.5));
  for (const t of p.tasks) about += phraseIn(t, m.subject);
  s += Math.min(2.4, about);
  return m.bulk ? s - 1.5 : s;
}

const ENOUGH = 1.7, LEAD = 0.75;
/** Every course with something in its favour, best first. */
export function rankCourses(m: MailLike, courses: CourseSig[]): { id: string; score: number }[] {
  // A forwarded email is judged by its original sender and subject too.
  const reads = [readMail(m), ...(m.orig ? [readMail({ ...m, from: m.orig.from ?? m.from, subject: m.orig.subject ?? m.subject })] : [])];
  return courses.map((c) => { const p = prepare(c); return { id: c.id, score: Math.max(...reads.map((r) => score(r, p))) }; }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
}
/** The course, or null when none is a clear match. */
export function courseOf(m: MailLike, courses: CourseSig[]): string | null {
  const [a, b] = rankCourses(m, courses);
  return a && a.score >= ENOUGH && a.score - (b?.score ?? 0) >= LEAD ? a.id : null;
}
