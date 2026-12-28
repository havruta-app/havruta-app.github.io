import { createContext, Fragment, useContext, useEffect, useState, type ReactNode } from "react";
import "./code.css";
import { useTranslation } from "react-i18next";
import { AppIcon } from "./ui/AppIcons";

/**
 * A small, safe Markdown renderer for AI answers, feed posts and replies: headings, lists, bold/italic,
 * inline code, code blocks, quotes, simple tables and math ($…$ and $$…$$).
 * It builds React elements and never turns the text into HTML. The one exception is math: KaTeX writes
 * HTML from TeX itself, with trust off (no \href, \url or \html commands), so user text never becomes markup.
 * Code and math are isolated left-to-right, so O((V+E)\log V) stays readable inside a Hebrew sentence.
 */
const ISOLATE = { unicodeBidi: "isolate" } as const;

type Katex = typeof import("katex").default;
let katexP: Promise<Katex> | null = null;
export const loadKatex = () => (katexP ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([m]) => m.default));

/** Renders TeX once KaTeX has loaded (it loads only when a text has math). Until then, and on error, shows the source. */
export function MathTex({ tex, display }: { tex: string; display?: boolean }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void loadKatex().then((k) => {
      if (!live) return;
      try {
        setHtml(k.renderToString(tex, { displayMode: !!display, throwOnError: false, trust: false, strict: "ignore", maxSize: 20, maxExpand: 300, output: "htmlAndMathml" }));
      } catch { setHtml(null); }
    }).catch(() => {});
    return () => { live = false; };
  }, [tex, display]);
  const Tag = display ? "div" : "span";
  const cls = display ? "my-1 overflow-x-auto py-1 text-center" : "";
  if (html === null) return <Tag dir="ltr" style={ISOLATE} className={`${cls} font-mono text-[0.85em] text-slate-600`}>{display ? `$$${tex}$$` : `$${tex}$`}</Tag>;
  return <Tag dir="ltr" style={ISOLATE} className={cls} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Only http(s) links become clickable; anything else (javascript:, data:) stays plain text. */
