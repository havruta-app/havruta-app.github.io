/**
 * Reads a Notion export ("Markdown & CSV": .zip, a .zip inside a .zip, or single .md files) into notes.
 * Loaded only when the import window opens. Works on text alone: tags are taken apart into Markdown, never kept as HTML.
 *  1. readExport: files → pages (names cleaned, nothing converted yet), with limits on size and number of files.
 *  2. toNotes: the chosen pages → notes, with links between them turned into [[links]].
 */
import { numbered, unnumber } from "../util/numbered";
export interface NotionPage {
  /** Where it was in the export; links point to it. */
  path: string;
  title: string;
  /** The page it was inside of. */
  parent: string;
  body: string;
  formulas: number;
  toggles: number;
  images: number;
}
export interface NotionExport { pages: NotionPage[]; /** Database tables (.csv), pictures and other files, which are left out. */ tables: number; others: number }
export class NotionError extends Error { constructor(public code: "tooBig" | "tooMany" | "bad" | "empty") { super(code); } }

export const LIMITS = { input: 300 * 1024 * 1024, text: 60 * 1024 * 1024, page: 3 * 1024 * 1024, entries: 20_000, pages: 1500, depth: 3 };
export const MAX_NOTE = 400_000;

const ID = /[0-9a-f]{32}/i;
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/** Names written as UTF-8 without saying so come out as Latin letters: "×¡×™×›×•×" instead of "סיכום". */
function utf8Name(n: string): string {
  if (!/[\u0080-\u00ff]/.test(n) || /[^\u0000-\u00ff]/.test(n)) return n;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(n, (c) => c.charCodeAt(0))); } catch { return n; }
}
/** "Week%201 0f3c…9a.md" → "Week 1". */
export function cleanName(segment: string): string {
  return decode(segment).slice(-400).replace(/\.(md|markdown|csv)$/i, "").replace(/[\s_-]+[0-9a-f]{32}(?=$|_all$)/i, "").replace(/^[0-9a-f]{32}$/i, "").replace(/\s+/g, " ").trim();
}
/** A title that can also be written inside [[ ]]. */
const TITLE = 80;
const linkable = (s: string) => s.replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim().slice(0, TITLE).trim();
const key = (path: string) => decode(path).normalize("NFC").toLowerCase();

const isMd = (n: string) => /\.(md|markdown)$/i.test(n);
const isZip = (n: string) => /\.zip$/i.test(n);
const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|\._)/;

export async function readExport(files: { name: string; bytes: () => Promise<Uint8Array>; size: number }[], limits = LIMITS): Promise<NotionExport> {
  const { unzipSync } = await import("fflate");
  const texts: { path: string; text: string }[] = [];
  const paths = new Set<string>();
  let entries = 0, total = 0, tables = 0, others = 0;
  const count = (n: string) => { if (/\.csv$/i.test(n)) { if (!/_all\.csv$/i.test(n)) tables++; } else others++; };
  const take = (path: string, b: Uint8Array) => {
    if (texts.length >= limits.pages) throw new NotionError("tooMany");
    // Two files dropped together can have the same name.
    for (let i = 2, first = path; paths.has(path); i++) path = first.replace(/(\.\w+)$/, ` (${i})$1`);
    paths.add(path);
    texts.push({ path, text: new TextDecoder().decode(b).replace(/^\uFEFF/, "") });
  };
  const open = (b: Uint8Array, base: string, depth: number) => {
    let got: Record<string, Uint8Array>;
    const cost = new Map<string, number>();
    try {
      // The archive's index is checked before anything is unpacked, and the unpacker never writes more than the size declared there
      // (or, for a file stored as it is, its size in the archive: both are counted).
      got = unzipSync(b, { filter: (f) => {
        if (f.name.endsWith("/") || JUNK.test(f.name)) return false;
        if (++entries > limits.entries) throw new NotionError("tooMany");
        if (!isMd(f.name) && !isZip(f.name)) { count(f.name); return false; }
        const size = Math.max(f.size, f.originalSize);
        cost.set(f.name, size);
        if (isMd(f.name) && size > limits.page) throw new NotionError("tooBig");
        if ((total += size) > (isZip(f.name) ? limits.input : limits.text)) throw new NotionError("tooBig");
        return true;
      } });
    } catch (e) { throw e instanceof NotionError ? e : new NotionError("bad"); }
    for (const [name, data] of Object.entries(got)) {
      if (isMd(name)) take(base + utf8Name(name), data);
      else if (depth >= limits.depth) throw new NotionError("tooBig");
      // Only the text inside an inner archive counts towards the limit, not the archive around it.
      else { total -= cost.get(name) ?? 0; open(data, base, depth + 1); }
    }
  };
  for (const f of files) {
    if (f.size > limits.input) throw new NotionError("tooBig");
    if (isZip(f.name)) open(await f.bytes(), "", 1);
    else if (isMd(f.name)) { if (f.size > limits.page) throw new NotionError("tooBig"); take(f.name, await f.bytes()); }
    else count(f.name);
  }
  const pages = texts.map(({ path, text }) => page(path, text)).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  if (!pages.length) throw new NotionError("empty");
  return { pages, tables, others };
}

