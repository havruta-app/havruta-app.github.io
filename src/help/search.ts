/**
 * Offline search for the help assistant: Hebrew-aware normalising, BM25 ranking, small typo
 * tolerance and a synonym list. No network and no AI.
 */
import type { KbArticle } from "./kb";

const FINALS: Record<string, string> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
const PREFIXES = ["וכש", "וה", "וב", "ול", "ומ", "וש", "מה", "שה", "כש", "לכ", "שב", "של", "ה", "ו", "ב", "ל", "מ", "ש", "כ"];
const STOP = new Set(["את", "של", "על", "עם", "זה", "זאת", "איך", "מה", "אני", "יש", "אין", "לא", "כן", "גם", "או", "אם", "כי", "רק", "אפשר", "רוצה", "צריך", "שלי", "לי", "אותו", "אותה", "the", "a", "an", "to", "of", "and", "or", "is", "it", "in", "on", "for", "my", "i", "how", "do", "can", "what", "with", "me", "does", "why", "where"]);

/** Groups of words that mean the same thing; any of them finds the others. */
const SYNONYMS: string[][] = [
  ["מודל", "moodle", "מוודל"], ["התחברות", "חיבור", "כניסה", "להתחבר", "מתחברים", "לחבר", "מחברים", "login", "connect", "signin"],
  ["ניתוק", "לנתק", "מנתקים", "התנתקתי", "התנתק", "נותק", "disconnect"], ["סנכרון", "לסנכרן", "מסנכרנים", "מסתנכרן", "מסתנכרנת", "מסתנכרנות", "סנכרן", "sync"],
  ["תיקייה", "תיקיות", "תיקיה", "folder", "folders"], ["הוספה", "להוסיף", "מוסיפים", "add"], ["מחיקה", "למחוק", "מוחקים", "delete", "remove"], ["לקבל", "קבלה"],
  ["שינוי", "לשנות", "משנים", "להחליף", "מחליפים", "change"], ["השמטה", "להשמיט", "זורקים", "נזרק", "נספר", "נספרים", "drop", "dropped"], ["מילואים", "מילואימניק", "miluim", "reserve"], ["מלגה", "מלגות", "פרח", "scholarship", "perach"],
  ["תוסף", "אקסטנשן", "הרחבה", "extension", "addon"], ["טלפון", "נייד", "סלולרי", "מובייל", "phone", "mobile"],
  ["הגשה", "מטלה", "תרגיל", "דדליין", "assignment", "homework", "deadline", "due"], ["ציון", "ציונים", "grade", "grades"],
  ["ממוצע", "average", "gpa"], ["מבחן", "בחינה", "בוחן", "exam", "test", "quiz"], ["פתרון", "פתרונות", "solution"],
  ["הקלטה", "הקלטות", "וידאו", "סרטון", "פנופטו", "panopto", "recording", "video", "זום", "zoom"],
  ["קבוצה", "קבוצות", "group"], ["חדר", "שיחה", "room", "call"], ["מצלמה", "וידאו", "camera"],
  ["השתקה", "להשתיק", "שקט", "mute", "deafen"], ["לוח", "וויטבורד", "ציור", "board", "whiteboard", "draw"],
  ["יומן", "לוח", "לוז", "calendar", "schedule"], ["משימה", "משימות", "task", "todo"], ["גיבוי", "ענן", "backup", "cloud"],
  ["ai", "בינה", "קלוד", "claude", "gpt", "gemini", "צאט"], ["קוויז", "חידון", "quiz"], ["צבע", "צבעים", "color", "colour"], ["תואר", "degree"],
  ["קוד", "סיסמה", "pin", "password"], ["שכחתי", "forgot"], ["הסתרה", "להסתיר", "מוסתר", "hide", "hidden"],
  ["סיכום", "סיכומים", "מחברת", "notes", "notebook", "summary"], ["כרטיסיות", "כרטיסים", "flashcards", "cards", "anki", "אנקי"],
  ["שיתוף", "לשתף", "share", "וואטסאפ", "whatsapp"], ["התראה", "תזכורת", "התראות", "notification", "reminder"],
  ["מרצה", "מתרגל", "סגל", "lecturer", "ta", "staff"], ["מייל", "אימייל", "email", "mail"], ["כהה", "לילה", "dark"],
  ["בינה", "ai", "gpt", "claude", "קלוד", "gemini", "ג׳מיני"], ["טיימר", "פוקוס", "פומודורו", "timer", "focus", "pomodoro"],
  ["הודעה", "הודעות", "פורום", "message", "messages", "forum", "announcement"], ["אוניברסיטה", "מוסד", "מכללה", "university", "institution", "college"],
];