export function safeHref(href: string): string | null {
  try {
    const u = new URL(href);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch { return null; }
}

const WORDS = /^(?:and|as|async|await|begin|bool|boolean|break|case|catch|char|class|const|continue|def|default|del|do|double|elif|else|end|enum|except|export|extends|false|False|finally|float|for|from|function|if|import|in|int|interface|is|lambda|let|long|new|None|not|null|nullptr|or|pass|private|public|raise|return|select|SELECT|FROM|WHERE|JOIN|GROUP|ORDER|BY|INSERT|UPDATE|self|static|struct|switch|template|this|throw|true|True|try|type|typedef|using|var|void|while|with|yield)$/;
/** Light colouring for code: comments, strings, numbers and keywords. Text nodes only, never HTML. */
function highlight(code: string, lang: string): ReactNode {
  if (code.length > 20_000) return code;
  const hash = /^(py|python|r|sh|bash|yaml|rb|ruby|matlab|m)$/i.test(lang) || (!lang && /^\s*#/m.test(code));
  const re = new RegExp(`(${hash ? "#[^\\n]*|" : ""}${/^(sql|matlab|m)$/i.test(lang) ? "(?:--|%)[^\\n]*" : hash ? "(?!)" : "\\/\\/[^\\n]*"}|\\/\\*[\\s\\S]*?\\*\\/)|("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*')|(\\b\\d[\\w.]*)|([A-Za-z_]\\w*)`, "g");
  const out: ReactNode[] = []; let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const cls = m[1] ? "code-note" : m[2] ? "code-str" : m[3] ? "code-num" : WORDS.test(m[0]) ? "code-key" : "";
    if (!cls) continue;
    if (m.index > last) out.push(code.slice(last, m.index));
    out.push(<span key={m.index} className={cls}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  out.push(code.slice(last));
  return out;
}

/** A small picture of a text: nothing in it can be pressed. */
export const StillContext = createContext(false);
function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false), still = useContext(StillContext);
  return (
    <div className="md-code overflow-hidden rounded-lg code-box" dir="ltr" style={ISOLATE}>
      <div className="md-code-bar flex items-center justify-between px-3 py-1 text-[11px]">
        <span>{lang || "code"}</span>
        {!still && <button type="button" className="rounded px-1.5 hover:bg-white/10" onClick={() => {
          void navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
        }}>
          {copied ? <><AppIcon n="check" /> {t("md.copied")}</> : <><AppIcon n="copy" /> {t("md.copy")}</>}
        </button>}
      </div>
      <pre tabIndex={0} className="overflow-x-auto p-3 text-start text-xs leading-relaxed"><code>{highlight(code, lang)}</code></pre>
    </div>
  );
}

// Inline tokens. Math is $x$ with no space just inside the dollars and no digit right after the closing one,
// so "$5 and $10" stays text.
// A sign after a backslash is just that sign; . + - ) only where a list could start, so \d+\.\d+ in running text stays.
// ==marked== as in Obsidian and <u>…</u>, which Markdown has no sign for; both stay text inside x==1&&y==2.
export const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))|(\$[^\s$](?:[^$\n]*[^\s$])?\$(?!\d))|(\[\[[^\[\]\n]{1,80}\]\])|(\[\d{1,2}\](?!\())|(\\[*_|$#>]|(?<=^\s*\d{0,9})\\[.+)-])|((?<![\w=])==[^\s=](?:[^=\n]*[^\s=])?==(?![\w=]))|(<u>[^<\n]+<\/u>)/g;

/** Notes pass a handler so [[Title]] opens that note. Elsewhere [[…]] stays text. */
export const WikiContext = createContext<((title: string) => void) | null>(null);
/** AI answers pass a handler so a source number like [2] opens that source. Elsewhere it stays text. */
export const CiteContext = createContext<((n: number) => void) | null>(null);
/** With names for the sources, a number shows as a small label ("Lecture 4 · p. 17"); a number without a source stays text. */
export const CiteNames = createContext<((n: number) => string | undefined) | null>(null);
function CiteLink({ n }: { n: number }) {
  const open = useContext(CiteContext), names = useContext(CiteNames);
  const { t } = useTranslation();
  const name = names?.(n);
  if (!open || (names && !name)) return <>{`[${n}]`}</>;
  if (name) return <button type="button" onClick={() => open(n)} title={t("cite.open", { n })} className="mx-0.5 inline-block max-w-full truncate rounded-full bg-brand-50 px-2 align-baseline text-[0.78em] font-medium leading-5 text-brand-800 ring-1 ring-brand-100 hover:bg-brand-100"><bdi>{name}</bdi></button>;
  return <button type="button" onClick={() => open(n)} aria-label={t("cite.open", { n })} className="mx-0.5 rounded bg-brand-100 px-1 align-super text-[0.78em] font-semibold text-brand-800 hover:bg-brand-100">{n}</button>;
}
function WikiLink({ title }: { title: string }) {
  const open = useContext(WikiContext);
  if (!open) return <>{`[[${title}]]`}</>;
  return <button type="button" onClick={() => open(title)} className="rounded bg-brand-50 px-1 font-medium text-brand-700 underline decoration-dotted hover:bg-brand-100">{title}</button>;
}

function inline(text: string, key = ""): ReactNode[] {
  const out: ReactNode[] = [];
  const re = new RegExp(INLINE.source, "g");
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0], k = `${key}-${i++}`;
    if (m[9]) out.push(tok[1]);
    else if (m[10]) out.push(<mark key={k} className="md-mark">{inline(tok.slice(2, -2), k)}</mark>);
    else if (m[11]) out.push(<u key={k}>{inline(tok.slice(3, -4), k)}</u>);
    else if (m[1]) out.push(<code key={k} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em]" dir="ltr" style={ISOLATE}>{tok.slice(1, -1)}</code>);
    else if (m[6]) out.push(<MathTex key={k} tex={tok.slice(1, -1)} />);
    else if (m[7]) out.push(<WikiLink key={k} title={tok.slice(2, -2).trim()} />);
    else if (m[8]) out.push(<CiteLink key={k} n={Number(tok.slice(1, -1))} />);
    else if (m[2] || m[3]) out.push(<strong key={k}>{inline(tok.slice(2, -2), k)}</strong>);
    else if (m[4]) out.push(<em key={k}>{inline(tok.slice(1, -1), k)}</em>);
    else {
      const [, label, href] = tok.match(/^\[([^\]]+)\]\((.+)\)$/)!;
      const safe = safeHref(href);
      out.push(safe ? <a key={k} href={safe} target="_blank" rel="noopener noreferrer ugc" className="text-brand-700 underline">{label}</a> : tok);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Some models write \\( … \\) and \\[ … \\] instead of dollars. Code is left as it is. */
export const texDelims = (s: string) => (/\\[([]/.test(s) ? s.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((x, i) => (i % 2 ? x
  : x.replace(/\\\[([\s\S]*?)\\\]/g, (_, m: string) => `\n$$${m.trim().replace(/\s*\n\s*/g, " ")}$$\n`).replace(/\\\(([^\n]*?)\\\)/g, (_, m: string) => `$${m.trim()}$`))).join("") : s);

export const BLOCK_START = /^(```|#{1,4}\s|\s*([-*•]|\d+[.)])\s+|>|\||\s*\$\$)/;

/** Printing shows what is inside toggles; on screen they start closed. */
export const OpenToggles = createContext(false);

/** `> [!note] title` and `> [!toggle]- title`, as in Obsidian and GitHub. Other quotes are plain quotes. */
function Quote({ lines, depth }: { lines: string[]; depth: number }) {
  const open = useContext(OpenToggles);
  const m = lines[0].match(/^\s*\[!(\w{1,20})\]([-+]?)[ \t]*(.*)$/);
  const text = (m ? lines.slice(1) : lines).join("\n");
  // Quotes inside quotes are drawn a few levels deep; beyond that the text is shown as it is.
  const inner = !text.trim() ? null : depth < 6 ? <Markdown text={text} className="" depth={depth + 1} /> : <p>{text}</p>;
  if (!m) return <blockquote className="border-s-4 border-slate-200 ps-3 text-slate-600">{inner}</blockquote>;
  if (m[2] || m[1].toLowerCase() === "toggle") return (
    <details open={open || m[2] === "+" || undefined} className="md-toggle rounded-lg bg-slate-50 px-3 py-1.5 ring-1 ring-slate-200">
      <summary className="cursor-pointer font-medium">{inline(m[3] || "…", "s")}</summary>
      {inner && <div className="mt-1.5 border-s-2 border-slate-200 ps-3">{inner}</div>}
    </details>
  );
  return <div role="note" className="md-callout space-y-1 rounded-lg bg-sky-50 px-3 py-2">{m[3] && <p className="font-semibold">{inline(m[3], "c")}</p>}{inner}</div>;
}

export function Markdown({ text, className = "text-sm", depth = 0 }: { text: string; className?: string; /** How many quotes this text is inside of. */ depth?: number }) {
  const lines = texDelims(text.replace(/\r\n/g, "\n")).split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const k = `b${i}`;
    if (/^```/.test(line)) {
      const lang = line.slice(3).trim().replace(/[^\w+#.-]/g, "").slice(0, 20);
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push(<CodeBlock key={k} code={body.join("\n")} lang={lang} />);
      continue;
    }
    if (/^\s*\$\$/.test(line)) {
      const one = line.trim().match(/^\$\$(.+)\$\$$/);
      if (one) { blocks.push(<MathTex key={k} tex={one[1]} display />); i++; continue; }
      const body: string[] = [line.replace(/^\s*\$\$/, "")];
      i++;
      while (i < lines.length && !/\$\$\s*$/.test(lines[i])) body.push(lines[i++]);
      if (i < lines.length) body.push(lines[i++].replace(/\$\$\s*$/, ""));
      blocks.push(<MathTex key={k} tex={body.join("\n").trim()} display />);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const cls = h[1].length <= 2 ? "mt-3 text-base font-bold" : "mt-2 font-semibold";
      blocks.push(<p key={k} className={cls}>{inline(h[2], k)}</p>);
      i++;
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line);
      const items: string[] = [], deep: number[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
        const m = lines[i++].match(/^(\s*)(?:[-*•]|\d+[.)])\s+(.*)$/)!;
        deep.push(Math.min(6, Math.floor(m[1].replace(/\t/g, "    ").length / 2))); items.push(m[2]);
      }
      // Two or four spaces per level: whatever this list uses is one step.
      const step = Math.min(...deep.filter(Boolean), 6);
      const L = ordered ? "ol" : "ul";
      blocks.push(<L key={k} {...(ordered ? { start: Number(line.match(/\d+/)![0]) } : {})} className={`${ordered ? "list-decimal" : "list-disc"} space-y-0.5 ps-5`}>{items.map((x, j) => {
        const box = x.match(/^\[([ xX])\]\s+(.*)$/), at = Math.round(deep[j] / step);
        return <li key={j} className={box ? "list-none" : undefined} style={at ? { marginInlineStart: `${at * 1.25}em` } : undefined}>{box ? <><span role="checkbox" aria-label={box[2].replace(/[*`$\\]/g, "")} aria-disabled aria-checked={box[1] !== " "} className="md-box">{box[1] !== " " && <AppIcon n="check" />}</span><span className={box[1] === " " ? "" : "text-slate-500 line-through"}>{inline(box[2], `${k}-${j}`)}</span></> : inline(x, `${k}-${j}`)}</li>;
      })}</L>);
      continue;
    }
    if (/^\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) {
        if (!/^\|[\s:-]+(\|[\s:-]+)*\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim()));
        i++;
      }
      blocks.push(
        <div key={k} className="max-w-full overflow-x-auto"><table className="min-w-full border-collapse text-xs">
          <tbody>{rows.map((r, ri) => <tr key={ri} className={ri === 0 ? "bg-slate-50 font-semibold" : ""}>{r.map((c, ci) => <td key={ci} className="border border-slate-200 px-2 py-1">{inline(c, `${k}-${ri}-${ci}`)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    if (/^>\s?/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]) && !(q.length && /^>\s?\[!/.test(lines[i]))) q.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push(<Quote key={k} lines={q} depth={depth} />);
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(line)) { blocks.push(<hr key={k} className="border-slate-200" />); i++; continue; }
    if (!line.trim()) { i++; continue; }
    const para: string[] = [lines[i++]]; // always take at least one line, so odd lines never stall the loop
    while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={k}>{para.map((x, j) => <Fragment key={j}>{j > 0 && <br />}{inline(x, `${k}-${j}`)}</Fragment>)}</p>);
  }
  return <div className={`space-y-2 break-words leading-relaxed ${className}`} dir={depth ? undefined : "auto"}>{blocks}</div>;
}
