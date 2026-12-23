/**
 * All the files of a course (or of one section) in one ZIP, made in the browser.
 * Files are fetched with the account's own token: directly, through the Havruta extension when the site blocks other
 * pages, or through the user's own proxy. A file that can't be fetched never stops the rest; it is listed at the end.
 */
import type { CourseSection } from "../db/db";
import { loadSubmission, SubmissionError, type FailCode, type Loaded, type LoadOptions } from "../staff/submissionLoader";

export type BulkKind = "pdf" | "pptx" | "docx" | "other";
export const KINDS: BulkKind[] = ["pdf", "pptx", "docx", "other"];
export interface BulkFile { url: string; name: string; section: string; sectionId: string; folder: string; kind: BulkKind; size?: number }

export function kindOf(name: string): BulkKind {
  const x = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
  if (x === "pdf") return "pdf";
  if (["ppt", "pptx", "pps", "ppsx", "odp", "key"].includes(x)) return "pptx";
  return ["doc", "docx", "odt", "rtf"].includes(x) ? "docx" : "other";
}

const encoder = new TextEncoder();
/** One part of a path that every system accepts: no separators, control or direction marks, reserved Windows names or trailing dots. */
export function safePart(s: string, max = 120): string {
  let x = s.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/(?<=[\u05d0-\u05ea])"(?=[\u05d0-\u05ea])/g, "״").replace(/[<>:"/\\|?*]+/g, "-").replace(/\s+/g, " ").trim();
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(x)?.[0] ?? "";
  let stem = [...(ext ? x.slice(0, -ext.length) : x)];
  while (encoder.encode(stem.join("")).length > max) stem = stem.slice(0, -1);
  x = (stem.join("").trimEnd() + ext).replace(/^[. ]+|[. ]+$/g, "");
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(x)) x = `_${x}`;
  return x || "file";
}

/** Every file Moodle stores for these sections. Links to other sites are not files. */
export function collectFiles(sections: CourseSection[]): BulkFile[] {
  const seen = new Set<string>();
  return sections.flatMap((s) => s.modules.flatMap((m) => (m.files ?? []).flatMap((f): BulkFile[] => {
    if (m.modname === "url" || seen.has(f.fileurl) || !/^https?:\/\/[^/]+\/.*pluginfile\.php\//i.test(f.fileurl)) return [];
    seen.add(f.fileurl);
    // Folders (and pages, whose file is always "index.html") keep their own name around their files.
    const inside = m.modname === "folder" || (m.files!.length > 1 || /^index\.html?$/i.test(f.filename));
    const folder = inside ? [m.name, ...(f.filepath ?? "").split("/")].filter(Boolean).map((p) => safePart(p, 80)).join("/") : "";
    return [{ url: f.fileurl, name: f.filename, section: s.name, sectionId: s.id, folder, kind: kindOf(f.filename), ...(f.size ? { size: f.size } : {}) }];
  })));
}

/** <course>/<section>/<file>, each one once: a second "slides.pdf" in the same place becomes "slides (2).pdf". */
export function zipPaths(files: BulkFile[], course: string): string[] {
  const used = new Set<string>();
  return files.map((f) => {
    const dir = [safePart(course, 80), safePart(f.section, 80), f.folder].filter(Boolean).join("/"), name = safePart(f.name);
    const ext = /\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? "", stem = ext ? name.slice(0, -ext.length) : name;
    let path = `${dir}/${name}`;
    for (let i = 2; used.has(path.toLowerCase()); i++) path = `${dir}/${stem} (${i})${ext}`;
    used.add(path.toLowerCase());
    return path;
  });
}

export type BulkFail = { file: BulkFile; code: FailCode | "full" | "network" };
export interface BulkProgress { done: number; total: number; bytes: number }
export interface BulkResult { zip: Blob | null; added: number; bytes: number; failed: BulkFail[] }

/** Already compressed: storing them as they are is much faster and hardly bigger. */
const PACKED = /\.(pdf|pptx|ppsx|docx|xlsx|odt|odp|ods|zip|rar|7z|gz|jpe?g|png|gif|webp|mp3|mp4|m4a|m4v|mov|webm|epub|apk|jar)$/i;
/** ZIP without its 64-bit extension ends at 4 GB; stop well before that. */
const ZIP_LIMIT = 3.5 * 1024 ** 3;
const LANES = 3;

export async function bulkZip(files: BulkFile[], course: string, o: {
  load: (f: BulkFile, signal: AbortSignal) => Promise<Uint8Array>;
  signal: AbortSignal; onProgress?: (p: BulkProgress) => void; limit?: number;
}): Promise<BulkResult> {
  const { Zip, ZipPassThrough, ZipDeflate } = await import("fflate");
  const stop = () => { if (o.signal.aborted) throw new DOMException("Aborted", "AbortError"); };
  const paths = zipPaths(files, course), parts: Blob[] = [], failed: BulkFail[] = [];
  let bad: Error | null = null, chunks: Uint8Array<ArrayBuffer>[] = [], bytes = 0, added = 0, done = 0, next = 0;
  const zip = new Zip((err, data) => { if (err) bad = err; else chunks.push(data as Uint8Array<ArrayBuffer>); });
  const lane = async () => {
    while (next < files.length) {
      stop();
      const i = next++, f = files[i];
      try {
        const data = await o.load(f, o.signal);
        stop();
        if (bytes + data.length > (o.limit ?? ZIP_LIMIT)) failed.push({ file: f, code: "full" });
        else {
          const entry = PACKED.test(f.name) ? new ZipPassThrough(paths[i]) : new ZipDeflate(paths[i], { level: 6 });
          zip.add(entry); entry.push(data, true);
          if (bad) throw bad;
          // Into a Blob file by file: browsers keep those outside the page's memory.
          parts.push(new Blob(chunks)); chunks = [];
          bytes += data.length; added++;
        }
      } catch (e) {
        stop();
        if (bad) throw bad;
        failed.push({ file: f, code: e instanceof SubmissionError ? e.code : "network" });
      }
      o.onProgress?.({ done: ++done, total: files.length, bytes });
    }
  };
  await Promise.all(Array.from({ length: Math.min(LANES, files.length) }, lane));
  stop();
  if (!added) return { zip: null, added, bytes, failed };
  zip.end();
  if (bad) throw bad;
  return { zip: new Blob([...parts, ...chunks], { type: "application/zip" }), added, bytes, failed };
}

/** Loads one file of the account. The address with the token never leaves this function. */
export const moodleLoader = (client: { fileUrl: (u: string) => string }, o: Pick<LoadOptions, "siteUrl" | "proxyUrl">, load: (url: string, name: string, o: LoadOptions) => Promise<Loaded> = loadSubmission) =>
  async (f: BulkFile, signal: AbortSignal) => (await load(client.fileUrl(f.url), f.name, { ...o, signal })).bytes;
