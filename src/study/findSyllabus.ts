/** Finds the syllabus among a course's Moodle materials by name, in Hebrew and English. Pure: nothing is downloaded here. */
import type { CourseSection } from "../db/db";
import { htmlToText } from "../notes/myFiles";
import { kindOf } from "./extract";

export interface SyllabusSource {
  id: string; title: string; where: string; score: number;
  /** Written in Moodle itself (a label, a page's description, a section's summary). */
  text?: string;
  file?: { filename: string; fileurl: string };
  /** Something the app can't read (a link to another site, an old .doc): the student opens it. */
  url?: string;
}
/** From this score up the name says it is the syllabus, and it is read without asking. */
export const SURE = 60;

const norm = (s: string) => s.normalize("NFC").replace(/[\u0591-\u05C7\u200e\u200f]/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-–—־+.]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
const SYLLABUS = /סי?לא?בוס|syll?ab(?:us|i)/;
const ABOUT = new RegExp([
  "מידע כללי", "חוברת ה?קורס", "חוברת מידע", "מידע (?:על|לגבי|אודות) הקורס", "מידע לסטודנט", "דף ה?מידע", "דף ה?קורס", "פרטי ה?קורס", "(?:נהלי|נוהלי|נהלים|דרישות|חובות|מבנה|תיאור|תאור) ה?קורס", "תו?כנית ה?(?:קורס|לימודים)", "(?:הרכב|מרכיבי|חישוב|קביעת) ה?ציון", "(?:על|אודות) הקורס", "מנהלות", "מנהלה", "אדמיניסטרציה",
  "general info", "(?:course|class|module) (?:info|outline|description|overview|polic|details|plan|guide|handbook|logistics|requirements|structure)", "info(?:rmation)? sheet", "about (?:the|this) (?:course|class)", "administrivia", "logistics", "grading (?:policy|scheme)",
].join("|"));
const MAYBE = /^(?:כללי|מידע|הסברים|פתיחה|general|info|information|introduction|welcome|ברוכים הבאים)$/;
/** Things that mention the course's name or the word but are something else. */
const NOT = /פתרו|תרגיל|גיליון|מבחן|מבחני|בחינה|בחינות|מטלה|שקפים|הקלט|solution|homework|assignment|\bhw ?\d|\bexam|quiz|slides|recording/;

export function nameScore(name: string): number {
  const n = norm(name.replace(/\.[a-z0-9]{2,5}$/i, ""));
  const base = SYLLABUS.test(n) ? 100 : ABOUT.test(n) ? 70 : MAYBE.test(n) ? 30 : 0;
  return base && NOT.test(n) ? base - 50 : base;
}
/** Text worth reading: long enough, and it speaks about grades, exams or the people in charge. */
const useful = (s: string) => s.length >= 40 && /%|ציון|מבחן|בחינה|מרצה|נושאי|grade|exam|lecturer|instructor|topics|@/i.test(s);

export function findSyllabus(sections: CourseSection[]): SyllabusSource[] {
  const out: SyllabusSource[] = [];
  sections.forEach((sec, i) => {
    const inSec = nameScore(sec.name), summary = htmlToText(sec.summary ?? "");
    // The opening section's text often is the course information, whatever it is called.
    if (useful(summary)) out.push({ id: `s:${sec.id}`, title: sec.name, where: "", score: Math.max(inSec, i === 0 ? 40 : 0), text: summary });
    for (const m of sec.modules) {
      const inMod = nameScore(m.name), files = m.files ?? [], near = Math.max(inMod ? inMod - 5 : 0, inSec >= SURE ? inSec - 35 : 0);
      const text = htmlToText(m.description ?? "");
      if (useful(text)) out.push({ id: `d:${m.id}`, title: m.name, where: sec.name, score: Math.max(inMod, near) || (i === 0 && m.modname === "label" ? 35 : 0), text });
      for (const [k, f] of files.entries()) {
        const page = m.modname === "page", own = page ? 0 : nameScore(f.filename), other = !page && !own && NOT.test(norm(f.filename));
        // A page's main file is index.html; its pictures and attachments aren't the page.
        if (page && !/^index\.html?$/i.test(f.filename)) continue;
        const score = Math.max(own, other ? 0 : near), readable = m.modname !== "url" && !!kindOf(f.filename);
        out.push({ id: `f:${m.id}:${k}`, title: page || m.modname === "url" ? m.name : f.filename, where: sec.name, score, ...(readable ? { file: { filename: f.filename, fileurl: f.fileurl } } : { url: f.fileurl }) });
      }
      if (!files.length && !text && inMod && m.url) out.push({ id: `u:${m.id}`, title: m.name, where: sec.name, score: inMod, url: m.url });
    }
  });
  return out.filter((c) => c.score > 0).sort((a, b) => b.score - a.score).slice(0, 8);
}
