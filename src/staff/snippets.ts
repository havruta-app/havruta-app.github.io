/** Reusable grading comments: tap the ones that fit, the score adds up, copy the feedback into Moodle. */
export interface Snippet { id: string; text: string; pts: number; cat?: string }
export interface SnippetSet { items: Snippet[]; max: number; /** Start from the full score and take points off, or from zero and add. */ from: "max" | "zero" }
export const EMPTY_SET: SnippetSet = { items: [], max: 100, from: "max" };

const r2 = (x: number) => Math.round(x * 100) / 100;
export function scoreOf(set: SnippetSet, on: Set<string>, extra = 0): number {
  const sum = set.items.filter((s) => on.has(s.id)).reduce((n, s) => n + s.pts, 0) + (Number.isFinite(extra) ? extra : 0);
  return r2(Math.min(set.max, Math.max(0, (set.from === "max" ? set.max : 0) + sum)));
}
/** "Missing the n=0 case (-4)" on one line: text and points. Only a number in brackets of its own, or one after a space, so "0..n-1" stays text. */
export function parseSnippet(line: string): { text: string; pts: number } | null {
  const m = line.trim().match(/^(.*?)(?:\s*\(\s*([+\-−–]\s?\d+(?:\.\d+)?)\s*\)|\s([+\-−–]\d+(?:\.\d+)?))$/);
  const text = (m ? m[1] : line).trim().slice(0, 300);
  return text ? { text, pts: m ? Number((m[2] ?? m[3]).replace(/[−–]/, "-").replace(/\s/g, "")) : 0 } : null;
}
export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
/** Feedback for the student. Direction marks keep "(-4)" readable inside Hebrew when pasted into Moodle. */
export function feedback(set: SnippetSet, on: Set<string>, note: string, extra: number, lang: "he" | "en"): string {
  const picked = set.items.filter((s) => on.has(s.id));
  const pts = (n: number) => (n ? ` (\u2066${signed(n)}\u2069)` : "");
  const rows = [...picked.map((s) => `• ${s.text}${pts(s.pts)}`), ...(note.trim() ? [`• ${note.trim()}${pts(extra)}`] : extra ? [`• ${lang === "he" ? "התאמה" : "Adjustment"}${pts(extra)}`] : [])];
  const score = `${lang === "he" ? "ציון" : "Score"}: \u2066${scoreOf(set, on, extra)}/${set.max}\u2069`;
  return [...rows, ...(rows.length ? [""] : []), score].join("\n");
}
export function cleanSet(raw: unknown): SnippetSet | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.items)) return null;
  const items = o.items.slice(0, 100).flatMap((x): Snippet[] => {
    const y = (x ?? {}) as Record<string, unknown>, text = typeof y.text === "string" ? y.text.replace(/\s+/g, " ").trim().slice(0, 300) : "", pts = Number(y.pts);
    return text && Number.isFinite(pts) && Math.abs(pts) <= 1000 ? [{ id: crypto.randomUUID(), text, pts: r2(pts), ...(typeof y.cat === "string" && y.cat.trim() ? { cat: y.cat.trim().slice(0, 40) } : {}) }] : [];
  });
  const max = Number(o.max);
  return items.length ? { items, max: max > 0 && max <= 1000 ? max : 100, from: o.from === "zero" ? "zero" : "max" } : null;
}
/** Adds another set's comments; the same text and points isn't added twice. */
export function mergeSet(mine: SnippetSet, add: { items: Omit<Snippet, "id">[]; max: number; from: "max" | "zero" }): SnippetSet {
  const key = (s: { text: string; pts: number }) => `${s.text}|${s.pts}`, have = new Set(mine.items.map(key));
  const items = [...mine.items, ...add.items.filter((s) => !have.has(key(s))).map((s) => ({ ...s, id: crypto.randomUUID() }))].slice(0, 100);
  return mine.items.length ? { ...mine, items } : { items, max: add.max, from: add.from };
}