export function normalize(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0591-\u05C7]/g, "").replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/["'׳״`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const isHebrew = (w: string) => /[\u05D0-\u05EA]/.test(w);

/** A word and the forms it may stand for once a Hebrew prefix (ה, ו, ב, ל, מ, ש, כ…) is taken off. */
export function variants(w: string): string[] {
  const out = [w];
  if (isHebrew(w) && w.length >= 4) for (const p of PREFIXES) if (w.startsWith(p) && w.length - p.length >= 3) out.push(w.slice(p.length));
  return [...new Set(out)];
}

export function tokens(s: string): string[] {
  return normalize(s).split(" ").filter((w) => w && !STOP.has(w));
}

const SYN = new Map<string, Set<string>>();
for (const g of SYNONYMS) { const n = g.map(normalize); for (const w of n) SYN.set(w, new Set([...(SYN.get(w) ?? []), ...n])); }

export function lev(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]); }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

interface Doc { a: KbArticle; tf: Map<string, number>; len: number }
export interface Hit { a: KbArticle; score: number; sure: number }
export interface Answer { tier: "high" | "medium" | "low"; hits: Hit[]; contact: boolean }

const CONTACT = /באג|תקלה|בעיה|לא עובד|נתקע|תקול|פידבק|משוב|צור קשר|ליצור קשר|לדווח|דיווח|הצעה|רעיון|bug|feedback|contact|report|broken|idea|problem|not working|stuck/i;

export class HelpIndex {
  private docs: Doc[];
  private df = new Map<string, number>();
  private vocab: string[];
  private avg: number;
  constructor(articles: KbArticle[], lang: "he" | "en") {
    this.docs = articles.map((a) => {
      const L = lang === "he" ? a.he : a.en, O = lang === "he" ? a.en : a.he;
      const tf = new Map<string, number>();
      const add = (s: string, w: number) => { for (const t of tokens(s)) for (const v of variants(t)) tf.set(v, (tf.get(v) ?? 0) + w); };
      add(L.t, 3); add(L.k, 2); add(L.s, 1); add(O.k, 1); add(O.t, 1);
      return { a, tf, len: [...tf.values()].reduce((x, y) => x + y, 0) };
    });
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.vocab = [...this.df.keys()];
    this.avg = this.docs.reduce((x, d) => x + d.len, 0) / Math.max(1, this.docs.length);
  }

  /** Query terms with weights: the words, their prefix-free forms, synonyms (lower), near-misspellings (lower). */
  private expand(q: string): Map<string, number> {
    // Weights below 0.65 mark guesses (typo matches); an answer built only on guesses is "low".
    const out = new Map<string, number>();
    const put = (t: string, w: number) => out.set(t, Math.max(out.get(t) ?? 0, w));
    for (const t of tokens(q)) {
      for (const v of variants(t)) {
        put(v, v === t ? 1 : 0.9);
        for (const s of SYN.get(v) ?? []) put(s, 0.7);
        if (!this.df.has(v) && v.length >= 4) {
          const max = v.length >= 7 ? 2 : 1;
          for (const w of this.vocab) if (Math.abs(w.length - v.length) <= max && lev(v, w, max) <= max) put(w, 0.6);
        }
      }
    }
    return out;
  }

  search(q: string, limit = 5): Answer {
    const terms = this.expand(q);
    const N = this.docs.length, k1 = 1.2, b = 0.75;
    const hits: Hit[] = [], words = tokens(q).map((t) => new Set(variants(t).flatMap((v) => [v, ...(SYN.get(v) ?? [])])));
    for (const d of this.docs) {
      let score = 0, sure = 0;
      for (const [t, w] of terms) {
        const f = d.tf.get(t); if (!f) continue;
        const n = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        const part = w * idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / this.avg));
        score += part;
        if (w > 0.65) sure += part;
      }
      // An article that answers more of the question beats one that repeats a single word of it.
      const met = words.filter((w) => [...w].some((x) => d.tf.has(x))).length / Math.max(1, words.length), k = 0.6 + 0.4 * met;
      if (score > 0) hits.push({ a: d.a, score: score * k, sure: sure * k });
    }
    hits.sort((x, y) => y.score - x.score);
    const top = hits[0]?.score ?? 0, second = hits[1]?.score ?? 0;
    const sure = hits[0]?.sure ?? 0;
    // Typo-only matches can still suggest ("did you mean"), never answer outright.
    const tier = sure < 1.5 ? (top >= 3 ? "medium" : "low") : top >= 4.5 && top >= second * 1.25 ? "high" : top >= 2 ? "medium" : "low";
    return { tier, hits: hits.slice(0, limit), contact: CONTACT.test(q) };
  }
}
