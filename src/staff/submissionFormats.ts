/** Reading submitted files from memory: what a file is, text decoding, ZIP listing with limits, Word text and notebooks. */

export type Kind = "pdf" | "image" | "text" | "markdown" | "notebook" | "zip" | "docx" | "other";

const TEXT_EXT = /\.(py|pyi|c|cc|cpp|cxx|h|hpp|java|kt|js|mjs|jsx|ts|tsx|html?|xhtml|css|sql|sh|bash|ps1|bat|txt|text|log|json|csv|tsv|tex|bib|r|m|hs|rs|go|rb|php|cs|swift|scala|ml|pl|lua|asm|s|v|vhd|xml|ya?ml|toml|ini|cfg|dat|out|in)$/i;
const TEXT_NAME = /(^|\/)(makefile|dockerfile|readme|\.gitignore|license)$/i;
const IMAGE_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml" };
export const extOf = (name: string) => name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() ?? "";

function magic(b: Uint8Array): "pdf" | "zip" | "png" | "jpg" | "gif" | "webp" | "bmp" | null {
  const s = String.fromCharCode(...b.subarray(0, 12));
  if (s.startsWith("%PDF")) return "pdf";
  if (s.startsWith("PK\u0003\u0004") || s.startsWith("PK\u0005\u0006")) return "zip";
  if (s.startsWith("\u0089PNG")) return "png";
  if (s.startsWith("\u00ff\u00d8\u00ff")) return "jpg";
  if (s.startsWith("GIF8")) return "gif";
  if (s.startsWith("RIFF") && s.slice(8) === "WEBP") return "webp";
  if (s.startsWith("BM") && b.length > 26) return "bmp";
  return null;
}

/** By name, before the file is here (for the icon). */
const RANK: Kind[] = ["pdf", "docx", "notebook", "image", "markdown", "text", "zip", "other"];
/** The file to open first: the one most likely to be the work itself, in the order it was handed in. */
export const bestFile = <T,>(list: T[], name: (x: T) => string): T | undefined => list.reduce<T | undefined>((a, b) => (a === undefined || RANK.indexOf(kindByName(name(b))) < RANK.indexOf(kindByName(name(a))) ? b : a), undefined);
export function kindByName(name: string): Kind {
  const x = extOf(name);
  if (x === "pdf") return "pdf";
  if (IMAGE_MIME[x]) return "image";
  if (x === "zip") return "zip";
  if (x === "docx") return "docx";
  if (x === "ipynb") return "notebook";
  if (x === "md" || x === "markdown") return "markdown";
  return TEXT_EXT.test(name) || TEXT_NAME.test(name) ? "text" : "other";
}

/** By content first (students rename files), then by name. */
export function kindOf(name: string, b: Uint8Array): Kind {
  const m = magic(b), n = kindByName(name);
  if (m === "pdf") return "pdf";
  if (m === "zip") return n === "docx" ? "docx" : /^(xlsx|pptx|odt|ods|odp)$/.test(extOf(name)) ? "other" : "zip";
  if (m === "bmp" && n === "text") return "text";
  if (m) return "image";
  if (n === "image") return extOf(name) === "svg" ? "image" : "other";
  if (n === "pdf" || n === "zip" || n === "docx") return n === "pdf" ? "pdf" : "other";
  if (n !== "other") return n;
  return b.length > 0 && !b.subarray(0, 4000).some((c) => c === 0) && !/\.(docm?|xlsm?|pptm?|exe|bin|rar|7z|gz|tar|mp[34]|heic|class|o)$/i.test(name) ? "text" : "other";
}

export const imageMime = (name: string, b: Uint8Array) => { const m = magic(b); return IMAGE_MIME[m && IMAGE_MIME[m] ? m : extOf(name)] ?? "image/png"; };