function page(path: string, raw: string): NotionPage {
  const parts = path.split("/");
  let body = raw.replace(/\r\n?/g, "\n");
  // Notion shortens file names; the heading at the top has the whole title.
  const h = body.match(/^\s*#[ \t]+([^\n]+)\n?/);
  const plain = h ? h[1].replace(/\*\*|__|`/g, "").replace(/\\([^\w\s])/g, "$1").trim() : "";
  // A title too long for a note stays whole at the top of the text.
  if (h) body = plain.replace(/\s+/g, " ").length > TITLE ? body.trimStart() : body.slice(h[0].length);
  let fence = "";
  const code = body.split("\n").filter((l) => { const f = /^[ \t]*(```|~~~)/.exec(l)?.[1]; if (fence) { if (f === fence) fence = ""; return false; } fence = f ?? ""; return !f; }).join("\n");
  return {
    path, body: body.trim(), title: linkable(plain || cleanName(parts[parts.length - 1])), parent: parts.length > 1 ? linkable(cleanName(parts[parts.length - 2])) : "",
    formulas: (code.match(/\$\$[\s\S]+?\$\$|\$[^\s$](?:[^$\n]*[^\s$])?\$(?!\d)/g) ?? []).length,
    toggles: (code.match(/<details\b/gi) ?? []).length,
    images: (code.match(/!\[[^\]\n]*\]\(/g) ?? []).length,
  };
}

/* ---------- Converting ---------- */

const DROP = "script|style|iframe|object|embed|svg|template|noscript|audio|video|form|head|title";
const TAGS = `${DROP}|details|summary|aside|br|hr|div|span|p|a|img|u|s|i|b|em|strong|mark|del|ins|sub|sup|small|font|kbd|center|table|thead|tbody|tfoot|tr|td|th|colgroup|col|ul|ol|li|h[1-6]|blockquote|pre|code|figure|figcaption|source|input|button|select|option|textarea|link|meta|base|html|body|section|article|header|footer|nav|main|picture|math|label`;
// A real tag has real attributes, so "if a <b and c> d" is left alone. Longer names are never sums, so for them anything goes.
const ANY_TAG = new RegExp(`<\\/?(?:${TAGS})(?:\\s+(?:[\\w:@.-]+\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'<>]+)|(?:open|checked|disabled|hidden|selected|controls|reversed)(?=[\\s/>])))*\\s*\\/?>`, "gi");
const LOOSE_TAG = new RegExp(`<\\/?(?:${TAGS.split("|").filter((x) => /^[a-z]{3,}$/.test(x)).join("|")})(?=[\\s/>])[^<>]*>`, "gi");

const quote = (s: string) => s.trim().split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");

