/**
 * "My notes": summaries the student brings from Samsung Notes, Apple Notes, GoodNotes, Notability
 * or any other app, kept per course on this device (IndexedDB). They are not
 * part of the backup file; if the student turns it on, cloud/files.ts copies them through their own cloud. A linked
 * folder (notes/folderLink.ts) can bring them back on another computer. Pure helpers here are unit-tested.
 */
export type MyFileKind = "pdf" | "image" | "text" | "markdown" | "html" | "sdocx" | "office" | "other";

export interface MyFile {
  id: string;
  courseId: string;
  name: string;
  mime: string;
  size: number;
  kind: MyFileKind;
  blob: Blob;
  /** Searchable text (extracted from PDF, text files or a Samsung Notes file), capped. */
  text?: string;
  /** Pictures found inside a .sdocx (Samsung Notes) file. */
  previews?: Blob[];
  /** "folder" = mirrors a file in the linked folder (path inside it). */
  source: "import" | "folder";
  /** Which linked folder it came from; none = the first one. */
  link?: string;
  path?: string;
  /** Folder files: the course's folder inside the linked folder, and the subfolder inside it ("" = top). */
  base?: string;
  dir?: string;
  /** A page made here to write on, and its paper; not a PDF from somewhere else. */
  paper?: string;
  /** An extra notebook it is in (notes/books.ts); none = its course's own. */
  notebookId?: string;
  lastModified?: number;
  addedAt: number;
  /** When it was last changed in the PDF studio on this device. */
  edited?: number;
  /** The real file on this computer it is saved to (pdf-studio/disk.ts), and the version of it this copy was made from. Stays on the device. */
  disk?: { path?: string; own?: true; size: number; mod: number; wait?: true };
}

export const MAX_MY_FILE = 40 * 1024 * 1024;
export const MAX_TEXT_CHARS = 120_000;
export const ACCEPT = ".pdf,.md,.markdown,.txt,.html,.htm,.png,.jpg,.jpeg,.webp,.gif,.heic,.sdocx,.docx,.pptx,.xlsx,.note,.goodnotes,.zip,.py,.c,.h,.cpp,.java,.js,.ts,.m,.sql,.tex,.ipynb,application/pdf,text/*,image/*";

const ext = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "");

export function kindOfFile(name: string, mime = ""): MyFileKind {
  const e = ext(name);
  if (e === "sdocx") return "sdocx";
  if (e === "pdf" || mime === "application/pdf") return "pdf";
  if (e === "md" || e === "markdown") return "markdown";
  if (e === "html" || e === "htm" || mime === "text/html") return "html";
  if (e === "docx" || e === "pptx") return "office";
  if (e === "txt" || CODE.test(e) || mime.startsWith("text/")) return "text";
  if (["png", "jpg", "jpeg", "webp", "gif", "heic", "heif"].includes(e) || mime.startsWith("image/")) return "image";
  return "other";
}

const CODE = /^(py|c|h|cpp|hpp|cc|java|js|jsx|ts|tsx|json|csv|tex|m|r|sql|sh|css|xml|ya?ml|ipynb|go|rs|kt|swift|scala|hs|asm|v|vhd|s)$/;
/** System and temporary files a folder holds that are not notes. */
const JUNK = /^(\.ds_store|thumbs\.db|desktop\.ini|icon\r?)$|^~\$|\.(tmp|crdownload|part|lnk|exe|msi|dll|dmg|bat|cmd|app|apk)$/i;
/** Every real file is kept: shown when the browser can, otherwise offered for download. */
export const supported = (name: string) => !!name && !name.startsWith(".") && !JUNK.test(name);

export const KIND_ICON: Record<MyFileKind, string> = { pdf: "file", image: "image", text: "file", markdown: "clipboard", html: "globe", sdocx: "sticky", office: "book", other: "clip" };

/** Plain text from an HTML export (Apple Notes / Notability "export as HTML"): blocks become lines. */
export function htmlToText(html: string): string {
  const s = html
    .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|h[1-6]|tr|blockquote|pre|ul|ol)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  return s.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** A note title from a file name: "Lecture 3 - graphs.sdocx" → "Lecture 3 - graphs". */
export const titleFromName = (name: string) => name.replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ").trim() || name;

/** Search over name and text, Hebrew/English, case and niqqud insensitive. */
const fold = (s: string) => s.normalize("NFKD").replace(/[\u0591-\u05C7\u0300-\u036f]/g, "").toLowerCase();
export function matches(f: Pick<MyFile, "name" | "text">, q: string): boolean {
  const n = fold(q.trim());
  if (!n) return true;
  const hay = fold(`${f.name} ${f.text ?? ""}`);
  return n.split(/\s+/).every((w) => hay.includes(w));
}

/* ---------- Samsung Notes (.sdocx) ---------- */

export interface SdocxResult { images: Uint8Array[]; text: string; encrypted: boolean }

const isImage = (b: Uint8Array) =>
  (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) || // PNG
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || // JPEG
  (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45); // WEBP

export const imageMime = (b: Uint8Array) => (b[0] === 0x89 ? "image/png" : b[0] === 0xff ? "image/jpeg" : "image/webp");

/**
 * Text runs stored as UTF-16LE inside Samsung's binary page files. The format is closed, so this is
 * a heuristic: it keeps runs of letters (Hebrew, Latin), digits and punctuation of 4+ characters.
 */
export function utf16Runs(b: Uint8Array, min = 4): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const start of [0, 1]) {
    let cur = "";
    const flush = () => {
      const s = cur.trim();
      if (s.length >= min && /[\p{L}]{2}/u.test(s) && !seen.has(s)) { seen.add(s); out.push(s); }
      cur = "";
    };
    for (let i = start; i + 1 < b.length; i += 2) {
      const c = b[i] | (b[i + 1] << 8);
      const ok = (c >= 0x20 && c < 0x7f) || (c >= 0x0590 && c <= 0x05ff) || c === 0x0a || (c >= 0x2000 && c <= 0x206f) || (c >= 0x00c0 && c <= 0x00ff);
      if (ok) cur += c === 0x0a ? "\n" : String.fromCharCode(c); else flush();
    }
    flush();
  }
  // Drop runs that look like identifiers or paths rather than words.
  return out.filter((s) => !/^[\w.\-/\\]+$/.test(s) || /\s/.test(s));
}

/** Reads a .sdocx (a ZIP). An encrypted or locked note has no readable parts: the caller shows a "save as PDF" tip. */
export async function readSdocx(buf: Uint8Array): Promise<SdocxResult> {
  const { unzipSync } = await import("fflate");
  let entries: Record<string, Uint8Array>;
  let size = 0;
  try { entries = unzipSync(buf, { filter: (f) => (size += f.originalSize) < 300 * 1024 * 1024 }); } catch { return { images: [], text: "", encrypted: true }; }
  const images: Uint8Array[] = [];
  const texts: string[] = [];
  for (const [name, data] of Object.entries(entries)) {
    if (!data.length) continue;
    if (isImage(data)) { if (images.length < 30 && data.length < 8 * 1024 * 1024) images.push(data); continue; }
    if (/\.(page|note|spi|dat)$/i.test(name) || !/\./.test(name.split("/").pop() ?? "")) texts.push(...utf16Runs(data));
  }
  const text = [...new Set(texts)].join("\n").slice(0, MAX_TEXT_CHARS);
  return { images, text, encrypted: !images.length && !text };
}
