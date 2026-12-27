/**
 * Local search over course material, entirely on the device.
 * Pages are split into overlapping chunks and ranked with BM25. Hebrew words often carry a one-letter
 * prefix (ה, ב, ל, כ, ו, מ, ש: "בגרף" = "in the graph"), so each Hebrew token also counts without it.
 */

import { otherKeyboard, otherNames } from "../algorithms/hebrewText";

export interface Page { n: number; text: string }
export interface Chunk { id: string; docId: string; courseId: string; docTitle: string; page: number; index: number; text: string }
export interface Hit { chunk: Chunk; score: number }

const NIQQUD = /[\u0591-\u05C7]/g;
const PREFIX = new Set(["ה", "ב", "ל", "כ", "ו", "מ", "ש"]);
const HEB = /[\u05D0-\u05EA]/;

/** Lowercased words (letters and digits in any script), niqqud removed. */
export function words(text: string): string[] {
  // Abbreviations are one word: חדו"א, רמב״ם, צ׳ק.
  return text.normalize("NFKC").replace(NIQQUD, "").replace(/([\u05D0-\u05EA])["'\u05F3\u05F4\u2018\u2019\u201C\u201D](?=[\u05D0-\u05EA])/g, "$1").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Search terms for one word: the word itself, plus the word without a Hebrew prefix letter. */
export function terms(word: string): string[] {
  const out = [word];
  if (HEB.test(word[0]) && word.length >= 4 && PREFIX.has(word[0])) {
    out.push(word.slice(1));
    // Two-letter prefixes such as "וה", "שב", "וב".
    if (word.length >= 5 && PREFIX.has(word[1])) out.push(word.slice(2));
  }
  return out;
}

export function tokenize(text: string): string[] {
  return words(text).flatMap(terms);
}

const FINALS: Record<string, string> = { "ם": "מ", "ן": "נ", "ץ": "צ", "ף": "פ", "ך": "כ" };
/** A rough stem, so "עץ" also finds "עצים" and "graph" finds "graphs". Marked with ~ so it only meets other stems. */
export function stem(w: string): string {
  if (HEB.test(w[0])) {
    const x = w.length >= 5 ? w.replace(/(?:יות|ות|ים|יה)$/, "") : w.length === 4 ? w.replace(/(?:ות|ים|ה)$/, "") : w;
    return `~${x.replace(/ה$/, (m) => (x.length >= 4 ? "" : m)).replace(/[םןץףך]$/, (c) => FINALS[c])}`;
  }
  return `~${w.length >= 5 ? w.replace(/(?:ies)$/, "y").replace(/(?:ing|ed|es|s)$/, "") : w.length === 4 ? w.replace(/s$/, "") : w}`;
}
const STOP = new Set("את של על עם זה זאת זו הוא היא הם הן אני אתה לי לך מה מי איך איפה למה מתי כמה יש אין לא כן גם או אם כי רק אבל כל עוד יותר בין לפי אפשר צריך תסביר הסבר תן the a an of to in on is are was be it this that and or for with what how why when where do does can i me my you your explain please about".split(" "));
const indexed = (text: string) => words(text).flatMap((w) => { const ts = terms(w); return [...ts, ...new Set(ts.map(stem))]; });

/** Split pages into chunks of about `size` characters with `overlap` characters repeated, breaking at whitespace. */
export function chunkPages(pages: Page[], meta: { docId: string; courseId: string; docTitle: string }, size = 800, overlap = 120): Chunk[] {
  const out: Chunk[] = [];
  for (const p of pages) {
    const text = p.text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) continue;
    let start = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + size);
      if (end < text.length) {
        const cut = text.lastIndexOf(" ", end);
        if (cut > start + size / 2) end = cut;
      }
      out.push({ ...meta, id: `${meta.docId}:${p.n}:${out.length}`, page: p.n, index: out.length, text: text.slice(start, end).trim() });
      if (end >= text.length) break;
      start = Math.max(end - overlap, start + 1);
      const sp = text.indexOf(" ", start);
      if (sp > 0 && sp < end) start = sp + 1;
    }
  }
  return out;
}

/** A heading says more about its passage than a word inside it, so it is counted once more. */
const weighed = (text: string) => { const h = text.match(/^#{1,6} .+$/gm); return h ? `${text}\n${h.join("\n")}` : text; };
/** Split texts are kept for this visit, so the next question on the same material is quick. */
const cache = new Map<string, string[]>();

/** BM25 over the given chunks. An exact phrase match adds a bonus. */
export function search(chunks: Chunk[], query: string, k = 6): Hit[] {
  // Other names of the subject ("חדוא", "calculus") count a little less than what was written; a wrong keyboard is tried only when nothing is found.
  const best = new Map<Chunk, number>(), run = (q: string, w: number) => { for (const h of bm25(chunks, q)) best.set(h.chunk, Math.max(best.get(h.chunk) ?? 0, h.score * w)); };
  run(query, 1); for (const o of otherNames(query).slice(0, 4)) run(o, 0.7);
  if (!best.size) { const o = otherKeyboard(query); if (o) run(o, 1); }
  return [...best].map(([chunk, score]) => ({ chunk, score })).sort((a, c) => c.score - a.score).slice(0, k);
}
function bm25(chunks: Chunk[], query: string, k1 = 1.4, b = 0.75): Hit[] {
  const all = words(query), told = all.filter((w) => !STOP.has(w));
  const q = [...new Set(indexed((told.length ? told : all).join(" ")))];
  if (!q.length || !chunks.length) return [];
  const docs = chunks.map((c) => { let d = cache.get(c.text); if (!d) { if (cache.size > 8000) cache.clear(); cache.set(c.text, (d = indexed(weighed(c.text)))); } return d; });
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length;
  const phrase = words(query).join(" ");
  const hits: Hit[] = [];
  docs.forEach((d, i) => {
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      score += (t[0] === "~" ? 0.5 : 1) * idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / avg)));
    }
    if (score > 0 && phrase.includes(" ") && words(chunks[i].text).join(" ").includes(phrase)) score *= 1.5;
    if (score > 0) hits.push({ chunk: chunks[i], score });
  });
  return hits;
}

/**
 * Hebrew stored in "visual" order (letters reversed), common in old PDFs: final letters (ם ן ץ ף ך)
 * then show up at the start of words instead of the end.
 */
export function looksVisualHebrew(text: string): boolean {
  const heb = (text.match(/[\u05D0-\u05EA]{2,}/g) ?? []);
  if (heb.length < 20) return false;
  const FINAL = /[םןץףך]/;
  let start = 0, end = 0;
  for (const w of heb) { if (FINAL.test(w[0])) start++; if (FINAL.test(w[w.length - 1])) end++; }
  return start > end * 2 && start >= 5;
}

/** Reverse visual Hebrew per line: word order flips, and the letters of Hebrew words flip back. */
export function fixVisualHebrew(text: string): string {
  return text.split("\n").map((line) => {
    if (!HEB.test(line)) return line;
    return line.split(/(\s+)/).reverse().map((tok) => (HEB.test(tok) ? [...tok].reverse().join("").replace(/[()[\]{}]/g, (c) => ({ "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{" })[c]!) : tok)).join("");
  }).join("\n");
}