/** Replaces `<x …>inner</x>` pairs, in one pass: an opening tag that is never closed costs nothing. */
function pairs(s: string, open: RegExp, close: string, f: (tag: string, inner: string) => string): string {
  const re = new RegExp(open.source, "gi"), shut = new RegExp(close, "gi");
  let out = "", at = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const start = shut.lastIndex = m.index + m[0].length, end = shut.exec(s)?.index;
    if (end === undefined) break;
    const gt = s.indexOf(">", end);
    out += s.slice(at, m.index) + f(m[0], s.slice(start, end));
    at = re.lastIndex = close === "-->" ? end + 3 : gt < 0 ? s.length : gt + 1;
  }
  return out + s.slice(at);
}

/** Toggles become `> [!toggle]- title`, callouts `> [!note]`: quotes that Havruta shows as such, and that stay readable anywhere else. */
function blocks(s: string): string {
  type Open = { tag: string; text: string; head?: string };
  const stack: Open[] = [{ tag: "", text: "" }];
  const top = () => stack[stack.length - 1];
  const close = () => {
    const x = stack.pop()!;
    if (x.tag === "summary") { const d = top(); if (d.tag === "details" && d.head === undefined) d.head = x.text; else d.text += x.text; return; }
    if (x.tag === "details") { top().text += `\n\n> [!toggle]- ${(x.head ?? "").replace(/\s+/g, " ").replace(/^\s*#+\s+/, "").trim() || "…"}\n${quote(x.text)}\n\n`; return; }
    // The callout's own picture: an emoji alone at the start, or an <img>.
    const text = x.text.replace(/<img\b[^<>]*>/gi, "").trim().replace(/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u200d\ufe0f\u20e3]|\p{Emoji_Modifier})+\s*/u, "");
    top().text += `\n\n> [!note]\n${quote(text)}\n\n`;
  };
  let at = 0;
  for (const m of s.matchAll(/<(\/?)(details|summary|aside)(?=[\s/>])[^<>]*>/gi)) {
    top().text += s.slice(at, m.index); at = m.index + m[0].length;
    const tag = m[2].toLowerCase();
    if (!m[1]) { if (stack.length < 12) stack.push({ tag, text: "" }); }
    else if (stack.some((x) => x.tag === tag)) { while (top().tag !== tag) close(); close(); }
  }
  top().text += s.slice(at);
  while (stack.length > 1) close();
  return stack[0].text;
}

function tables(s: string): string {
  return pairs(s, /<table\b[^<>]*>/, "</table", (_, inner) => {
    const rows = inner.split(/<tr\b[^<>]*>/i).slice(1).map((r) => r.split(/<t[dh]\b[^<>]*>/i).slice(1).map((c) => c.replace(/<\/t[dhr]\s*>[\s\S]*$/i, "").replace(/\s+/g, " ").replace(/\|/g, "/").trim())).filter((r) => r.length);
    if (!rows.length) return "";
    const line = (r: string[]) => `| ${r.join(" | ")} |`;
    return `\n\n${line(rows[0])}\n| ${rows[0].map(() => "---").join(" | ")} |\n${rows.slice(1).map(line).join("\n")}\n\n`;
  });
}

function untag(s: string): string {
  for (let i = 0; i < 20; i++) {
    const next = DROP.split("|").reduce((x, tag) => pairs(x, new RegExp(`<${tag}(?=[\\s/>])[^<>]*>`), `</${tag}`, () => ""), pairs(s, /<!--/, "-->", () => ""))
      .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6])\s*>/gi, "\n").replace(/<hr\b[^<>]*>/gi, "\n---\n")
      .replace(/<(strong|b)(?:\s[^<>]*)?>([^<]*)<\/\1\s*>/gi, (_, _t, x: string) => (x.trim() ? `**${x.trim()}**` : ""))
      .replace(ANY_TAG, "").replace(LOOSE_TAG, "");
    if (next === s) break; // removing one tag can uncover another ("<scr<b>ipt>")
    s = next;
  }
  return s;
}

