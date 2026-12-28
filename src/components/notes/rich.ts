/**
 * The note as an editable page, and back to Markdown. The file stays plain, portable Markdown: a block nobody touched is
 * written back letter for letter (its own source is kept), and only what changed is written anew.
 * Everything is built as DOM nodes; text never becomes HTML, so a note can't carry markup of its own.
 */
import { BLOCK_START, INLINE, safeHref, texDelims } from "../Markdown";

/** Invisible place for the caret beside something that can't be edited. Never saved. */
export const ZW = "\u200b";
const clean = (s: string) => s.replace(/\u200b/g, "").replace(/\u00a0/g, " ");

interface Meta { raw: string; made: string; gap: string; prev: number; tail: string | null }
const metas = new Map<number, Meta>();
let count = 0;
const metaOf = (el: Element) => metas.get(Number(el.getAttribute("data-i")));

type Attrs = Record<string, string | undefined>;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, kids: Node[] = []): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
export const mathEl = (tex: string) => el("span", { "data-tex": tex, contenteditable: "false", dir: "ltr", class: "rt-math" }, [document.createTextNode(`$${tex}$`)]);
export const mathBlockEl = (tex: string) => el("div", { "data-tex": tex, "data-block": "", contenteditable: "false", dir: "ltr", class: "rt-mathblock" }, [document.createTextNode(`$$${tex}$$`)]);
export const wikiEl = (title: string) => el("a", { "data-wiki": title, contenteditable: "false", class: "rt-wiki" }, [document.createTextNode(title)]);

/* ---------- Markdown → page ---------- */

export function inlineDom(text: string): Node[] {
  const out: Node[] = [], re = new RegExp(INLINE.source, "g");
  const plain = (s: string) => s.split("\n").forEach((x, i) => { if (i) out.push(el("br")); if (x) out.push(document.createTextNode(x)); });
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const tok = m[0];
    if (m[8]) continue; // a source number: ordinary text here
    let node: Node | null = null;
    if (m[1]) node = el("code", { dir: "ltr" }, [document.createTextNode(tok.slice(1, -1))]);
    else if (m[2] || m[3]) node = el("strong", {}, inlineDom(tok.slice(2, -2)));
    else if (m[4]) node = el("em", {}, inlineDom(tok.slice(1, -1)));
    else if (m[5]) { const [, label, href] = tok.match(/^\[([^\]]+)\]\((.+)\)$/)!, safe = safeHref(href); if (!safe) continue; node = el("a", { href: safe, "data-href": href }, inlineDom(label)); }
    else if (m[6]) node = mathEl(tok.slice(1, -1));
    else if (m[7]) node = wikiEl(tok.slice(2, -2).trim());
    else if (m[9]) node = el("span", { "data-esc": tok[1] }, [document.createTextNode(tok[1])]);
    else if (m[10]) node = el("mark", {}, inlineDom(tok.slice(2, -2)));
    else if (m[11]) node = el("u", {}, inlineDom(tok.slice(3, -4)));
    if (!node) continue;
    plain(text.slice(last, m.index)); out.push(node); last = m.index + tok.length;
  }
  plain(text.slice(last));
  return out;
}

export type ItemKind = "ul" | "ol" | "todo";
export const itemEl = (kind: ItemKind, kids: Node[] = [], depth = 0, done = false, mark?: string) =>
  el("li", { "data-k": kind, "data-d": String(Math.min(6, depth)), "data-c": kind === "todo" ? (done ? "1" : "0") : undefined, "data-m": mark }, kids);
export const preEl = (code: string, lang = "") => el("pre", { "data-lang": lang, dir: "ltr", spellcheck: "false" }, [document.createTextNode(`${code}\n`)]);
export const boxEl = (mark: string, title: string | null, kids: Node[]) => el("blockquote", { "data-box": mark || undefined }, [...(title === null ? [] : [el("p", { "data-title": "" }, inlineDom(title))]), ...kids]);
export function tableEl(rows: string[][], sep?: string): HTMLTableElement {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  return el("table", { "data-sep": sep }, [el("tbody", {}, rows.map((r) => el("tr", {}, Array.from({ length: cols }, (_, i) => el("td", {}, inlineDom(r[i] ?? ""))))))]);
}

