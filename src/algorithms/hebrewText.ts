/**
 * Hebrew and English academic text, compared on the device: one place for "is this the same word". Pure, no dependencies.
 * Used by the quick search, the course of an email, the search inside course material and the concept map.
 */
const FINALS: Record<string, string> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };

/** Lower case, no niqqud or accents, no gershayim (חדו״א = חדוא), final letters as regular ones, everything else a space. */
export const normalize = (s: string): string => s.normalize("NFKD").replace(/[\u0300-\u036f\u0591-\u05C7]/g, "").toLowerCase()
  .replace(/[ךםןףץ]/g, (c) => FINALS[c]).replace(/['"`׳״’‘“”]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const words = (s: string): string[] => normalize(s).split(" ").filter(Boolean);

const HE = /^[א-ת]+$/;
const PREFIX = ["ולכש", "וכש", "שב", "שה", "של", "כש", "וה", "וב", "ול", "ומ", "וש", "וכ", "מה", "לה", "בה", "ב", "ה", "ו", "ל", "כ", "מ", "ש"];
const SUFFIX = ["יות", "ימ", "ות", "ית", "יי", "י", "ה", "ת"];
const cache = new Map<string, string[]>();

/** The word, then what is left without a joined prefix (ב, ה, ול…) and without a plural or construct ending. Roots under three letters are left alone. */
export function forms(w: string): string[] {
  const hit = cache.get(w); if (hit) return hit;
  const out = new Set([w]);
  if (HE.test(w)) {
    for (const p of PREFIX) if (w.startsWith(p) && w.length - p.length >= 3) out.add(w.slice(p.length));
    for (const x of [...out]) { const e = SUFFIX.find((v) => x.endsWith(v) && x.length - v.length >= 3); if (e) out.add(x.slice(0, -e.length)); }
  } else if (/^[a-z]{4,}$/.test(w)) { if (w.endsWith("ies")) out.add(`${w.slice(0, -3)}y`); else if (w.endsWith("s") && !w.endsWith("ss")) out.add(w.slice(0, -1)); }
  const r = [...out];
  if (cache.size > 20000) cache.clear();
  cache.set(w, r); return r;
}
/** 1: the same word. 0.75: the same without a prefix or an ending. 0: different. */
export function same(a: string, b: string): number {
  if (a === b) return 1;
  const fb = forms(b); return forms(a).some((x) => fb.includes(x)) ? 0.75 : 0;
}
/** How well a phrase appears, word after word, in a text: 0 to 1. */
export function phraseIn(phrase: string[], text: string[]): number {
  let best = 0;
  if (phrase.length) for (let i = 0; i + phrase.length <= text.length; i++) {
    let s = 0;
    for (let j = 0; j < phrase.length; j++) { const x = same(phrase[j], text[i + j]); if (!x) { s = 0; break; } s += x; }
    best = Math.max(best, s / phrase.length);
  }
  return best;
}

/** Names students use for the same subject. Each line is one subject; anything on it may stand for the rest. */
const SUBJECTS = `חדוא|חשבון דיפרנציאלי ואינטגרלי|חשבון אינפיניטסימלי|אינפי|כלקלוס|calculus
מדר|משוואות דיפרנציאליות רגילות|משוואות דיפרנציאליות|ordinary differential equations|ode
מדח|משוואות דיפרנציאליות חלקיות|משוואות דיפרנציאליות|partial differential equations|pde
מבנת|מבני נתונים|מבנה נתונים|data structures
אלגו|אלגוריתמים|algorithms
מעה|מערכות הפעלה|operating systems|os
לינארית|אלגברה לינארית|אלגברה ליניארית|ליניארית|אלגברה|linear algebra|algebra
הסתברות|probability
סטט|סטטיסטיקה|statistics
אוטומטים|אוטומטים ושפות פורמליות|automata
קומפילציה|תורת הקומפילציה|compilers|compilation
מדמח|מדעי המחשב|computer science
דיסקרטית|מתמטיקה דיסקרטית|בדידה|מתמטיקה בדידה|discrete mathematics|discrete math
לוגיקה|לוגיקה מתמטית|logic
פיזיקה|פיסיקה|physics
כימיה|chemistry
ביולוגיה|biology
חישוביות|תורת החישוביות|computability
למידת מכונה|למידה חישובית|machine learning
בינה מלאכותית|בינמל|artificial intelligence
מסדי נתונים|בסיסי נתונים|databases
רשתות מחשבים|תקשורת מחשבים|computer networks
ממת|ממוחשבות|תכן לוגי|מערכות ספרתיות|digital systems
ארגון ותכנות המחשב|אתמ|computer organization
תכנות מונחה עצמים|תמע|מונחה עצמים|object oriented programming|oop
מיקרו|מיקרו כלכלה|מיקרוכלכלה|microeconomics
מאקרו|מאקרו כלכלה|מאקרוכלכלה|macroeconomics
חשבונאות|accounting
חקבצ|חקר ביצועים|operations research
אותות|אותות ומערכות|signals and systems
מוליכים למחצה|מלמ|התקני מוליכים למחצה|semiconductors
סמינר|seminar`.split("\n").map((l) => l.split("|").map(words));

/** A short name ("מעה", "מבנת") is the word itself, at most with a joined prefix: an ending would make it another word. */
const nameIn = (n: string[], t: string[]) => (n.length === 1 && n[0].length <= 5 && HE.test(n[0]) ? Math.max(0, ...t.map((w) => (w === n[0] ? 1 : PREFIX.some((p) => w === p + n[0]) ? 0.9 : 0))) : phraseIn(n, t));
/** The subjects a text names, as line numbers of the list above, each with how surely (0.75 to 1). */
export function subjectsIn(text: string): Map<number, number> {
  const t = words(text), out = new Map<number, number>();
  SUBJECTS.forEach((names, i) => { const s = Math.max(...names.map((n) => nameIn(n, t))); if (s) out.set(i, s); });
  return out;
}
/** Other names for the subjects in a text, for searching: "חדוא" also looks for "חשבון דיפרנציאלי ואינטגרלי". */
export const otherNames = (text: string): string[] => {
  const t = words(text), out: string[] = [];
  for (const names of SUBJECTS) for (const n of names) {
    const at = t.findIndex((_, i) => i + n.length <= t.length && nameIn(n, t.slice(i, i + n.length)) > 0);
    if (at >= 0) { for (const o of names) if (o !== n) out.push([...t.slice(0, at), ...o, ...t.slice(at + n.length)].join(" ")); break; }
  }
  return [...new Set(out)].slice(0, 12);
};

const EN = "qwertyuiopasdfghjkl;'zxcvbnm,.", HEB = "/'קראטוןםפשדגכעיחלךף,זסבהנמצתץ";
/** What was meant when the keyboard was in the other language: "jsut" is "חדוא". Null when the text mixes both or has no letters. */
export function otherKeyboard(q: string): string | null {
  const he = /[א-ת]/.test(q), en = /[a-z]/i.test(q);
  if (he === en) return null;
  const [from, to] = he ? [HEB, EN] : [EN, HEB];
  const r = [...q.toLowerCase()].map((c) => { const i = from.indexOf(c); return i < 0 ? c : to[i]; }).join("");
  return r === q ? null : r;
}

/** Best match for keywords (BM25). A word found only without its prefix or ending counts for less. */
export class TextIndex {
  private post = new Map<string, Map<number, number>>(); private len: number[] = []; private avg = 1;
  /** Each document is its fields with their weights: a word in the title is worth several in the body. */
  constructor(docs: [text: string, weight: number][][]) {
    docs.forEach((fields, d) => {
      let n = 0;
      for (const [text, w] of fields) for (const tok of words(text)) {
        n += w;
        forms(tok).forEach((f, i) => { let p = this.post.get(f); if (!p) this.post.set(f, (p = new Map())); p.set(d, (p.get(d) ?? 0) + w * (i ? 0.7 : 1)); });
      }
      this.len.push(n);
    });
    this.avg = this.len.reduce((a, b) => a + b, 0) / Math.max(1, this.len.length) || 1;
  }
  private idf(n: number) { return Math.log(1 + (this.len.length - n + 0.5) / (n + 0.5)); }
  search(query: string, limit = 20): { doc: number; score: number; hits: number }[] {
    const total = new Map<number, { score: number; hits: number }>(), q = [...new Set(words(query))];
    for (const tok of q) {
      const best = new Map<number, number>();
      forms(tok).forEach((f, i) => {
        const p = this.post.get(f); if (!p) return;
        for (const [d, tf] of p) best.set(d, Math.max(best.get(d) ?? 0, (i ? 0.7 : 1) * this.idf(p.size) * ((tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * this.len[d]) / this.avg)))));
      });
      for (const [d, s] of best) { const x = total.get(d) ?? { score: 0, hits: 0 }; total.set(d, { score: x.score + s, hits: x.hits + 1 }); }
    }
    return [...total].map(([doc, x]) => ({ doc, ...x })).sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

const STOP = new Set(words("של את על עם לא כי אם או גם זה זו הוא היא הם יש אין כל כך מה איך בין אל עד אבל רק יותר אשר the a an of to in is are and or for on with by be this that it as at from we can"));
/** Texts as weighted words (tf-idf), for how alike two of them are. */
export function vectors(texts: string[]): Map<string, number>[] {
  const df = new Map<string, number>();
  const bags = texts.map((t) => { const m = new Map<string, number>(); for (const w of words(t)) { if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue; const k = forms(w).at(-1)!; m.set(k, (m.get(k) ?? 0) + 1); } for (const k of m.keys()) df.set(k, (df.get(k) ?? 0) + 1); return m; });
  return bags.map((m) => {
    let n = 0; const v = new Map<string, number>();
    for (const [k, c] of m) { const x = (1 + Math.log(c)) * Math.log(1 + texts.length / df.get(k)!); v.set(k, x); n += x * x; }
    n = Math.sqrt(n) || 1; for (const [k, x] of v) v.set(k, x / n); return v;
  });
}
export function cosine(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size > b.size) [a, b] = [b, a];
  let s = 0; for (const [k, x] of a) s += x * (b.get(k) ?? 0); return s;
}