/** Text outside code and math goes through `f`; code and math stay exactly as written. */
function outside(s: string, f: (x: string) => string): string {
  const keep: string[] = [];
  const hold = (x: string) => `\uE000${keep.push(x) - 1}\uE001`;
  const marked = s.replace(/[\uE000-\uE002]/g, "")
    .replace(/^([ \t]*(?:>[ \t]*)*)(```+|~~~+)([^\n]*)\n([\s\S]*?)(?:^[ \t]*(?:>[ \t]*)*\2[ \t]*$|$(?![\s\S]))/gm, (_, pre: string, _f, lang: string, code: string) => {
      // Notion indents code inside lists; the block itself starts at the margin.
      const cut = pre.length, deep = pre.split(">").length - 1;
      if (deep) { const marks = new RegExp(`^[ \\t]*(?:>[ \\t]?){0,${deep}}`); code = code.split("\n").map((l) => l.replace(marks, "")).join("\n"); }
      return (deep ? "> ".repeat(deep) : "") + hold(`\`\`\`${lang.trim()}\n${code.split("\n").map((l) => (deep ? l : l.slice(0, cut).trim() ? l.trimStart() : l.slice(cut))).join("\n").replace(/\n$/, "")}\n\`\`\``);
    })
    .replace(/\$`([^`\n]+)`\$/g, (_, x: string) => hold(`$${x.trim()}$`)) // Notion's newer way to write a formula in a line
    .replace(/`[^`\n]+`/g, hold)
    .replace(/(?<!\\)\$\$([\s\S]+?)\$\$/g, (_, x: string) => hold(`$$${x.includes("\n") ? `\n${x.trim()}\n` : x.trim()}$$`))
    .replace(/(?<!\\)\$[^\s$](?:[^$\n]*[^\s$\\])?\$(?!\d)/g, hold)
    .replace(/\\\((?=[^\n]*[\\^_={}])([^\n]{1,400}?)\\\)/g, (_, x: string) => hold(`$${x.trim()}$`));
  let out = f(marked);
  for (let i = 0; i < 5 && /\uE000/.test(out); i++) out = out.replace(/^(.*?)\uE000(\d+)\uE001/gm, (_, pre: string, n: string) => {
    const x = keep[Number(n)] ?? "";
    // A block inside a quote keeps the quote marks on every line.
    const mark = pre.match(/^(?:>[ \t]?)+/)?.[0] ?? "";
    return x.includes("\n") && mark ? pre + x.replace(/\n/g, `\n${mark}`) : pre + x;
  });
  // More than one held piece on a line needs another round per piece.
  while (/\uE000\d+\uE001/.test(out)) out = out.replace(/\uE000(\d+)\uE001/g, (_, n: string) => keep[Number(n)] ?? "");
  return out;
}

const LINK = /(!?)\[((?:[^[\]\n]|\[[^[\]\n]*\])*)\]\(((?:[^()\n]|\([^()\n]*\))*)\)/g;
const web = (href: string) => { try { const u = new URL(href); return u.protocol === "https:" || u.protocol === "http:" ? u.href.replace(/\(/g, "%28").replace(/\)/g, "%29") : null; } catch { return null; } };