const LIST = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/, TABLE = /^\|.*\|\s*$/, SEP = /^\|[\s:-]+(\|[\s:-]+)*\|\s*$/;

/** The blocks of a text as page nodes. Splits it exactly as the reading view does (Markdown.tsx). */
export function toDom(source: string, depth = 0): HTMLElement[] {
  const md = texDelims(source.replace(/\r\n?/g, "\n")), lines = md.split("\n"), at: number[] = [];
  lines.reduce((n, l, i) => { at[i] = n; return n + l.length + 1; }, 0);
  const out: HTMLElement[] = [];
  let i = 0, end = 0, prev = -1;
  const push = (from: number, node: HTMLElement) => {
    const stop = at[i - 1] + lines[i - 1].length, id = ++count;
    node.setAttribute("data-i", String(id));
    metas.set(id, { raw: md.slice(at[from], stop), made: blockMd(node), gap: md.slice(end, at[from]), prev, tail: null });
    end = stop; prev = id; out.push(node);
  };
  while (i < lines.length) {
    const from = i, line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^```/.test(line)) {
      const body: string[] = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      if (i < lines.length) i++;
      push(from, preEl(body.join("\n"), line.slice(3).trim().replace(/[^\w+#.-]/g, "").slice(0, 20)));
    } else if (/^\s*\$\$/.test(line)) {
      const one = line.trim().match(/^\$\$(.+)\$\$$/); let tex: string; i++;
      if (one) tex = one[1];
      else {
        const body = [line.replace(/^\s*\$\$/, "")];
        while (i < lines.length && !/\$\$\s*$/.test(lines[i])) body.push(lines[i++]);
        if (i < lines.length) body.push(lines[i++].replace(/\$\$\s*$/, ""));
        tex = body.join("\n").trim();
      }
      push(from, mathBlockEl(tex));
    } else if (/^#{1,4}\s+/.test(line)) {
      const h = line.match(/^(#{1,4})\s+(.*)$/)!; i++;
      push(from, el(`h${h[1].length}` as "h1", {}, inlineDom(h[2])));
    } else if (LIST.test(line)) {
      const items: { d: number; mark: string; text: string }[] = [];
      while (i < lines.length && LIST.test(lines[i])) { const m = lines[i++].match(LIST)!; items.push({ d: Math.min(6, Math.floor(m[1].replace(/\t/g, "    ").length / 2)), mark: m[2], text: m[3] }); }
      const step = Math.min(...items.map((x) => x.d).filter(Boolean), 6);
      push(from, el("ul", {}, items.map((x) => {
        const box = x.text.match(/^\[([ xX])\]\s+(.*)$/), deep = Math.round(x.d / step), num = /\d/.test(x.mark);
        return box && !num ? itemEl("todo", inlineDom(box[2]), deep, box[1] !== " ", x.mark) : itemEl(num ? "ol" : "ul", inlineDom(x.text), deep, false, x.mark);
      })));
    } else if (TABLE.test(line)) {
      const rows: string[][] = []; let sep: string | undefined;
      while (i < lines.length && TABLE.test(lines[i])) { const l = lines[i++].trim(); if (SEP.test(l)) sep ??= l; else rows.push(l.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim())); }
      push(from, rows.length ? tableEl(rows, sep) : el("p", {}, inlineDom(sep ?? "")));
    } else if (/^>\s?/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]) && !(q.length && /^>\s?\[!/.test(lines[i]))) q.push(lines[i++].replace(/^>\s?/, ""));
      const m = q[0].match(/^\s*\[!(\w{1,20})\]([-+]?)[ \t]*(.*)$/), inner = (m ? q.slice(1) : q).join("\n");
      // Very deep quotes stay as text, as in the reading view.
      const kids = depth < 6 ? toDom(inner, depth + 1) : [el("p", {}, inner ? [document.createTextNode(inner)] : [])];
      push(from, boxEl(m ? `[!${m[1]}]${m[2]}` : "", m ? m[3] : null, kids.length ? kids : [el("p")]));
    } else if (/^\s*(---|\*\*\*)\s*$/.test(line)) { i++; push(from, el("hr")); }
    else {
      const para = [lines[i++]];
      while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) para.push(lines[i++]);
      push(from, el("p", {}, inlineDom(para.join("\n"))));
    }
  }
  if (prev > 0) metas.get(prev)!.tail = md.slice(end);
  return out;
}

/* ---------- page → Markdown ---------- */

/** Marks go tight around the words, line by line: "** x**" is not bold anywhere. */
const around = (s: string, a: string, b = a) => s.split("\n").map((l) => { const m = l.match(/^(\s*)([\s\S]*?)(\s*)$/)!; return m[2] ? `${m[1]}${a}${m[2]}${b}${m[3]}` : l; }).join("\n");

export function inlineMd(node: Node, inEm = false): string {
  let out = "";
  const kids = [...node.childNodes];
  kids.forEach((n, i) => {
    if (n.nodeType === 3) { out += clean((n as Text).data); return; }
    if (n.nodeType !== 1) return;
    const e = n as HTMLElement, tag = e.tagName;
    if (e.dataset.tex !== undefined) { out += e.dataset.block !== undefined ? ` $${e.dataset.tex.replace(/\s*\n\s*/g, " ")}$ ` : `$${e.dataset.tex}$`; return; }
    if (e.dataset.wiki !== undefined) { out += `[[${e.dataset.wiki}]]`; return; }
    if (tag === "BR") { if (i < kids.length - 1) out += "\n"; return; }
    if (e.dataset.esc !== undefined && clean(e.textContent ?? "") === e.dataset.esc) { out += `\\${e.dataset.esc}`; return; }
    if (tag === "CODE") { const x = clean(e.textContent ?? "").replace(/\n/g, " "); out += x && !x.includes("`") ? `\`${x}\`` : x; return; }
    const inner = inlineMd(e, inEm || tag === "EM" || tag === "I");
    if (tag === "STRONG" || tag === "B") out += around(inner, inEm || /\*/.test(inner) ? "__" : "**");
    else if (tag === "EM" || tag === "I") out += around(inner, "*");
    else if (tag === "MARK") out += around(inner, "==");
    else if (tag === "U") out += around(inner, "<u>", "</u>");
    else if (tag === "A") {
      const href = e.getAttribute("data-href") ?? e.getAttribute("href") ?? "", label = inner.replace(/[\][]/g, " ").replace(/\n/g, " ").trim();
      out += label && safeHref(href) ? `[${label}](${href.replace(/\)/g, "%29").replace(/\s/g, "%20")})` : inner;
    } else out += inner;
  });
  return out;
}

