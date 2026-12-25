/** Flashcards with spaced repetition (SM-2), and export to Anki. */

export interface Card {
  id: string; courseId: string; front: string; back: string; source?: string; difficulty?: "easy" | "medium" | "hard";
  ease: number; interval: number; reps: number; due: number; createdAt: number; updatedAt: number;
  tags?: string[];
  /** Picked for the "exam tomorrow" cram session. */
  marked?: boolean;
}
export type Grade = "again" | "hard" | "good" | "easy";
const Q: Record<Grade, number> = { again: 1, hard: 3, good: 4, easy: 5 };

export function newCard(p: Pick<Card, "courseId" | "front" | "back" | "source" | "difficulty">, now = Date.now()): Card {
  return { ...p, id: crypto.randomUUID(), ease: 2.5, interval: 0, reps: 0, due: now, createdAt: now, updatedAt: now };
}

/** A study day ends at 4 in the morning, so a late-night review still belongs to the evening before. `n` days after the one of `now`. */
export function studyDay(now: number, n = 0): number { const d = new Date(now); d.setHours(d.getHours() - 4); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 4).getTime(); }
/** Waiting today: everything that comes due before the study day ends, not only what is due by this hour. */
export const isDue = (c: Pick<Card, "due">, now = Date.now()) => c.due < studyDay(now, 1);

