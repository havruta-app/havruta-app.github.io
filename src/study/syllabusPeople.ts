/** The people and the links of a syllabus: who teaches, how to reach them, and where the course lives. Used by syllabusParse. */
import { nameTokens, type StaffPerson } from "../courses/staffMatch";
import type { LinkFound } from "./syllabusParse";

type Role = "lecturer" | "ta";
const ROLE = /^(?:(?:שם|פרטי)\s+)?(?:ה?(מרצ(?:ה|ים|ות|י)|מורה|מרכז(?:ת)?)|ה?(מתרגל(?:[/.]?ת|ים|ות|י)?|עוזר(?:ת|י)?\s+הוראה|בודק(?:ת|ים)?)|(lecturers?|instructors?|professors?|teachers?|course coordinator)|((?:head |course )?(?:tas?|teaching assistants?|tutors?|graders?)))(?![א-תa-z])((?:\s+(?:ה?קורס|ה?אחראי(?:ת|ם)?|ה?ראשי(?:ת)?|בקורס|in charge|name))*)\s*(?:\([^)]{0,20}\))?\s*([:\-–|]|$)\s*/i;
const STAFF_HEAD = /^(?:\d+[.)]\s*)?(?:סגל(?: ה?(?:קורס|הוראה))?|צוות(?: ה?(?:קורס|הוראה))?|(?:course |teaching )?staff|contact(?: information| details)?|פרטי (?:קשר|התקשרות)|שעות קבלה|office hours)\s*:?$/i;
const TITLE = /^(?:פרופ(?:סור|['׳’])?|ד["״'׳’]{1,2}ר|ד(?:וקטו)?ר['׳’]?|מר|גב['׳’]|prof(?:essor|\.)?|dr\.?|mr\.?|ms\.?|mrs\.?)(?=\s)\s*/i;
const MAIL = /[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+/, MAIL_WORD = /(?:כתובת\s+)?(?:דוא["״]ל|דואל|מייל|אי-?מייל|e-?mail|mail)\s*:?/gi;
const HOURS = /(?:שעו?ת?\s+(?:ה?קבלה|קבלת קהל)|קבלת קהל|office\s+hours?|reception(?: hours?)?)\s*[:\-–]?\s*/i;
const ROOM = /(?:^|[\s(])(?:ב?חדר|ב?משרד|room|office|rm\.?)(?!\s+hours?)\s*(?:מס['׳]?\s*)?[:\-–]?\s*([^,;()|]{1,50})/i;
const BUILDING = /(?:^|[\s(])(?:ב?בניין|ב?בנין|building|bldg\.?)\s*[:\-–]?\s*([^,;()|]{1,50})/i;
const DAY = /(?:יום|ימי|בימי|ביום)\s+[א-ש]|(?<![א-ת])[א-ו]['׳](?![א-ת])|\b(?:sun|mon|tue|wed|thu|fri)[a-z]*\b/i, CLOCK = /(?<!\d)(?:[01]?\d|2[0-3])[:.][0-5]\d|\d{1,2}\s*[-–]\s*\d{1,2}(?!\d|[./])|\b\d{1,2}\s*(?:am|pm)\b/i;
const BY_APPOINTMENT = /ב?תיאום(?: מראש)?|by appointment/i;
/** Words no person is called by. */
const NOT_NAME = /%|\d|שעות|קבלה|קורס|ציון|מבחן|בחינה|תרגיל|הרצא|תרגול|סמסטר|נקודות|חדר|בניין|משרד|טלפון|פקולט|אוניברסיט|מחלק|ייקבע|יפורסם|באתר|course|grade|exam|home ?work|lecture|semester|credit|office|room|phone|faculty|universit|department|tba|announce|website|the |link/i;
const trim = (s: string) => s.replace(/^[\s\-–—•*·▪●:,;|()/]+|[\s\-–—:,;|(/]+$/g, "").trim();

function personName(raw: string, loose = false): string | null {
  const s = trim(raw.replace(MAIL_WORD, " ")).replace(/\s+/g, " ").replace(/\)$/, ""), words = nameTokens(s), titled = TITLE.test(`${s} `);
  if (s.length > 60 || NOT_NAME.test(s) || !words.length || words.length > 5 || !/[א-תa-z]{2}/i.test(s)) return null;
  // One word is a name only with a title, or where a name is expected.
  if (words.length === 1 && !titled && !loose) return null;
  if (!titled && /^[a-z]/.test(s)) return null;
  return s;
}

export function staffIn(lines: string[]): StaffPerson[] {
  const out: StaffPerson[] = [], hebrew = lines.some((l) => /[א-ת]{3}/.test(l));
  const roleName = (r: Role) => (hebrew ? (r === "ta" ? "מתרגל/ת" : "מרצה") : r === "ta" ? "TA" : "Lecturer");
  let cur: StaffPerson | null = null, role: Role | null = null, near = 0, section = false, wantHours = false;
  const start = (name: string) => { cur = { name, ...(role ? { role: roleName(role) } : {}) }; out.push(cur); near = 4; wantHours = false; };
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    if (l.length > 400) { near = 0; continue; }
    if (STAFF_HEAD.test(l)) {
      if (HOURS.test(l) && cur && near > 0) wantHours = true; else { section = true; role = null; }
      near = Math.max(near, 0); continue;
    }
    const m = l.match(ROLE), lead = !!m && (!!m[6] || m[0].length === l.length || TITLE.test(l.slice(m[0].length)));
    if (m && lead) { role = m[2] || m[4] ? "ta" : "lecturer"; l = l.slice(m[0].length); near = 4; cur = null; if (!l) { section = true; continue; } }
    else if (/^(?:\d+[.)]\s*)?(?:הרכב|חישוב|ציון|נושאי|ביבליוגרפיה|מועד|מבחן|שבוע|תיאור|מטרת|grading|topics|week|exams?|textbook|description)(?![א-תa-z])/i.test(l)) { section = false; near = 0; role = null; cur = null; }
    const titled = TITLE.test(l), hasMail = MAIL.test(l), hours = HOURS.test(l);
    if (!lead && !titled && !hasMail && !hours && !section && near <= 0) continue;
    near--;
    const zoom = l.match(/https:\/\/[\w.-]*zoom\.us\/\S+|https:\/\/meet\.google\.com\/\S+/i)?.[0].replace(/[).,;]+$/, "");
    if (zoom) l = l.replace(zoom, " ");
    l = l.replace(/https?:\/\/\S+/g, " ");
    // "Cohen, Dana": one person whose last name comes first.
    const flip = lead && l.match(/^\s*([\p{L}'׳-]+),\s*([\p{L}'׳-]+)\s*(?=$|[,;(–-])/u);
    if (flip && !TITLE.test(`${flip[2]} `) && !TITLE.test(`${flip[1]} `) && !NOT_NAME.test(flip[0]) && !(role === "ta" && /(?:ים|ות|י|s)\s*[:\-–|]?\s*$/i.test(m![0]))) l = `${flip[2]} ${flip[1]}${l.slice(flip[0].length)}`;
    for (const piece of l.split(/[,;|]|\s[–—-]\s|\s+(?:ו(?=(?:פרופ|ד["״'׳]|מר\s|גב))|and\s|&\s)|[()]/)) {
      let s = piece.trim(); if (!s) continue;
      const mail = s.match(MAIL)?.[0].replace(/\.$/, "");
      if (mail) s = s.replace(mail, " ").replace(MAIL_WORD, " ");
      let when = "";
      const h = s.match(HOURS);
      if (h) { when = trim(s.slice(h.index! + h[0].length)); s = s.slice(0, h.index); wantHours = !when; near = Math.max(near, 2); }
      const at = `${s} ${when}`, place = [at.match(BUILDING)?.[1], at.match(ROOM)?.[1]].filter(Boolean).map((x) => trim(x!)).join(" ");
      if (place) { when = trim(when.replace(BUILDING, " ").replace(ROOM, " ")); s = s.replace(BUILDING, " ").replace(ROOM, " "); }
      if (!h && (DAY.test(s) && CLOCK.test(s) || BY_APPOINTMENT.test(s) || (cur && CLOCK.test(s) && ((cur as StaffPerson).hours ?? "").length > 0) || (wantHours && DAY.test(s))) && !/הרצא|תרגול|שיעור|lecture|tutorial|class/i.test(piece)) { if (wantHours || section || cur && (cur as StaffPerson).hours || BY_APPOINTMENT.test(s)) when = trim(s); s = ""; }
      const name = s.trim() ? personName(s, lead && !titled ? false : titled) : null;
      if (name && (lead || titled || section || hasMail) && !/^(?:zoom|זום)$/i.test(name)) start(name);
      if (mail) {
        // An address on its own line belongs to the person just named; a second one to the line above it.
        if (cur && !(cur as StaffPerson).email) (cur as StaffPerson).email = mail;
        else { const above = lines[i - 1] ?? "", who = /@|\d/.test(above) ? null : personName(above.replace(ROLE, "")); cur = { name: who ?? "", email: mail, ...(role ? { role: roleName(role) } : {}) }; out.push(cur); near = 3; }
      }
      const p = cur as StaffPerson | null;
      if (p && when) { p.hours = p.hours && !p.hours.includes(when) ? `${p.hours}, ${when}`.slice(0, 100) : when; wantHours = false; near = Math.max(near, 2); }
      if (p && place && !p.room) p.room = place;
    }
    if (zoom && cur) (cur as StaffPerson).zoom ??= zoom;
  }
  return out;
}

const SITES: [RegExp, string][] = [
  [/piazza\.com$/, "Piazza"], [/github\.(?:com|io)$/, "GitHub"], [/gitlab/, "GitLab"], [/webwork/, "WebWork"], [/panopto/, "Panopto"], [/gradescope\.com$/, "Gradescope"], [/(?:^|\.)moodle/, "Moodle"],
  [/discord\.(?:gg|com)$/, "Discord"], [/slack\.com$/, "Slack"], [/whatsapp\.com$/, "WhatsApp"], [/youtube\.com$|youtu\.be$/, "YouTube"], [/overleaf\.com$/, "Overleaf"], [/edstem\.org$/, "Ed"], [/drive\.google\.com$/, "Google Drive"], [/codeocean|repl\.it|replit\.com$/, "Replit"],
];
export function linksIn(lines: string[]): LinkFound[] {
  const out: LinkFound[] = [];
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/(?:https:\/\/|\bwww\.)[^\s<>"'״,;]+|(?<![\w@./-])(?:piazza\.com|github\.com|gradescope\.com)\/[^\s<>"'״,;]+/gi)) {
      const raw = m[0].replace(/[).\]:]+$/, ""), url = /^https:/i.test(raw) ? raw : `https://${raw}`;
      let host = ""; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { continue; }
      if (/zoom\.us$|meet\.google\.com$/.test(host) || !host.includes(".")) continue;
      const before = trim(l.slice(0, m.index).replace(/https?:\/\/\S+/g, " ").split(/[;|]|\.\s/).pop() ?? ""), above = trim(lines[i - 1] ?? "");
      const own = before.length > 1 && before.length <= 60 ? before : !before && above.length > 1 && above.length <= 40 && !/[%@\d]|https?:/.test(above) ? above : "";
      out.push({ title: own || SITES.find(([re]) => re.test(url.includes("webwork") ? "webwork" : host))?.[1] || host, url });
    }
  });
  return out;
}
