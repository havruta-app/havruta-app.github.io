/**
 * Finds past exams and their solutions in a course's own Moodle files: looks through every section,
 * folder, file, link and page, scores each one on several signals (exam words in Hebrew and
 * English, years incl. Hebrew years like תשפ"ד and Technion codes like 202301, semester, exam date
 * "moed"), drops homework/lecture look-alikes, and pairs each exam with its solution.
 * Pure: no network, no database. Tests: tests/pastExams.test.ts.
 */
import type { CourseSection } from "../db/db";

export type Moed = "a" | "b" | "c" | "special" | "midterm" | "other";
export type FoundType = "exam" | "solution" | "both";
export type Sem = "a" | "b" | "summer";
export interface FoundExam {
  id: string; fileName: string; fileUrl: string; moduleName: string; sourceSection: string;
  year?: number; semester?: Sem; moed: Moed; type: FoundType; score: number;
}
export interface ExamGroup { key: string; year?: number; semester?: Sem; moed: Moed; exam?: FoundExam; solution?: FoundExam; extras: FoundExam[] }

const EXAM = /(מבחן|מבחנ|בחינ|בוחן|מועד|exam|midterm|final|moed|test\b|quiz)/i;
const PAST = /(מבחני\s*עבר|מבחנים\s*(קודמים|משנים)|בחינות\s*(קודמות|עבר)|past\s*exams?|old\s*exams?|previous\s*exams?)/i;
const SOLUTION = /(פתרון|פתרונות|פיתרון|תשובות|solution|solutions|\bsol\b|answers?|answer\s*key|\bkey\b|_sol\b|-sol\b)/i;
const BOTH = /(עם\s*פתרון|כולל\s*פתרון|ו?פתרון\s*מלא|with\s*solutions?|and\s*solutions?|solved)/i;
const HOMEWORK = /(תרגיל\s*בית|תרגילי\s*בית|ש["״]?ב\b|homework|\bhw\s*\d|\bhw\b|assignment|גיליון|wet|רטוב|יבש|dry\b|project|פרויקט|מעבדה|lab\b)/i;
const LECTURE = /(הרצאה|הרצאות|תרגול|תרגולים|lecture|tutorial|recitation|slides|מצגת|שקפים|notes|סיכום|syllabus|סילבוס|דף\s*נוסחאות|formula\s*sheet|cheat\s*sheet)/i;
const VIDEO = /\.(mp4|mov|m4v|webm|mkv)$/i;
const DOC = /\.(pdf|docx?|odt|zip|rar|7z|png|jpe?g)$/i;

const HEB: Record<string, number> = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ך: 20, ל: 30, מ: 40, ם: 40, נ: 50, ן: 50, ס: 60, ע: 70, פ: 80, ף: 80, צ: 90, ץ: 90, ק: 100, ר: 200, ש: 300, ת: 400 };

/** A Hebrew year (תשפ"ד, תשפ״ה, תשע"ט) as the Gregorian year its academic year ends in (5784 → 2024). */
export function hebrewYear(s: string): number | undefined {
  const m = s.match(/(?:^|[^א-ת])(ת[שר][א-ת]?["״׳']?[א-ת])(?=$|[^א-ת])/);
  if (!m) return;
  const v = [...m[1].replace(/["״׳']/g, "")].reduce((x, c) => x + (HEB[c] ?? 0), 0);
  const y = 5000 + v - 3760;
  return y >= 1995 && y <= 2040 ? y : undefined;
}

export function parseYear(s: string, now = new Date().getFullYear()): { year?: number; semester?: Sem } {
  const tech = s.match(/(?<!\d)(20[0-4]\d)0([123])(?!\d)/); // Technion semester code: 202301 = winter 2023/24
  // The academic year 2023/24 (code 2023xx) is shown as 2024, like the Hebrew year תשפ"ד.
  if (tech) return { year: +tech[1] + 1, semester: tech[2] === "1" ? "a" : tech[2] === "2" ? "b" : "summer" };
  const acad = s.match(/(?<!\d)(20[0-4]\d)\s*[-–/_]\s*(20[0-4]\d|\d{2})(?!\d)/);
  if (acad) { const b = acad[2].length === 2 ? 2000 + +acad[2] : +acad[2]; if (b === +acad[1] + 1) return { year: b }; }
  const g = [...s.matchAll(/(?<!\d)(199\d|20[0-4]\d)(?!\d)/g)].map((m) => +m[1]).filter((y) => y <= now + 1);
  if (g.length) return { year: Math.max(...g) };
  const h = hebrewYear(s);
  if (h) return { year: h };
  return {};
}

export function parseSemester(s: string): Sem | undefined {
  if (/(חורף|winter|fall|autumn|סמסטר\s*א['׳]?(?![א-ת])|semester\s*a\b|sem\s*a\b)/i.test(s)) return "a";
  if (/(אביב|spring|סמסטר\s*ב['׳]?(?![א-ת])|semester\s*b\b|sem\s*b\b)/i.test(s)) return "b";
  if (/(קיץ|summer)/i.test(s)) return "summer";
}

export function parseMoed(s: string): Moed {
  if (/(בוחן\s*אמצע|אמצע\s*סמסטר|midterm|mid-term|mid\s*term|בוחן)/i.test(s)) return "midterm";
  if (/מועד\s*מיוחד|special\s*(term|moed|session)/i.test(s)) return "special";
  const he = s.match(/מועד\s*['"״׳]?([אבגד])(?![א-ת])/);
  if (he) return ({ א: "a", ב: "b", ג: "c", ד: "special" } as const)[he[1] as "א"];
  const en = s.match(/(?:moed|term|session|מועד)[\s_.-]*([abc])(?![a-z])/i);
  if (en) return en[1].toLowerCase() as Moed;
  if (/(?:^|[\s_.-])([AB])(?:[\s_.-]|\.pdf|$)/.test(s) && EXAM.test(s)) return (s.match(/(?:^|[\s_.-])([AB])(?:[\s_.-]|\.pdf|$)/)![1].toLowerCase()) as Moed;
  return "other";
}

/** How much a single file looks like a past exam (or its solution), and what it is. */
export function scoreCandidate(fileName: string, moduleName: string, sectionName: string, now?: number) {
  const own = `${moduleName} ${fileName}`.replace(/[_]+/g, " ");
  const all = `${sectionName} ${own}`;
  let score = 0;
  // "Solution" is read from the file's own name: a folder called "Exams and solutions" holds both kinds.
  const name = fileName.replace(/[_]+/g, " ");
  const examWord = EXAM.test(own), pastHere = PAST.test(all), sol = SOLUTION.test(name);
  if (examWord) score += 3;
  if (PAST.test(own)) score += 2;
  if (pastHere) score += 2;
  if (EXAM.test(sectionName)) score += 1;
  const { year, semester: s1 } = parseYear(all, now);
  const semester = s1 ?? parseSemester(all);
  const moed = parseMoed(own);
  if (year) score += 2;
  if (semester) score += 1;
  if (moed !== "other") score += 2;
  if (sol && (examWord || pastHere)) score += 1;
  if (DOC.test(fileName)) score += 0.5;
  if (VIDEO.test(fileName)) score -= 6;
  // Homework and lecture files often carry years and "solution" too: hold them back unless the file itself says exam.
  if (HOMEWORK.test(own)) score -= examWord ? 2 : 5;
  if (LECTURE.test(own)) score -= examWord ? 1 : 4;
  const isExamish = examWord || pastHere || (moed !== "other" && !!year);
  const type: FoundType = sol ? (BOTH.test(name) ? "both" : "solution") : "exam";
  return { score, isExamish, year, semester, moed, type };
}

export function findPastExams(sections: Pick<CourseSection, "name" | "modules">[], now?: number): FoundExam[] {
  const out: FoundExam[] = [];
  const seen = new Set<string>();
  for (const s of sections) for (const m of s.modules) {
    const files = m.files?.length ? m.files.map((f) => ({ name: f.filename, url: f.fileurl })) : m.url && /^(url|page|resource)$/.test(m.modname) ? [{ name: m.name, url: m.url }] : [];
    for (const f of files) {
      const r = scoreCandidate(f.name, m.files?.length ? m.name : "", s.name, now);
      if (!r.isExamish || r.score < 4) continue;
      const id = `${m.id}:${f.name}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, fileName: f.name, fileUrl: f.url, moduleName: m.name, sourceSection: s.name, year: r.year, semester: r.semester, moed: r.moed, type: r.type, score: r.score });
    }
  }
  return out;
}

const MOED_ORDER: Moed[] = ["a", "b", "c", "special", "midterm", "other"];

/** Group by year, semester and exam date, and put each exam next to its solution. */
export function pairExams(found: FoundExam[]): ExamGroup[] {
  const groups = new Map<string, ExamGroup>();
  for (const f of found) {
    const key = `${f.year ?? "?"}|${f.semester ?? "?"}|${f.moed}`;
    const g = groups.get(key) ?? { key, year: f.year, semester: f.semester, moed: f.moed, extras: [] };
    if (f.type === "solution") { if (!g.solution) g.solution = f; else g.extras.push(f); }
    else if (!g.exam) g.exam = f; else g.extras.push(f);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || (a.semester ?? "z").localeCompare(b.semester ?? "z") || MOED_ORDER.indexOf(a.moed) - MOED_ORDER.indexOf(b.moed));
}