/** SM-2: a lapse ("again") resets the card to tomorrow; otherwise the interval grows by the ease factor. */
export function review(c: Card, g: Grade, now = Date.now()): Card {
  const q = Q[g];
  const ease = Math.max(1.3, c.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  let reps = c.reps, interval: number;
  if (q < 3) { reps = 0; interval = 1; }
  else {
    reps += 1;
    interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(c.interval * ease);
    if (g === "hard") interval = Math.max(1, Math.round(interval * 0.8));
    if (g === "easy") interval = Math.round(interval * 1.3);
  }
  return { ...c, ease, reps, interval, due: studyDay(now, interval), updatedAt: now };
}

/** Tab-separated, one card per line, for Anki's "Import File". Tabs and newlines inside a field become spaces / <br>. */
export function ankiTsv(cards: Pick<Card, "front" | "back" | "source" | "tags">[]): string {
  const f = (s = "") => s.replace(/\t/g, " ").replace(/\r?\n/g, "<br>");
  const tags = (t?: string[]) => (t ?? []).map((x) => x.replace(/\s+/g, "_")).join(" ");
  return ["#separator:tab", "#html:true", "#columns:Front\tBack\tSource\tTags", "#tags column:4", ...cards.map((c) => `${f(c.front)}\t${f(c.back)}\t${f(c.source)}\t${f(tags(c.tags))}`)].join("\n") + "\n";
}

/* ---------- Anki / CSV import ---------- */

export interface ImportedCard { front: string; back: string; source?: string; tags?: string[] }

/** Anki's fields are HTML: keep line breaks, drop every other tag, decode the common entities. Nothing is rendered as HTML. */
export function htmlToText(s: string): string {
  return s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(div|p|li)>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n").trim();
}

function splitRow(line: string, sep: string): string[] {
  const out: string[] = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"' && cur === "") q = true;
    else if (ch === sep) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Rows of a delimited file, with quoted fields that may span lines. */
function rows(text: string, sep: string): string[][] {
  const lines = text.split(/\r?\n/), out: string[][] = [];
  let buf = "";
  for (const l of lines) {
    buf = buf ? `${buf}\n${l}` : l;
    if (((buf.match(/"/g) ?? []).length % 2) === 1) continue; // inside a quoted field
    out.push(splitRow(buf, sep)); buf = "";
  }
  if (buf) out.push(splitRow(buf, sep));
  return out;
}

/**
 * Reads Anki's "Notes in Plain Text" export (tab separated, #headers) or a CSV / TSV with Front, Back[, Tags, Source].
 * Header lines (#separator, #html, #columns, #tags column) are honoured; a first row naming the columns is used too.
 */
export function parseAnki(raw: string, max = 2000): ImportedCard[] {
  let text = raw.replace(/^\uFEFF/, "");
  let sep = "\t", html = true, cols: string[] | null = null, tagCol = -1;
  const SEPS: Record<string, string> = { tab: "\t", comma: ",", semicolon: ";", pipe: "|", space: " ", colon: ":" };
  const body: string[] = [];
  for (const l of text.split(/\r?\n/)) {
    const h = l.match(/^#([a-z ]+):(.*)$/i);
    if (h) {
      const k = h[1].trim().toLowerCase(), v = h[2].trim();
      if (k === "separator") sep = SEPS[v.toLowerCase()] ?? (v.length === 1 ? v : sep);
      else if (k === "html") html = v === "true";
      else if (k === "columns") cols = v.split(sep === "\t" ? /\t/ : sep).map((c) => c.trim().toLowerCase());
      else if (k === "tags column") tagCol = Number(v) - 1;
      continue;
    }
    body.push(l);
  }
  text = body.join("\n");
  if (!raw.includes("#separator") && !text.includes("\t") && text.includes(",")) sep = ",";
  let data = rows(text, sep).filter((r) => r.some((c) => c.trim()));
  const first = data[0]?.map((c) => c.trim().toLowerCase());
  if (!cols && first && first.includes("front") && first.includes("back")) { cols = first; data = data.slice(1); }
  const at = (name: string, fallback: number) => (cols ? cols.indexOf(name) : fallback);
  const iF = at("front", 0), iB = at("back", 1), iS = cols ? Math.max(cols.indexOf("source"), cols.indexOf("sourceref")) : -1;
  const iT = tagCol >= 0 ? tagCol : cols ? cols.indexOf("tags") : -1;
  const clean = (s = "") => (html ? htmlToText(s) : s.trim());
  return data.slice(0, max).flatMap((r) => {
    const front = clean(r[iF]).slice(0, 2000), back = clean(r[iB]).slice(0, 4000);
    if (!front || (!back && !hasCloze(front))) return [];
    const tags = iT >= 0 && r[iT] ? r[iT].trim().split(/\s+/).map((x) => x.replace(/_/g, " ")).filter(Boolean).slice(0, 10) : undefined;
    const source = iS >= 0 && r[iS] ? clean(r[iS]).slice(0, 120) || undefined : undefined;
    return [{ front, back, source, tags }];
  });
}

/* ---------- Cloze deletions: {{c1::answer}} and {{c1::answer::hint}} ---------- */

interface ClozePart { n: number; answer: string; hint?: string; start: number; end: number }

/** Finds cloze spans by counting braces, so math like {{c1::$x^{2}$}} or \frac{a}{b} inside stays whole. */
export function clozeParts(text: string): ClozePart[] {
  const out: ClozePart[] = [];
  const re = /\{\{c(\d+)::/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let depth = 0, i = m.index + m[0].length, split = -1;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (ch === "{") depth++;
      else if (ch === "}") { if (depth === 0 && text[i + 1] === "}") break; depth = Math.max(0, depth - 1); }
      else if (ch === ":" && text[i + 1] === ":" && depth === 0 && split < 0) split = i;
    }
    if (i >= text.length) break;
    const inner = text.slice(m.index + m[0].length, i);
    const answer = split < 0 ? inner : text.slice(m.index + m[0].length, split);
    const hint = split < 0 ? undefined : text.slice(split + 2, i);
    out.push({ n: Number(m[1]), answer, hint: hint?.trim() || undefined, start: m.index, end: i + 2 });
    re.lastIndex = i + 2;
  }
  return out;
}

export const hasCloze = (s: string) => clozeParts(s).length > 0;

/** One card per cloze number: that blank hidden ([…] or [hint]), the others shown; the back shows the answer in bold. */
export function expandCloze(text: string, extra = ""): { front: string; back: string }[] {
  const parts = clozeParts(text);
  const nums = [...new Set(parts.map((p) => p.n))].sort((a, b) => a - b);
  const render = (n: number, reveal: boolean) => {
    let out = "", at = 0;
    for (const p of parts) {
      out += text.slice(at, p.start);
      out += p.n !== n ? p.answer : reveal ? `**${p.answer}**` : `[${p.hint ?? "…"}]`;
      at = p.end;
    }
    return out + text.slice(at);
  };
  return nums.map((n) => ({ front: render(n, false), back: render(n, true) + (extra.trim() ? `\n\n${extra.trim()}` : "") }));
}

/** Imported rows become cards; a cloze row becomes one card per number. */
export function toCards(rowsIn: ImportedCard[]): ImportedCard[] {
  return rowsIn.flatMap((r) => (hasCloze(r.front) ? expandCloze(r.front, r.back).map((c) => ({ ...r, ...c })) : [r]));
}

/* ---------- Cram: "exam tomorrow" ---------- */

export type CramFilter = "all" | "marked" | "hard";
export const isHard = (c: Pick<Card, "ease" | "difficulty">) => c.ease < 2.3 || c.difficulty === "hard";

/** Cards for a cram run, shuffled. Cram never touches the SM-2 schedule. */
export function cramQueue<T extends Pick<Card, "id" | "ease" | "difficulty" | "marked">>(cards: T[], filter: CramFilter, rnd = Math.random): T[] {
  const pick = cards.filter((c) => filter === "all" || (filter === "marked" ? c.marked : isHard(c)));
  for (let i = pick.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pick[i], pick[j]] = [pick[j], pick[i]]; }
  return pick;
}

/** After an answer: a known card leaves the queue, a missed one comes back three cards later (or at the end). */
export function cramNext<T>(queue: T[], knew: boolean): T[] {
  const [head, ...rest] = queue;
  if (knew || head === undefined) return rest;
  const at = Math.min(3, rest.length);
  return [...rest.slice(0, at), head, ...rest.slice(at)];
}

/** Pull the first JSON array out of a model's answer (it may be wrapped in a ```json block or text). */
export function parseJsonArray(text: string): unknown[] | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced ? fenced[1] : text;
  const a = src.indexOf("["), z = src.lastIndexOf("]");
  if (a < 0 || z <= a) return null;
  try { const v = JSON.parse(src.slice(a, z + 1)); return Array.isArray(v) ? v : null; } catch { return null; }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function validCards(raw: unknown[] | null): { front: string; back: string; source?: string; difficulty?: Card["difficulty"] }[] {
  return (raw ?? []).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const front = str(o.front, 500), back = str(o.back, 1500);
    if (!front || !back) return [];
    const d = o.difficulty;
    return [{ front, back, source: str(o.sourceRef ?? o.source, 120) || undefined, difficulty: d === "easy" || d === "medium" || d === "hard" ? d : undefined }];
  });
}

export interface QuizQ { q: string; options?: string[]; answer: number | string; explain: string; source?: string }

export function validQuiz(raw: unknown[] | null): QuizQ[] {
  return (raw ?? []).flatMap((x): QuizQ[] => {
    const o = (x ?? {}) as Record<string, unknown>;
    const q = str(o.q ?? o.question, 600), explain = str(o.explain ?? o.explanation, 1500);
    if (!q) return [];
    const options = Array.isArray(o.options) ? o.options.map((v) => str(v, 300)).filter(Boolean).slice(0, 6) : undefined;
    if (options && options.length >= 2) {
      const a = Number(o.answer);
      if (!Number.isInteger(a) || a < 0 || a >= options.length) return [];
      return [{ q, options, answer: a, explain, source: str(o.sourceRef ?? o.source, 120) || undefined }];
    }
    const ans = str(o.answer, 1500);
    return ans ? [{ q, answer: ans, explain, source: str(o.sourceRef ?? o.source, 120) || undefined }] : [];
  });
}