/** UTF-8, UTF-16 with a mark, or the old Hebrew Windows encoding. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1255").decode(b); }
}

/* ---------- ZIP ---------- */
export const ZIP_LIMITS = { entries: 2000, entryBytes: 50 * 1024 * 1024, totalBytes: 500 * 1024 * 1024, ratio: 1000 };
export class ZipError extends Error { constructor(public code: "tooMany" | "tooBig" | "bad") { super(code); } }
export interface ZipEntry { path: string; label: string; size: number }

/** Old Windows zips store Hebrew names in code page 862; unzipping reads those bytes as Latin letters. */
export function fixZipName(n: string): string {
  const odd = [...n].filter((c) => c.charCodeAt(0) > 0x7f);
  return odd.length && odd.every((c) => c.charCodeAt(0) >= 0x80 && c.charCodeAt(0) <= 0x9a) ? n.replace(/[\u0080-\u009a]/g, (c) => String.fromCharCode(0x5d0 + c.charCodeAt(0) - 0x80)) : n;
}

/** What is inside, from the archive's index alone: nothing is unpacked, so a "zip bomb" cannot go off here. */
export async function listZip(b: Uint8Array, lim = ZIP_LIMITS): Promise<ZipEntry[]> {
  const { unzipSync } = await import("fflate");
  const out: ZipEntry[] = [];
  let seen = 0, total = 0, packed = 0;
  try {
    unzipSync(b, { filter: (f) => {
      if (++seen > lim.entries) throw new ZipError("tooMany");
      total += f.originalSize; packed += f.size;
      if (total > lim.totalBytes) throw new ZipError("tooBig");
      if (!f.name.endsWith("/") && !/(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|\._)/.test(f.name)) out.push({ path: f.name, label: fixZipName(f.name), size: f.originalSize });
      return false;
    } });
  } catch (e) { throw e instanceof ZipError ? e : new ZipError("bad"); }
  if (total > 20 * 1024 * 1024 && total / Math.max(1, packed) > lim.ratio) throw new ZipError("tooBig");
  return out.sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }));
}

/** Unpacks one file. The unpacker writes into a buffer of the declared size and stops if the data is longer than that. */
export async function readZipEntry(b: Uint8Array, path: string, max = ZIP_LIMITS.entryBytes): Promise<Uint8Array> {
  const { unzipSync } = await import("fflate");
  let found = false;
  try {
    const r = unzipSync(b, { filter: (f) => {
      if (found || f.name !== path) return false;
      if (f.originalSize > max) throw new ZipError("tooBig");
      return (found = true);
    } });
    if (!r[path]) throw new ZipError("bad");
    return r[path];
  } catch (e) { throw e instanceof ZipError ? e : new ZipError("bad"); }
}

/* ---------- Word ---------- */
export interface Run { text: string; b?: boolean; i?: boolean }
export type Block = { t: "p"; level: number; list: boolean; runs: Run[] } | { t: "table"; rows: string[][] } | { t: "image" };

const unXml = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (_, e: string) => {
  if (e[0] !== "#") return { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[e.toLowerCase()] ?? "";
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
});

