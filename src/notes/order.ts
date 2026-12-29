/** The order of what is in a notebook, and what kind each thing is, for "only the slides". */
export const SORTS = ["newest", "oldest", "name", "type"] as const;
export type Sort = (typeof SORTS)[number];
export const TYPES = ["note", "canvas", "pdf", "slides", "doc", "sheet", "image", "code", "other"] as const;
export type Type = (typeof TYPES)[number];
/** "recent" is the same two weeks as on the shelf (semesters.ts). */
export type Only = "all" | "recent" | Type;

interface Thing { kind: "note" | "file"; title: string; at: number; file?: { name: string; kind: string; paper?: string } }
const ENDS: [Type, RegExp][] = [
  ["pdf", /^pdf$/], ["slides", /^(pptx?|ppsx?|key|odp)$/], ["doc", /^(docx?|odt|rtf|pages|txt|md|markdown|html?|sdocx|note|goodnotes|tex)$/], ["sheet", /^(xlsx?|csv|tsv|ods|numbers)$/],
  ["image", /^(png|jpe?g|webp|gif|heic|heif|svg|bmp|tiff?)$/], ["code", /^(py|ipynb|c|h|cpp|hpp|cc|java|jsx?|tsx?|json|m|r|sql|sh|css|xml|ya?ml|go|rs|kt|swift|scala|hs|asm|v|vhd|s)$/],
];
/** By the end of the name; a file with no such end, by what it was found to be when it was added. */
export function typeOf(x: Thing): Type {
  const f = x.file; if (x.kind === "note" || !f) return "note"; if (f.paper) return "canvas";
  const end = f.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "", hit = ENDS.find(([, r]) => r.test(end));
  return hit ? hit[0] : f.kind === "pdf" || f.kind === "image" ? f.kind : ["text", "markdown", "html", "sdocx"].includes(f.kind) ? "doc" : "other";
}
const FRESH = 14 * 864e5;
export const passes = (x: Thing, only: Only, now: number) => only === "all" || (only === "recent" ? x.at > now - FRESH : typeOf(x) === only);
/** What can be asked for here: only kinds that are really in it, and only when it would change anything. */
export function choices(items: Thing[], now: number): Only[] {
  const has = new Set(items.map(typeOf)), fresh = items.filter((x) => passes(x, "recent", now)).length;
  const out: Only[] = [...(fresh && fresh < items.length ? ["recent" as const] : []), ...(has.size > 1 ? TYPES.filter((k) => has.has(k)) : [])];
  return out.length ? ["all", ...out] : [];
}
export function sorted<T extends Thing>(items: T[], sort: Sort, coll: Intl.Collator): T[] {
  const newest = (a: T, b: T) => b.at - a.at || coll.compare(a.title, b.title);
  return [...items].sort(sort === "oldest" ? (a, b) => a.at - b.at || coll.compare(a.title, b.title) : sort === "name" ? (a, b) => coll.compare(a.title, b.title) || b.at - a.at : sort === "type" ? (a, b) => TYPES.indexOf(typeOf(a)) - TYPES.indexOf(typeOf(b)) || newest(a, b) : newest);
}
/** When it was changed: today the hour, before that the day. */
export function stamp(lang: string, day: Intl.DateTimeFormatOptions): (at: number) => string {
  const l = lang === "he" ? "he-IL" : "en-GB", d = new Intl.DateTimeFormat(l, day), h = new Intl.DateTimeFormat(l, { hour: "2-digit", minute: "2-digit" });
  return (at) => (new Date(at).toDateString() === new Date().toDateString() ? h : d).format(at);
}
