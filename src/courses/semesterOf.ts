/**
 * Which semester a course belongs to. Moodle has no such field: only names, dates and a category, and the start date is often
 * just the day the site was made. So, from the surest sign to the weakest: what the name says, the middle of the course's dates, its start.
 * The room of a course (courseHash) keeps using the start date alone, so that everyone in the course lands in the same room.
 */
import { semesterFromStart } from "../crypto/hash";

type Term = "A" | "B" | "S";
export interface SemesterClues { startdate?: number; enddate?: number; names: (string | undefined)[]; /** Institution id: some write the semester in the course code. */ site?: string }
export const isSemester = (s: unknown): s is string => typeof s === "string" && /^\d{4}[ABS]$/.test(s);

const L = "(?<![\\p{L}\\p{N}])", R = "(?![\\p{L}\\p{N}])";
const re = (s: string) => new RegExp(s, "iu");
const YEARLY = re(`${L}(?:קורס\\s+שנתי|שנתי|סמסטר(?:ים)?\\s*א['׳]?\\s*(?:\\+|ו-?|-|/|,)\\s*ב['׳]?|(?:full|whole)[- ]year)${R}`);
const TERMS: [Term, RegExp][] = [
  ["S", re(`${L}(?:(?:סמסטר|סמ['׳]?)\\s*(?:ה?קיץ|ג['׳]?)|קיץ|semester\\s*(?:c|3|iii)|summer\\s*(?:semester|term|(?:20)?\\d{2}))${R}`)],
  ["B", re(`${L}(?:(?:סמסטר|סמ['׳]?)\\s*(?:ה?אביב|ב['׳]?|2)|(?<!תל[\\s-])אביב|semester\\s*(?:b|2|ii)|spring\\s*(?:semester|term|(?:20)?\\d{2}))${R}`)],
  ["A", re(`${L}(?:(?:סמסטר|סמ['׳]?)\\s*(?:ה?חורף|ה?סתיו|א['׳]?|1)|חורף|semester\\s*(?:a|1|i)|(?:fall|autumn|winter)\\s*(?:semester|term|(?:20)?\\d{2}))${R}`)],
];
const CODE = /(?<![\p{L}\p{N}])(?:20\d{2})[-_ ]?([abs])(?![\p{L}\p{N}])/iu; // 2025b

/**
 * Universities whose course codes carry the semester. Only formats seen for real: the same letters elsewhere can mean a group.
 * Tel Aviv, the Hebrew University and Bar-Ilan show a course number only, so there the dates decide (and the student can move a course).
 */
const SITE_CODES: Record<string, (s: string) => { term: Term; year?: number } | undefined> = {
  // "203-2310-B01-2025", and in the name "מבני נתונים 25 2310 ב01": the group's letter is the semester, 2025 is the year 2024-25.
  "il-haifa": (s) => {
    const code = /(?<!\d)\d{3}[-.]\d{4}[-.]([ABS])\d{2}(?:[-.](20\d{2}))?(?!\d)/i.exec(s);
    if (code) return { term: code[1].toUpperCase() as Term, year: code[2] ? Number(code[2]) - 1 : undefined };
    const name = /(?<!\d)(\d{2})\s+\d{4}\s+([אבקABS])\d{2}(?!\d)/i.exec(s);
    return name ? { term: ({ א: "A", ב: "B", ק: "S" }[name[2]] ?? name[2].toUpperCase()) as Term, year: 1999 + Number(name[1]) } : undefined;
  },
  // "00440268.201": the university's own term codes, 200 winter, 201 spring, 202 summer.
  "il-technion": (s) => { const m = /^\d{8}\.20([012])$/.exec(s.trim()); return m ? { term: "ABS"[Number(m[1])] as Term } : undefined; },
};

function termIn(s: string): Term | undefined {
  if (YEARLY.test(s)) return "A"; // starts there
  const found = TERMS.filter(([, r]) => r.test(s)).map(([t]) => t);
  if (found.length) return found.length === 1 ? found[0] : undefined; // two different ones say nothing
  return CODE.exec(s)?.[1].toUpperCase() as Term | undefined;
}

/** The year the academic year starts in: תשפ"ה and 2024-25 are both 2024. A single "2025" can mean either, so it is not used. */
function yearIn(s: string): number | undefined {
  const h = /(?<!\p{L})ה?תש(["״'׳”]?)([עפצ])(["״'׳”]?)([א-ט])?(?!\p{L})/u.exec(s);
  if (h && (h[2] !== "ע" || h[1] || h[3])) { // "תשע", "תשעה" are also just numbers
    const tens = { ע: 70, פ: 80, צ: 90 }[h[2]]!, one = h[4] ? h[4].charCodeAt(0) - 1487 : 0;
    return 5700 + tens + one - 3761;
  }
  const r = /(?<!\d)(20\d{2})\s*[-–/]\s*(20)?(\d{2})(?!\d)/.exec(s);
  return r && (Number(r[1]) + 1) % 100 === Number(r[3]) ? Number(r[1]) : undefined;
}

export function semesterOf({ startdate, enddate, names, site }: SemesterClues): string {
  const texts = names.filter((x): x is string => !!x).map((x) => x.normalize("NFKC"));
  const read = SITE_CODES[site ?? ""], code = read && texts.map(read).find(Boolean);
  const term = code?.term ?? texts.map(termIn).find(Boolean), named = code?.year ?? texts.map(yearIn).find(Boolean);
  const start = startdate ? new Date(startdate * 1000) : null;
  if (term) {
    // The site of a course is made shortly before it: from August it is next year's (a summer course: from October).
    const y = named ?? (start ? start.getUTCFullYear() - (start.getUTCMonth() + 1 >= (term === "S" ? 10 : 8) ? 0 : 1) : undefined);
    if (y) return `${y}${term}`;
  }
  let auto = semesterFromStart(startdate);
  if (start && enddate && enddate > startdate!) {
    const days = (enddate - startdate!) / 86400, m = start.getUTCMonth() + 1;
    if (days >= 30 && days <= 230) {
      const mid = new Date((startdate! + enddate) * 500), mm = mid.getUTCMonth() + 1, y = mid.getUTCFullYear();
      auto = mm >= 10 ? `${y}A` : mm <= 2 ? `${y - 1}A` : mm <= 6 || (mm === 7 && m <= 4) ? `${y - 1}B` : `${y - 1}S`;
    } else if (days > 230 && m === 8) auto = `${start.getUTCFullYear()}A`; // a site for a whole year, made in August
  }
  // The name knows the year, the dates only the time of year.
  return named && isSemester(auto) ? `${named}${auto[4]}` : auto;
}
