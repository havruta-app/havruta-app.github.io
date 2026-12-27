/**
 * Is this the same person? Moodle, a syllabus and the student write one lecturer in different ways:
 * "ד״ר ישראל ישראלי", "ישראלי, ישראל", "Dr. Israel Israeli", or only israel.i@uni.ac.il. No AI, and a doubt is never a match.
 */
export interface StaffPerson { name: string; email?: string; role?: string; hours?: string; room?: string; zoom?: string }
export const STAFF_DETAILS = ["email", "hours", "room", "zoom", "role"] as const;
export type StaffDetail = (typeof STAFF_DETAILS)[number];

const TITLES = new Set([
  "פרופ", "פרופסור", "דר", "דוקטור", "מר", "גב", "גברת", "מרצה", "מרצים", "מתרגל", "מתרגלת", "מתרגלים", "מתרגלות", "מתרגלי", "אחראי", "אחראית", "ראשי", "ראשית", "הקורס", "קורס", "בודק", "בודקת", "אינג", "עוד", "אמריטוס",
  "prof", "professor", "dr", "phd", "mr", "mrs", "ms", "miss", "ta", "tas", "lecturer", "instructor", "teaching", "assistant", "head", "msc", "bsc", "eng", "emeritus", "assoc", "associate", "asst", "sir",
]);
/** Words of the name alone: no titles, niqqud, quotes or punctuation. "Last, First" gives the same words in another order. */
export function nameTokens(raw: string): string[] {
  return raw.normalize("NFKD").replace(/[\u0300-\u036f\u0591-\u05C7\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").toLowerCase()
    .replace(/מתרגל\s*[/\\.]\s*ת/g, " ").replace(/(?<=[א-ת])\/[א-ת]{1,2}(?![א-ת])/g, " ")
    .replace(/["'`´׳״’‘“”]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w && !TITLES.has(w));
}
export const normalizeStaffName = (raw: string): string => nameTokens(raw).join(" ");

/* ---------- Hebrew ↔ Latin, by consonants ---------- */

/** What each Hebrew letter may sound like; "" when it may not be written at all. */
const HEB: Record<string, string[]> = {
  א: [""], ב: ["b", "v"], ג: ["g", ""], ד: ["d"], ה: [""], ו: ["", "v"], ז: ["z", "s"], ח: ["x", "", "k"], ט: ["t"], י: [""], כ: ["k", "x"], ך: ["x", "k"], ל: ["l"], מ: ["m"], ם: ["m"], נ: ["n"], ן: ["n"],
  ס: ["s"], ע: [""], פ: ["p"], ף: ["p"], צ: ["c", "z", "s"], ץ: ["c", "z", "s"], ק: ["k"], ר: ["r"], ש: ["S", "s"], ת: ["t"],
};
const latinBones = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "").replace(/sch|sh/g, "S").replace(/tz|ts/g, "C").replace(/ch|kh/g, "x").replace(/ph|f/g, "p").replace(/th/g, "t")
  .replace(/[ckq]+/g, "k").replace(/C/g, "c").replace(/w/g, "v").replace(/[aeiouyhj]/g, "").replace(/(.)\1+/g, "$1");
const isHeb = (s: string) => /[א-ת]/.test(s);

function soundsLike(heb: string, latin: string): boolean {
  const to = latinBones(latin), from = [...heb.replace(/[^א-ת]/g, "")].slice(0, 14);
  if (!to || !from.length) return false;
  // "כהנא" isn't "Cohen": a last א or ה is heard, and a last "a" is written.
  if (/[אה]$/.test(heb) !== /[aeoh]$/i.test(latin) && (/[אה]$/.test(heb) || /a$/i.test(latin)) && !/ע$/.test(heb)) return false;
  let at = new Set([0]); // how far into `to` the letters so far may have reached
  for (const ch of from) {
    const next = new Set<number>();
    for (const i of at) for (const s of HEB[ch] ?? []) { if (!s) next.add(i); else if (to[i] === s) next.add(i + 1); else if (i > 0 && to[i - 1] === s) next.add(i); }
    at = next;
  }
  return at.has(to.length);
}
const sameWord = (a: string, b: string): boolean => a === b || (isHeb(a) !== isHeb(b) && (isHeb(a) ? soundsLike(a, b) : soundsLike(b, a)));
/** "ישראל" and "i", "dana" and "d". */
const initialOf = (word: string, ch: string): boolean => {
  if (!isHeb(word)) return word[0] === ch;
  if (isHeb(ch)) return word[0] === ch;
  return /[אעהי]/.test(word[0]) ? /[aeiouhyj]/.test(ch) : (HEB[word[0]] ?? []).some((s) => s && s[0].toLowerCase() === (latinBones(ch) || ch)) || (word[0] === "ג" && ch === "j") || (word[0] === "פ" && ch === "f");
};

/** Does the part before the @ spell this name: dana.cohen, cohen.dana, dcohen, danac, cohen. */
export function emailFits(email: string, tokens: string[]): boolean {
  if (tokens.length < 2) return false;
  const local = email.split("@")[0].toLowerCase().replace(/\d+/g, ""), first = tokens[0], last = tokens[tokens.length - 1];
  const words = local.split(/[._-]+/).filter(Boolean);
  const long = (w: string) => (isHeb(w) ? w.length > 2 : w.length > 1);
  const pair = (a: string, b: string) => (sameWord(first, a) || (a.length === 1 && initialOf(first, a))) && long(last) && b.length > 1 && sameWord(last, b);
  if (words.length >= 2) return pair(words[0], words[words.length - 1]) || pair(words[words.length - 1], words[0]) || (sameWord(first, words[0]) && words[1].length === 1 && initialOf(last, words[1]));
  if (local.length < 4) return false;
  if (long(last) && ((initialOf(first, local[0]) && sameWord(last, local.slice(1))) || (initialOf(first, local[local.length - 1]) && sameWord(last, local.slice(0, -1))))) return true;
  for (let i = 2; i <= local.length - 2; i++) if ((sameWord(first, local.slice(0, i)) && sameWord(last, local.slice(i))) || (sameWord(last, local.slice(0, i)) && sameWord(first, local.slice(i)))) return true;
  return false;
}

/** 3: surely one person, 2: first and last name agree, 1: only a hint, good when nobody else fits. 0: no. */
export function likeness(a: StaffPerson, b: StaffPerson): 0 | 1 | 2 | 3 {
  const ea = a.email?.trim().toLowerCase(), eb = b.email?.trim().toLowerCase();
  if (ea && ea === eb) return 3;
  const x = nameTokens(a.name), y = nameTokens(b.name), split = !!ea && !!eb; // two different addresses: only the full name can still join them
  if (x.length && y.length) {
    const [few, many] = x.length <= y.length ? [x, y] : [y, x];
    const left = [...many], hits = few.filter((w) => { const i = left.findIndex((v) => sameWord(w, v)); if (i >= 0) left.splice(i, 1); return i >= 0; }).length;
    if (few.length >= 2 && hits === few.length) return x.length === y.length ? 3 : split ? 0 : 2;
    if (split) return 0;
    // First and last agree and a middle name is written differently.
    if (few.length >= 3 && sameWord(x[0], y[0]) && sameWord(x[x.length - 1], y[y.length - 1])) return 2;
    if (few.length === 1 && hits === 1 && (sameWord(few[0], many[many.length - 1]) || sameWord(few[0], many[0])) && few[0].length > 1) return 1;
    if (few.length === 2 && hits === 1) {
      const rest = few.find((w) => !many.some((v) => sameWord(w, v)))!, other = many.filter((v) => !few.some((w) => sameWord(w, v)));
      if (rest.length === 1 && other.some((v) => initialOf(v, rest))) return 1;
      if (other.some((v) => v.length === 1 && initialOf(rest, v))) return 1;
    }
    if (x.length > 1 && y.length > 1) return 0; // two whole names that disagree
  }
  if (split) return 0;
  return (ea && emailFits(ea, y)) || (eb && emailFits(eb, x)) ? 1 : 0;
}

/** The one person in the list this is, or -1. Two who fit equally well: `unsure`, and nobody is chosen. */
export function matchStaff(p: StaffPerson, list: StaffPerson[]): { at: number; unsure: boolean } {
  let best = 0, at = -1, ties = 0;
  list.forEach((s, i) => { const l = likeness(p, s); if (l > best) { best = l; at = i; ties = 1; } else if (l && l === best) ties++; });
  return ties > 1 && best < 3 ? { at: -1, unsure: true } : { at, unsure: false };
}

/** What `found` knows that `have` doesn't. Never replaces anything. */
export function missingDetails(have: StaffPerson, found: StaffPerson): Partial<StaffPerson> {
  return Object.fromEntries(STAFF_DETAILS.flatMap((k) => (!have[k]?.trim() && found[k]?.trim() ? [[k, found[k]!.trim()]] : [])));
}

/** One list without doubles: details of the same person are joined, and what came first wins. */
export function joinStaff<T extends StaffPerson>(first: T[], more: StaffPerson[]): (T | StaffPerson)[] {
  const out: (T | StaffPerson)[] = first.map((x) => ({ ...x }));
  for (const p of more) {
    const { at } = matchStaff(p, out);
    if (at >= 0) out[at] = { ...out[at], ...missingDetails(out[at], p) }; else out.push(p);
  }
  return out;
}
