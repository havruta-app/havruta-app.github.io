/**
 * Text from course files, read in the browser. Nothing is uploaded.
 * PDF via pdf.js (loaded only when needed), PowerPoint and Word by unzipping their XML,
 * text and code files as they are. Scanned PDFs (pictures of pages) have no text: we say so.
 */
import { looksVisualHebrew, type Page } from "./search";

export type DocKind = "pdf" | "pptx" | "docx" | "text";
export interface Extracted { kind: DocKind; pages: Page[]; /** Pages with (almost) no text: likely scanned images. */ emptyPages: number; visualHebrew: boolean }

const TEXT = /\.(txt|md|markdown|py|c|h|cpp|hpp|cc|java|js|jsx|ts|tsx|json|csv|tex|m|r|sql|sh|html?|css|xml|ya?ml|ipynb|go|rs|kt|swift|scala|hs|asm|v|vhd|s)$/i;

export function kindOf(name: string): DocKind | null {
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.pptx$/i.test(name)) return "pptx";
  if (/\.docx$/i.test(name)) return "docx";
  if (TEXT.test(name)) return "text";
  return null;
}

export const MAX_FILE_BYTES = 40 * 1024 * 1024;

export async function extract(blob: Blob, name: string): Promise<Extracted> {
  const kind = kindOf(name);
  if (!kind) throw new Error("UNSUPPORTED");
  if (blob.size > MAX_FILE_BYTES) throw new Error("TOO_BIG");
  let pages: Page[];
  if (kind === "pdf") pages = await pdfPages(blob);
  else if (kind === "pptx") pages = await officePages(blob, "pptx");
  else if (kind === "docx") pages = await officePages(blob, "docx");
  else pages = textPages(await blob.text(), name);
  const emptyPages = pages.filter((p) => p.text.replace(/\s/g, "").length < 8).length;
  return { kind, pages, emptyPages, visualHebrew: looksVisualHebrew(pages.map((p) => p.text).join("\n")) };
}

/** Notebooks: the cells' source. Other text: pages of ~60 lines so citations stay useful. */
export function textPages(text: string, name: string): Page[] {
  if (/\.ipynb$/i.test(name)) {
    try {
      const nb = JSON.parse(text) as { cells?: { cell_type?: string; source?: string | string[] }[] };
      text = (nb.cells ?? []).map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source ?? "")).join("\n\n");
    } catch { /* keep the raw text */ }
  }
  const lines = text.split(/\r?\n/);
  const pages: Page[] = [];
  for (let i = 0; i < lines.length; i += 60) pages.push({ n: pages.length + 1, text: lines.slice(i, i + 60).join("\n") });
  return pages;
}

async function pdfPages(blob: Blob): Promise<Page[]> {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const pages: Page[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = "";
      for (const it of content.items as { str?: string; hasEOL?: boolean }[]) {
        if (typeof it.str !== "string") continue;
        text += it.str + (it.hasEOL ? "\n" : " ");
      }
      pages.push({ n, text: text.replace(/ +\n/g, "\n").trim() });
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return pages;
}

const decodeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, "&");

/** Paragraph-aware text from Office XML: one line per paragraph. */
export function officeXmlText(xml: string, para: "a:p" | "w:p", run: "a:t" | "w:t"): string {
  return xml.split(new RegExp(`</${para}>`)).map((p) => {
    const parts = [...p.matchAll(new RegExp(`<${run}(?:\\s[^>]*)?>([^<]*)</${run}>`, "g"))].map((m) => decodeXml(m[1]));
    return parts.join("");
  }).filter((l) => l.trim()).join("\n");
}

const MAX_UNPACKED = 300 * 1024 * 1024;

async function officePages(blob: Blob, kind: "pptx" | "docx"): Promise<Page[]> {
  const { unzipSync, strFromU8 } = await import("fflate");
  let size = 0; // a small file can unpack to gigabytes: stop at an amount no real document reaches
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()), {
    filter: (f) => (size += f.originalSize) < MAX_UNPACKED && (kind === "pptx" ? /^ppt\/(slides|notesSlides)\/\w+\d+\.xml$/.test(f.name) : f.name === "word/document.xml"),
  });
  if (kind === "docx") {
    const xml = files["word/document.xml"];
    if (!xml) return [];
    // Word has no fixed pages; split at explicit page breaks, else every ~40 paragraphs.
    const text = officeXmlText(strFromU8(xml).replace(/<w:br w:type="page"\/>/g, "</w:p>\f<w:p>"), "w:p", "w:t");
    const blocks = text.split("\f");
    const out: Page[] = [];
    for (const b of blocks) {
      const lines = b.split("\n");
      for (let i = 0; i < lines.length; i += 40) out.push({ n: out.length + 1, text: lines.slice(i, i + 40).join("\n") });
    }
    return out;
  }
  const num = (f: string) => Number(f.match(/(\d+)\.xml$/)?.[1] ?? 0);
  const slides = Object.keys(files).filter((f) => f.startsWith("ppt/slides/")).sort((a, b) => num(a) - num(b));
  return slides.map((f) => {
    const n = num(f);
    const notes = files[`ppt/notesSlides/notesSlide${n}.xml`];
    const body = officeXmlText(strFromU8(files[f]), "a:p", "a:t");
    const extra = notes ? officeXmlText(strFromU8(notes), "a:p", "a:t").replace(/^\d+$/gm, "").trim() : "";
    return { n, text: extra ? `${body}\n\n${extra}` : body };
  });
}