const line = (s: string) => s.replace(/\s*\n\s*/g, " ");
function listMd(ul: Element): string {
  const n: number[] = [];
  return [...ul.children].map((li) => {
    const h = li as HTMLElement, d = Number(h.dataset.d) || 0, k = h.dataset.k, m = h.dataset.m;
    n.length = Math.min(n.length, d + 1);
    let mark: string;
    if (k === "ol") { n[d] = n[d] ? n[d] + 1 : Number(m?.match(/^\d+/)?.[0] ?? 1); mark = `${n[d]}${m && /\)$/.test(m) ? ")" : "."}`; } else { n[d] = 0; mark = m && !/\d/.test(m) ? m : "-"; }
    // Two spaces for each level, which is what the reading view takes as one step.
    return `${"  ".repeat(d)}${mark} ${k === "todo" ? `[${h.dataset.c === "1" ? "x" : " "}] ` : ""}${line(inlineMd(h)).trim()}`;
  }).join("\n");
}

/** One block as Markdown, written anew. */
export function blockMd(node: Element): string {
  const e = node as HTMLElement, tag = e.tagName;
  if (e.dataset.tex !== undefined) return `$$\n${e.dataset.tex}\n$$`;
  if (/^H[1-6]$/.test(tag)) { const x = line(inlineMd(e)).trim(); return x ? `${"#".repeat(Math.min(4, Number(tag[1])))} ${x}` : ""; }
  if (tag === "PRE") { const code = codeOf(e); return `\`\`\`${e.dataset.lang ?? ""}\n${code}${code ? "\n" : ""}\`\`\``; }
  if (tag === "UL" || tag === "OL") return listMd(e);
  if (tag === "HR") return "---";
  if (tag === "TABLE") {
    const rows = [...e.querySelectorAll("tr")].map((r) => [...r.children].map((c) => line(inlineMd(c)).trim().replace(/(?<!\\)\|/g, "\\|")));
    const cols = Math.max(...rows.map((r) => r.length)), old = e.dataset.sep, row = (r: string[]) => `| ${r.join(" | ")} |`;
    const sep = old && old.split("|").length - 2 === cols ? old : row(Array.from({ length: cols }, () => "---"));
    return [row(rows[0]), sep, ...rows.slice(1).map(row)].join("\n");
  }
  if (tag === "BLOCKQUOTE") {
    const kids = [...e.children], title = kids[0]?.hasAttribute("data-title") ? kids.shift() : undefined, box = e.dataset.box;
    const body = blocksMd(kids), head = box ? `${box} ${title ? line(inlineMd(title)).trim() : ""}`.trimEnd() : title ? inlineMd(title) : null;
    return [...(head === null ? [] : [head]), ...(body || head === null ? body.split("\n") : [])].map((l) => (l ? `> ${l}` : ">")).join("\n");
  }
  return inlineMd(e).replace(/^\n+|\s+$/g, "");
}
/** The code in a block; the page keeps one line break after it, so an empty last line can be seen and typed in. */
export const codeOf = (pre: Element) => { let s = ""; const walk = (n: Node) => n.childNodes.forEach((c) => { if (c.nodeType === 3) s += (c as Text).data; else if ((c as Element).tagName === "BR") s += "\n"; else walk(c); }); walk(pre); return s.replace(/\u200b/g, "").replace(/\n$/, ""); };