export interface ConvertOptions {
  /** The note a link leads to, or null when that page is not being imported. */
  resolve?: (href: string) => string | null;
  /** The word for a picture that stayed behind. */
  picture?: string;
}
/** One page's Markdown, cleaned: no HTML at all, no links to files that do not exist here. */
export function convert(md: string, { resolve = () => null, picture = "image" }: ConvertOptions = {}): string {
  const out = outside(md.replace(/\r\n?/g, "\n"), (s) => {
    s = s.replace(/&nbsp;/g, " ");
    s = pairs(s, /<a\b[^<>]*>/, "</a", (tag, text) => `[${text.replace(/\s+/g, " ").replace(/[[\]]/g, "").trim()}](${tag.match(/href=["']?([^"'>\s]*)/i)?.[1] ?? ""})`);
    s = s.replace(/<img\b[^<>]*>/gi, (x) => `![${x.match(/alt=["']([^"']*)/i)?.[1] ?? ""}](${x.match(/src=["']([^"']*)/i)?.[1] ?? ""})`);
    s = untag(tables(blocks(s)));
    s = s.replace(LINK, (_, bang: string, label: string, href: string) => {
      const url = web(href.trim()), text = label.replace(/\\([^\w\s])/g, "$1").trim();
      if (bang) {
        const name = cleanName(text.split("/").pop() ?? "").replace(/\.(png|jpe?g|gif|webp|svg|heic|bmp)$/i, "");
        const says = name && !/^(untitled|image|תמונה)\b/i.test(name) && !ID.test(name) ? `${picture}: ${name}` : picture;
        return url ? `[${says}](${url})` : `*(${says})*`;
      }
      const note = resolve(href.trim());
      if (note) return `[[${note}]]`;
      if (url) return `[${text.replace(/[[\]]/g, "") || new URL(url).hostname}](${url})`;
      const to = href.trim(), mail = to.match(/^(?:mailto|tel):([^?]+)/i)?.[1];
      if (mail) return mail === text ? text : `${text} (${mail})`;
      if (!/[./%#:]/.test(to)) return _; // not a link at all: P[X](t)
      return isMd(text) ? cleanName(text) : text;
    });
    // Things Notion escapes that mean nothing here. Where the sign would start to mean something, the escape stays.
    s = s.replace(/(?<![\\_])\\_(?![_\\])/g, "_").replace(/ \\\*(?= )/g, " *").replace(/^([ \t]*(?:\d+)?)\\([.)#+>-])/gm, "$1\uE002$2").replace(/\\([#+.!()[\]<>~{}`-])/g, "$1").replace(/\uE002/g, "\\");
    return s
      .split("\n").map((l) => l
        .replace(/^[ \t]+(?=[|>#])/, "") // tables, quotes and headings inside a list
        .replace(/^([ \t]*)[*+](?=[ \t]+)/, "$1-").replace(/^([ \t]*)(?=\uE000\d+\uE001[ \t]*$)/, "")
        .trimEnd()).join("\n")
      .replace(/^(#{5,6})(?=\s)/gm, "####");
  });
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

export interface NewNote { title: string; body: string; unit?: string }

/** A free title: "Week 1", "Week 1 (2)"… */
export function freeTitle(title: string, taken: Set<string>, fallback: string): string {
  const has = (x: string) => taken.has(x.normalize("NFC").toLowerCase()), base = title || fallback, { bare, n } = unnumber(base), out = has(base) ? numbered(`${bare.slice(0, 74)} (${Math.max(2, n + 1)})`, has) : base;
  taken.add(out.normalize("NFC").toLowerCase());
  return out;
}

export function toNotes(chosen: NotionPage[], opt: { existing: string[]; untitled: string; picture: string }): NewNote[] {
  const taken = new Set(opt.existing.map((x) => x.normalize("NFC").trim().toLowerCase()));
  const titles = new Map<NotionPage, string>(chosen.map((p) => [p, freeTitle(p.title, taken, opt.untitled)]));
  const byPath = new Map(chosen.map((p) => [key(p.path), titles.get(p)!]));
  const byId = new Map(chosen.flatMap((p) => { const id = p.path.split("/").pop()!.match(/([0-9a-f]{32})\.(?:md|markdown)$/i)?.[1]; return id ? [[id.toLowerCase(), titles.get(p)!] as const] : []; }));
  return chosen.map((p) => {
    const dir = p.path.split("/").slice(0, -1);
    const resolve = (href: string): string | null => {
      const bare = href.replace(/[?#].*$/, "");
      if (/^[a-z][a-z0-9+.-]*:/i.test(bare)) return /^https:\/\/(?:[\w-]+\.)?notion\.(?:so|site|com)\//i.test(bare) ? byId.get(bare.match(/([0-9a-f]{32})$/i)?.[1]?.toLowerCase() ?? "") ?? null : null;
      if (!isMd(decode(bare))) return null;
      const at = [...dir];
      for (const seg of bare.split("/")) { if (seg === "..") at.pop(); else if (seg && seg !== ".") at.push(seg); }
      return byPath.get(key(at.join("/"))) ?? byId.get(decode(bare).match(/([0-9a-f]{32})\.(?:md|markdown)$/i)?.[1]?.toLowerCase() ?? "") ?? null;
    };
    const body = convert(p.body, { resolve, picture: opt.picture });
    return { title: titles.get(p)!, body: body.slice(0, MAX_NOTE), unit: p.parent || undefined };
  });
}
