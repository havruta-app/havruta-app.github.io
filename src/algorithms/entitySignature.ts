/**
 * One short name for the same piece of course work, however it is written: "HW4", "Ex. 4", "תרגיל בית 4" and "ת״ב 4" are
 * all hw:4, "Quiz 1" and "בוחן 1" are quiz:1, "Moed A" and "מועד א׳" are exam:a. Compared only inside one course. Pure.
 */
import { normalize, same, words } from "./hebrewText";

const NO = "(?: ?(?:מס|מספר|no|number|nr))? ?(\\d{1,2})(?!\\d)";
// Normalized spelling: no gershayim, and a final letter written as a regular one (גיליונ, בוחנ).
const HW = "(?:תרגיל(?: ה?בית)?|תב|שב|שיעורי ה?בית|עבודת ה?בית|מטל[הת](?: ה?בית)?|גי?ליונ(?: תרגילימ)?|hw|home ?work|ex|exercise|assignment|problem set|pset|ps|exercise sheet|sheet)";
const WET = "רטוב[הי]?|wet", DRY = "יבש[הי]?|dry", CODE = "תכנות[י]?|programming|coding";
const at = (re: string) => new RegExp(`(?<![א-תa-z\\d])[ולבהמש]{0,3}(?:${re})`, "g");
const PARTS = at(`(?:${HW} ה?)?(${WET}|${DRY})(?: ${HW})?${NO}`), CODING = at(`(?:${HW} (?:ב|ה)?(?:${CODE})|(?:${CODE}) ${HW})${NO}`), AFTER = at(`${HW}${NO} ה?(${WET}|${DRY})(?![א-תa-z])`), WORK = at(`${HW}${NO}`);
const LAB = at(`(?:דוח )?(?:מעבדה|מעבדת|lab(?: report| assignment)?)${NO}`), QUIZ = at(`(?:בוחנ|quiz)${NO}`);
const MID = /(?<![א-ת])[ולבהמש]{0,3}(?:(?:בוחנ|מבחנ|בחינת|מבחני) ה?אמצע|אמצע ה?סמסטר)(?![א-ת])|\bmid ?terms?\b/;
const MOED = /(?<![א-ת])[ולבהמש]{0,3}מועד ([אבג])(?![א-ת])|\bmoed ([abc])\b|\b(first|second|third) sitting\b/g, FINAL = /\bfinal(?: (?:exam|test))?(?= *$| (?:on|is|will|exam|test)\b)|(?:מבחנ|בחינה) ה?סופית?(?![א-ת])/;
const LETTER: Record<string, string> = { "א": "a", "ב": "b", "ג": "c", first: "a", second: "b", third: "c" };

/** Every numbered or named piece of work a text mentions, each once. "4.2", dates and hours are not numbers of anything. */
export function signaturesIn(text: string): string[] {
  let s = normalize(text.replace(/\d{4}-\d{2}-\d{2}|\d{1,2}(?:[./:]\d{1,4})+/g, " qq "));
  const out: string[] = [];
  const take = (re: RegExp, of: (m: string[]) => string) => { s = s.replace(re, (...m) => { out.push(of(m as string[])); return " qq "; }); };
  const kind = (w: string) => (/^(?:יבש|dry)/.test(w) ? "dry" : "wet");
  take(CODING, (m) => `wet:${+m[1]}`); take(PARTS, (m) => `${kind(m[1])}:${+m[2]}`); take(AFTER, (m) => `${kind(m[2])}:${+m[1]}`);
  take(LAB, (m) => `lab:${+m[1]}`); take(QUIZ, (m) => `quiz:${+m[1]}`); take(WORK, (m) => `hw:${+m[1]}`);
  const moed = [...s.matchAll(MOED)].map((m) => LETTER[m[1] ?? m[3]] ?? m[2]);
  if (MID.test(s)) out.push(...(moed.some((x) => x !== "a") ? moed.map((x) => (x === "a" ? "midterm" : `midterm:${x}`)) : ["midterm"]));
  else out.push(...(moed.length ? moed.map((x) => `exam:${x}`) : FINAL.test(s) ? ["exam:a"] : []));
  return [...new Set(out)];
}
export const extractEntitySignature = (text: string): string | null => signaturesIn(text)[0] ?? null;

/** The same work. A plain "exercise 2" may also be the wet or the dry part of it; the wet and the dry part are never each other. */
export function sameWork(a: string, b: string): boolean {
  if (a === b) return true;
  const [x, n] = a.split(":"), [y, m] = b.split(":");
  return n === m && ((x === "hw" && (y === "wet" || y === "dry")) || (y === "hw" && (x === "wet" || x === "dry")));
}

const PLAIN = new Set(words("הגשה הגשת להגיש מועד עד תרגיל בית מטלה עבודה קורס due homework assignment submission submit until the for and"));
/** Whether a message is about the thing with this name: at least half of the words that say something are in it. */
export function alike(text: string, name: string): boolean {
  const t = words(text), w = words(name).filter((x) => x.length > 2 && !/^\d/.test(x) && !PLAIN.has(x));
  return !!w.length && w.filter((x) => t.some((y) => same(x, y))).length >= w.length / 2;
}