/** Paragraphs, headings, lists and tables of a Word document as plain data (its XML never becomes markup). */
export function docxBlocks(xml: string): Block[] {
  const out: Block[] = [];
  let p: { level: number; list: boolean; runs: Run[] } | null = null, b = false, i = false, inText = false, depth = 0;
  let rows: string[][] = [], cell = "";
  const re = /<(\/?)(w:p|w:tbl|w:tr|w:tc|w:r|w:t|m:t|w:b|w:i|w:pStyle|w:numPr|w:tab|w:br|w:cr|w:drawing|w:pict|w:txbxContent|mc:Fallback)(\s[^>]*?)?(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null, skip = 0;
  const add = (text: string) => { if (depth) cell += text; else p?.runs.push({ text, ...(b && { b }), ...(i && { i }) }); };
  while ((m = re.exec(xml))) {
    const [, close, tag, attrs = "", self, text] = m;
    if (tag === "mc:Fallback") { if (!self) skip += close ? -1 : 1; continue; }
    if (skip > 0) continue;
    if (text !== undefined) { if (inText) add(unXml(text)); continue; }
    const on = !close && !/w:val="(0|false|none)"/.test(attrs);
    switch (tag) {
      case "w:tbl": if (!close) { if (!depth++) rows = []; } else if (depth && !--depth) out.push({ t: "table", rows }); break;
      case "w:tr": if (!close && depth === 1) rows.push([]); break;
      case "w:tc": if (depth === 1) { if (!close) cell = ""; else rows[rows.length - 1]?.push(cell.trim()); } break;
      case "w:p":
        if (depth) { if (close) cell += "\n"; break; }
        if (!close && !self) p = { level: 0, list: false, runs: [] };
        else if (close && p) { if (p.runs.some((r) => r.text.trim())) out.push({ t: "p", ...p }); p = null; }
        break;
      case "w:pStyle": { const h = attrs.match(/w:val="(?:heading|title)?\s*(\d)?"/i); if (p && h && /heading|title|"\d"/i.test(attrs)) p.level = Math.min(4, Number(h[1] ?? 1) || 1); break; }
      case "w:numPr": if (p && !close) p.list = true; break;
      case "w:r": b = false; i = false; break;
      case "w:b": if (!close) b = on; break;
      case "w:i": if (!close) i = on; break;
      case "w:t": case "m:t": inText = !close && !self; break;
      case "w:tab": if (!close && !/w:(pos|val)=/.test(attrs)) add("\t"); break;
      case "w:br": case "w:cr": if (!close) add("\n"); break;
      case "w:drawing": case "w:pict": if (!close && !depth) out.push({ t: "image" }); break;
    }
  }
  return out;
}

export async function readDocx(b: Uint8Array): Promise<Block[]> {
  return docxBlocks(decodeText(await readZipEntry(b, "word/document.xml", 30 * 1024 * 1024)));
}

/* ---------- Jupyter ---------- */
export interface Cell { type: "markdown" | "code" | "raw"; source: string; out: ({ t: "text" | "error"; text: string } | { t: "image"; src: string })[] }
const joined = (x: unknown) => (Array.isArray(x) ? x.filter((s) => typeof s === "string").join("") : typeof x === "string" ? x : "");

/** Cells of a notebook. HTML and script outputs are dropped; only text and PNG/JPEG pictures are shown. */
export function notebookCells(json: string): Cell[] {
  const nb = JSON.parse(json) as { cells?: unknown; worksheets?: { cells?: unknown }[] };
  const cells = Array.isArray(nb?.cells) ? nb.cells : Array.isArray(nb?.worksheets?.[0]?.cells) ? nb.worksheets![0].cells as unknown[] : null;
  if (!cells) throw new Error("NOT_A_NOTEBOOK");
  return cells.slice(0, 2000).filter((c): c is Record<string, unknown> => !!c && typeof c === "object").map((c) => {
    const out: Cell["out"] = [];
    for (const o of Array.isArray(c.outputs) ? c.outputs as Record<string, unknown>[] : []) {
      if (!o || typeof o !== "object") continue;
      const data = (o.data ?? {}) as Record<string, unknown>;
      const mime = ["image/png", "image/jpeg"].find((k) => data[k]);
      if (mime) { const s = joined(data[mime]).replace(/\s+/g, ""); if (/^[A-Za-z0-9+/=]+$/.test(s)) { out.push({ t: "image", src: `data:${mime};base64,${s}` }); continue; } }
      const err = joined(o.traceback) || (o.output_type === "error" ? `${joined(o.ename)}: ${joined(o.evalue)}` : "");
      // eslint-disable-next-line no-control-regex
      const text = (err || joined(o.text) || joined(data["text/plain"])).replace(/\u001b\[[\d;]*m/g, "");
      if (text) out.push({ t: err ? "error" : "text", text: text.slice(0, 50_000) });
    }
    return { type: c.cell_type === "markdown" ? "markdown" : c.cell_type === "raw" ? "raw" : "code", source: joined(c.source) || joined(c.input), out };
  });
}
