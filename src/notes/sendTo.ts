/**
 * "Send to Notes": gets a Havruta note into Samsung Notes, Apple Notes, Notability or GoodNotes
 * without any server. Three routes, all in the browser:
 *  - the system share sheet (phones): an HTML file plus the text, which those apps accept;
 *  - rich copy: formatted HTML on the clipboard, pasted straight into a note;
 *  - files: PDF (through print), HTML or Markdown, for apps that import files.
 * Math is exported as MathML (rendered natively by Safari/Chrome); KaTeX's styled spans are removed
 * so a pasted note doesn't show every formula twice.
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Markdown, loadKatex } from "../components/Markdown";
import { safeFileName } from "../cloud/types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The note body rendered with Havruta's own (sanitizing) Markdown renderer, as HTML. */
export async function renderHtml(markdown: string): Promise<string> {
  if (/\$/.test(markdown)) await loadKatex().catch(() => null);
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Markdown, { text: markdown })));
  // Math renders in an effect once KaTeX is ready; give it a moment.
  for (let i = 0; i < 10 && /\$[^$]+\$/.test(host.textContent ?? "") && /\$/.test(markdown); i++) await new Promise((r) => setTimeout(r, 30));
  host.querySelectorAll(".katex-html").forEach((n) => n.remove());
  host.querySelectorAll("[class]").forEach((n) => n.removeAttribute("class"));
  const html = host.innerHTML;
  root.unmount();
  return html;
}

export function standaloneHtml(title: string, bodyHtml: string, dir: "rtl" | "ltr", lang: string): string {
  return `<!doctype html><html lang="${esc(lang)}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",Rubik,Arial,sans-serif;line-height:1.6;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1f2430}
pre,code{font-family:ui-monospace,Menlo,Consolas,monospace;background:#f3f4f6;border-radius:4px}pre{padding:.6rem;overflow:auto;direction:ltr;text-align:left}
code{padding:0 .2rem}math{direction:ltr}blockquote{border-inline-start:3px solid #cbd5e1;margin:0;padding-inline-start:.8rem;color:#475569}
table{border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:.2rem .5rem}h1{font-size:1.5rem}footer{margin-top:2rem;color:#94a3b8;font-size:.75rem}
@media print{body{margin:0;max-width:none}footer{display:none}}</style></head>
<body><h1>${esc(title)}</h1>${bodyHtml}<footer>Havruta · חברותא</footer></body></html>`;
}

export const fileBase = (title: string) => safeFileName(title.trim() || "note").slice(0, 80);

export interface Prepared { html: string; doc: string; md: string; text: string }

export async function prepare(title: string, markdown: string, dir: "rtl" | "ltr", lang: string): Promise<Prepared> {
  const html = await renderHtml(markdown);
  const doc = standaloneHtml(title, html, dir, lang);
  const md = `# ${title}\n\n${markdown}\n`;
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  const text = `${title}\n\n${(tmp.innerText || tmp.textContent || markdown).trim()}\n`;
  return { html, doc, md, text };
}

export const canShareFiles = () => {
  try { return typeof navigator.canShare === "function" && navigator.canShare({ files: [new File(["x"], "x.html", { type: "text/html" })] }); } catch { return false; }
};

/** Phone share sheet. Returns false when the browser has none (the caller offers copy/download). */
export async function shareNote(title: string, p: Prepared): Promise<boolean> {
  if (typeof navigator.share !== "function") return false;
  const file = new File([p.doc], `${fileBase(title)}.html`, { type: "text/html" });
  try {
    if (canShareFiles()) await navigator.share({ title, text: p.text, files: [file] });
    else await navigator.share({ title, text: p.text });
    return true;
  } catch (e) {
    if ((e as DOMException).name === "AbortError") return true;
    return false;
  }
}

/** Formatted copy (HTML + plain text); falls back to plain text. */
export async function copyRich(p: Prepared): Promise<"rich" | "plain"> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([p.html], { type: "text/html" }), "text/plain": new Blob([p.text], { type: "text/plain" }) })]);
      return "rich";
    }
  } catch { /* fall through */ }
  await navigator.clipboard.writeText(p.text);
  return "plain";
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** PDF through the browser's print dialog ("Save as PDF"). Returns false if the popup was blocked. */
export function printPdf(p: Prepared): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(p.doc.replace("</body>", "<script>addEventListener('load',()=>setTimeout(()=>print(),200))<\/script></body>"));
  w.document.close();
  return true;
}
