/**
 * Bilingual fuzzy matching for the command palette. Pure and synchronous.
 * Hebrew: niqqud and cantillation marks are dropped, geresh / gershayim / quotes are ignored and
 * final letters (ך ם ן ף ץ) match their regular forms, so "חדוא" finds 'חדו"א' and "מבחן" finds "מִבְחָן".
 * Latin: case-insensitive, accents dropped.
 */
import { forms, normalize, otherKeyboard, otherNames, TextIndex, words } from "../algorithms/hebrewText";
export { normalize };

/** Score one query token against normalized text: higher is better, 0 is no match. */
function tokenScore(tok: string, text: string): number {
  if (!tok) return 1;
  const at = text.indexOf(tok);
  if (at === 0) return 100;
  if (at > 0) return text[at - 1] === " " ? 80 : 50;
  // Letters in order inside one stretch that starts a word ("algb" finds "algebra"), so a long
  // title does not match just because it happens to contain the letters somewhere.
  for (let start = text.indexOf(tok[0]); start >= 0; start = text.indexOf(tok[0], start + 1)) {
    if (start > 0 && text[start - 1] !== " ") continue;
    const end = Math.min(text.length, start + Math.ceil(tok.length * 2.5));
    let i = 0, gaps = 0, last = -1;
    for (let j = start; j < end && i < tok.length; j++) {
      if (text[j] === tok[i]) { if (last >= 0 && j - last > 1) gaps++; last = j; i++; }
    }
    if (i === tok.length) return Math.max(5, 30 - gaps * 4);
  }
  // "מטלות" finds "מטלה", "הסתברותית" finds "בהסתברות".
  if (tok.length > 3) { const f = forms(tok).slice(1); if (f.length && text.split(" ").some((w) => forms(w).some((x) => f.includes(x)))) return 25; }
  return 0;
}

/** Every query word has to match. Earlier and tighter matches rank higher; shorter titles win ties. */
export function score(query: string, title: string, extra = ""): number {
  const q = normalize(query).split(" ").filter(Boolean);
  if (!q.length) return 1;
  const t = normalize(title), x = normalize(extra);
  let total = 0;
  for (const tok of q) {
    const s = Math.max(tokenScore(tok, t), tokenScore(tok, x) * 0.6);
    if (!s) return 0;
    total += s;
  }
  return total - Math.min(t.length, 80) / 100;
}

export interface Searchable { id: string; title: string; extra?: string }

export function rank<T extends Searchable>(query: string, items: T[], limit = 30): T[] {
  if (!query.trim()) return items.slice(0, limit);
  return items
    .map((it) => ({ it, s: score(query, it.title, it.extra) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((r) => r.it);
}

/** What was typed, its other names ("חדוא" = "חשבון דיפרנציאלי"), and, when it finds nothing, what the same keys mean in the other language. */
function tries<R>(query: string, run: (q: string) => R[]): { list: R[]; asked?: string } {
  const all = (q: string) => { const seen = new Set<R>(run(q)); if (normalize(q).length > 2) for (const o of otherNames(q)) for (const x of run(o)) seen.add(x); return [...seen]; };
  const list = all(query);
  if (list.length || normalize(query).length < 2) return { list };
  const other = otherKeyboard(query.trim());
  const found = other ? all(other) : [];
  return found.length ? { list: found, asked: other! } : { list };
}

/** Quick search over titles. `recent` ids come first among equals. */
export function smartRank<T extends Searchable>(query: string, items: T[], limit = 30, recent: string[] = []): { list: T[]; asked?: string } {
  const r = tries(query, (q) => items.map((it) => ({ it, s: score(q, it.title, it.extra) + (recent.includes(it.id) ? 6 : 0) })).filter((x) => x.s > 6 || (x.s > 0 && !recent.includes(x.it.id))).sort((a, b) => b.s - a.s).map((x) => x.it));
  return { list: r.list.slice(0, limit), asked: r.asked };
}

/** Search inside longer texts (notes, chats, exams): every word has to be there in some form, the best and newest first. A word still being typed counts too. */
export function searchTexts<T>(query: string, items: T[], fields: (x: T) => [text: string, weight: number][], at: (x: T) => number = () => 0): { list: T[]; asked?: string } {
  if (!normalize(query)) return { list: items };
  const docs = items.map(fields), index = new TextIndex(docs), now = Date.now(), plain = docs.map((d) => normalize(d.map((f) => f[0]).join(" ")));
  return tries(query, (q) => {
    const need = new Set(words(q)).size, nq = normalize(q), scores = new Map(index.search(q, items.length).filter((h) => h.hits >= need).map((h) => [h.doc, h.score]));
    plain.forEach((p, i) => { if (p.includes(nq)) scores.set(i, (scores.get(i) ?? 0) + 0.5); });
    // Up to a fifth more for something touched today, half of that after a month.
    return [...scores].map(([i, s]) => ({ x: items[i], s: s * (1 + 0.2 / (1 + Math.max(0, now - at(items[i])) / 2.6e9)) })).sort((a, b) => b.s - a.s).map((x) => x.x);
  });
}