function blocksMd(list: Element[]): string {
  let out = "", before: Element | null = null;
  for (const b of list) {
    const m = metaOf(b), made = blockMd(b), text = m && m.made === made ? m.raw : made;
    const same = !!m && (before ? Number(before.getAttribute("data-i")) === m.prev : m.prev < 0);
    // Neighbours from the start keep what was between them; anything else gets an empty line, or two paragraphs would be read as one.
    out += (same ? m.gap : before ? "\n\n" : "") + text; before = b;
  }
  return out + ((before && metaOf(before)?.tail) || "");
}
export const toMd = (root: Element) => blocksMd([...root.children]);

/* ---------- what is pasted from other places ---------- */

/** Without onclick="…" and the like. Nothing of it would run anyway (the page's policy refuses it), but each one is an error in the console. So are <base> and <meta>, which become a tag that does nothing. */
export const noHandlers = (html: string) => html.replace(/(<[a-z][^\s/>"']*)((?:[\s/]+(?:[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)?)*)/gi, (_, tag: string, attrs: string) =>
  (/^<(base|meta)$/i.test(tag) ? "<wbr" : tag) + attrs.replace(/[\s/]+([^\s"'>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g, (a, name: string) => (/^on/i.test(name) ? "" : a)));

/** HTML from a browser, Word, Docs or Notion as Markdown. Parsed in a document that runs nothing; only known shapes come through. */
export function htmlToMd(html: string): string {
  const doc = new DOMParser().parseFromString(noHandlers(html), "text/html"), SKIP = /^(SCRIPT|STYLE|TEMPLATE|HEAD|META|LINK|NOSCRIPT|SVG|IFRAME|OBJECT|BUTTON|INPUT|TITLE)$/i;
  const inl = (n: Node): string => {
    if (n.nodeType === 3) return clean((n as Text).data).replace(/\s+/g, " ");
    if (n.nodeType !== 1) return "";
    const e = n as HTMLElement, tag = e.tagName.toUpperCase();
    if (SKIP.test(tag)) return "";
    if (e.dataset.tex !== undefined) return `$${e.dataset.tex}$`;
    if (e.dataset.wiki !== undefined) return `[[${e.dataset.wiki}]]`;
    if (e.classList.contains("katex")) { const x = e.querySelector("annotation")?.textContent?.trim(); return x ? `$${x}$` : ""; }
    if (tag === "BR") return "\n";
    if (tag === "CODE") { const x = (e.textContent ?? "").trim(); return x && !x.includes("`") ? `\`${x}\`` : x; }
    const inner = [...e.childNodes].map(inl).join(""), st = e.getAttribute("style") ?? "";
    // Google Docs wraps a whole paste in <b style="font-weight:normal">.
    const bold = (/^(B|STRONG)$/.test(tag) && !/font-weight:\s*(normal|400)/i.test(st)) || (tag === "SPAN" && /font-weight:\s*(bold|[6-9]00)/i.test(st));
    if (tag === "A") { const href = safeHref(e.getAttribute("href") ?? ""); return href && inner.trim() ? `[${inner.replace(/[\][]/g, " ").trim()}](${href.replace(/\)/g, "%29")})` : inner; }
    if (bold) return around(inner, /\*/.test(inner) ? "__" : "**");
    if (/^(I|EM)$/.test(tag) || (tag === "SPAN" && /font-style:\s*italic/i.test(st))) return /\*/.test(inner) ? inner : around(inner, "*");
    if (tag === "MARK") return around(inner, "==");
    if (tag === "U") return around(inner, "<u>", "</u>");
    return inner;
  };
  const BLOCK = "p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,pre,blockquote,table,hr,section,article,header,footer,main,figure,dl,dt,dd";
  const out: string[] = []; let run = "";
  const flush = () => { const x = run.replace(/[ \t]*\n[ \t]*/g, "\n").trim(); if (x) out.push(x); run = ""; };
  const list = (l: Element, d: number): string[] => [...l.children].flatMap((li, i) => {
    if (/^(UL|OL)$/i.test(li.tagName)) return list(li, d + 1);
    const kids = [...li.childNodes], subs = [...li.children].filter((x) => /^(UL|OL)$/i.test(x.tagName));
    const text = kids.filter((k) => !subs.includes(k as Element)).map(inl).join("").replace(/\s+/g, " ").trim(), box = li.querySelector("input[type=checkbox]");
    return [...(text ? [`${"  ".repeat(d)}${/^OL$/i.test(l.tagName) ? `${i + 1}.` : "-"} ${box ? `[${box.hasAttribute("checked") ? "x" : " "}] ` : ""}${text}`] : []), ...subs.flatMap((s) => list(s, d + 1))];
  });
  const walk = (n: Node) => {
    if (n.nodeType !== 1) { run += inl(n); return; }
    const e = n as HTMLElement, tag = e.tagName.toUpperCase();
    if (SKIP.test(tag)) return;
    if (e.dataset.tex !== undefined && e.dataset.block !== undefined) { flush(); out.push(`$$\n${e.dataset.tex}\n$$`); return; }
    if (/^H[1-6]$/.test(tag)) { flush(); const x = inl(e).replace(/\s+/g, " ").trim(); if (x) out.push(`${"#".repeat(Math.min(4, Number(tag[1])))} ${x}`); return; }
    if (tag === "UL" || tag === "OL") { flush(); const x = list(e, 0).join("\n"); if (x) out.push(x); return; }
    if (tag === "PRE") { flush(); out.push(`\`\`\`${e.dataset.lang ?? ""}\n${(e.textContent ?? "").replace(/\n$/, "")}\n\`\`\``); return; }
    if (tag === "HR") { flush(); out.push("---"); return; }
    if (tag === "TABLE") { flush(); const rows = [...e.querySelectorAll("tr")].map((r) => [...r.children].map((c) => inl(c).replace(/\s+/g, " ").trim().replace(/(?<!\\)\|/g, "\\|"))).filter((r) => r.length); if (rows.length) out.push([`| ${rows[0].join(" | ")} |`, `| ${rows[0].map(() => "---").join(" | ")} |`, ...rows.slice(1).map((r) => `| ${r.join(" | ")} |`)].join("\n")); return; }
    if (tag === "BLOCKQUOTE") { flush(); const keep = out.length; e.childNodes.forEach(walk); flush(); const inner = out.splice(keep).join("\n\n"); if (inner) out.push(inner.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n")); return; }
    if (e.querySelector(BLOCK) || e.matches(BLOCK)) { const own = e.matches(BLOCK); if (own) flush(); e.childNodes.forEach(walk); if (own) flush(); return; }
    run += inl(e);
  };
  doc.body.childNodes.forEach(walk); flush();
  return out.join("\n\n");
}
