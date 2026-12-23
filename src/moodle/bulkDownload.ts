/**
 * All the files of a course (or of one section) in one ZIP, made in the browser.
 * Files are fetched with the account's own token: directly, through the Havruta extension when the site blocks other
 * pages, or through the user's own proxy. A file that can't be fetched never stops the rest; it is listed at the end.
 */
import type { CourseSection } from "../db/db";
import { BusyError, loadSubmission, SubmissionError, type FailCode, type Loaded, type LoadOptions } from "../staff/submissionLoader";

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
    if (m.modname === "url" || seen.has(f.fileurl) || !/^https?:\/\/[^/]+\/.*(pluginfile\.php\/|\/mod\/resource\/view\.php\?)/i.test(f.fileurl)) return [];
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
/** `bytes` counts what has arrived, also of files still on their way; `size` is the expected total, 0 when Moodle didn't say. */
export interface BulkProgress { done: number; total: number; bytes: number; size: number; phase: "load" | "wait" | "pack" }
export interface BulkResult { zip: Blob | null; added: number; bytes: number; failed: BulkFail[] }

/** Only plain text gets smaller. PDF, Office files, pictures, media and archives are compressed inside, so they go in as they are. */
const TEXT = /\.(txt|md|csv|tsv|html?|css|jsx?|mjs|tsx?|json|xml|svg|c|h|cc|cpp|hpp|cs|py|ipynb|java|kt|go|rs|rb|php|sql|sh|r|m|tex|bib|log|ya?ml|asm|s|v|vhdl?|rkt|ml|hs|pl|scm)$/i;
export const squeezes = (name: string) => TEXT.test(name);
/** ZIP without its 64-bit extension ends at 4 GB; stop well before that. */
const ZIP_LIMIT = 3.5 * 1024 ** 3;
/** Browsers open at most six connections to a site; one stays free for the rest of the app. */
export const LANES = 5;
/** Files being fetched at the same time are held in memory: together no more than this, by the sizes Moodle gives. */
const IN_FLIGHT = 120 * 1024 * 1024;
const TRIES = 3, SLICE = 2 * 1024 * 1024;

const nap = (ms: number, signal: AbortSignal) => new Promise<void>((ok) => {
  const end = () => { clearTimeout(timer); signal.removeEventListener("abort", end); ok(); };
  const timer = setTimeout(end, ms);
  signal.addEventListener("abort", end);
});

export async function bulkZip(files: BulkFile[], course: string, o: {
  load: (f: BulkFile, signal: AbortSignal, onBytes: (got: number) => void) => Promise<Uint8Array>;
  signal: AbortSignal; onProgress?: (p: BulkProgress) => void; limit?: number;
  /** First pause after a "busy" answer; doubles each time. For tests. */
  pauseMs?: number;
}): Promise<BulkResult> {
  const { Zip, ZipPassThrough, ZipDeflate } = await import("fflate");
  // Ends every download in progress when the user cancels, and also when the ZIP itself fails.
  const ctl = new AbortController(), cancel = () => ctl.abort();
  o.signal.addEventListener("abort", cancel);
  if (o.signal.aborted) cancel();
  const stop = () => { if (ctl.signal.aborted) throw new DOMException("Aborted", "AbortError"); };
  const paths = zipPaths(files, course), parts: Blob[] = [], failed: BulkFail[] = [];
  const size = files.every((f) => f.size) ? files.reduce((n, f) => n + f.size!, 0) : 0;
  // Big files first, so the end is not one long wait for a single file.
  const queue = files.map((_, i) => i).sort((a, b) => (files[b].size ?? 0) - (files[a].size ?? 0));
  let bad: Error | null = null, chunks: Uint8Array<ArrayBuffer>[] = [], bytes = 0, added = 0, done = 0, held = 0, pauseUntil = 0, told = 0;
  const arriving = new Map<number, number>(), waiting: (() => void)[] = [];
  const zip = new Zip((err, data) => { if (err) bad = err; else chunks.push(data as Uint8Array<ArrayBuffer>); });
  const tell = (phase: BulkProgress["phase"] = pauseUntil > Date.now() ? "wait" : "load", now = true) => {
    // Bytes arrive many times a second; the screen needs only a few updates.
    if (!now && Date.now() - told < 150) return;
    told = Date.now();
    o.onProgress?.({ done, total: files.length, bytes: [...arriving.values()].reduce((a, b) => a + b, bytes), size, phase });
  };
  /** One file, again after a pause when the site is busy. The pause is for every lane, not only this one. */
  const fetchOne = async (i: number) => {
    for (let n = 1; ; n++) {
      while (pauseUntil > Date.now() && !ctl.signal.aborted) await nap(pauseUntil - Date.now(), ctl.signal);
      stop();
      try { return await o.load(files[i], ctl.signal, (got) => { arriving.set(i, got); tell(undefined, false); }); }
      catch (e) {
        stop(); arriving.delete(i);
        if (!(e instanceof BusyError) || n === TRIES) throw e;
        const ms = Math.min(30_000, Math.max(e.waitMs, (o.pauseMs ?? 1500) * 2 ** (n - 1)));
        pauseUntil = Math.max(pauseUntil, Date.now() + ms);
        tell("wait");
      }
    }
  };
  /** In slices with a breath between them, so the page never freezes on a large file. */
  const pack = async (i: number, data: Uint8Array) => {
    const entry = squeezes(files[i].name) ? new ZipDeflate(paths[i], { level: 6 }) : new ZipPassThrough(paths[i]);
    zip.add(entry);
    for (let at = 0; ; at += SLICE) {
      const last = at + SLICE >= data.length;
      entry.push(data.subarray(at, at + SLICE), last);
      if (bad) throw bad;
      if (last) break;
      await nap(0, ctl.signal);
      stop();
    }
    // Into a Blob piece by piece: browsers keep those outside the page's memory.
    if (chunks.length) { parts.push(new Blob(chunks)); chunks = []; }
  };
  const lane = async () => {
    while (queue.length) {
      stop();
      const need = files[queue[0]].size ?? 0;
      if (held && held + need > IN_FLIGHT) { await new Promise<void>((ok) => waiting.push(ok)); continue; }
      const i = queue.shift()!, f = files[i];
      held += need;
      try {
        const data = await fetchOne(i);
        stop(); arriving.delete(i);
        if (bytes + data.length > (o.limit ?? ZIP_LIMIT)) failed.push({ file: f, code: "full" });
        else { bytes += data.length; await pack(i, data); added++; }
      } catch (e) {
        if (bad) throw bad;
        stop();
        failed.push({ file: f, code: e instanceof SubmissionError ? e.code : "network" });
      } finally { arriving.delete(i); held -= need; waiting.splice(0).forEach((ok) => ok()); }
      done++; tell();
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(LANES, files.length) }, lane));
    stop();
    if (!added) return { zip: null, added, bytes, failed };
    tell("pack");
    zip.end();
    if (bad) throw bad;
    return { zip: new Blob([...parts, ...chunks], { type: "application/zip" }), added, bytes, failed };
  } finally { cancel(); o.signal.removeEventListener("abort", cancel); }
}

/**
 * Loads files of the account. The address with the token never leaves this function. Once the site has refused the direct
 * way and the extension worked, the next files go straight to the extension.
 */
export const moodleLoader = (client: { fileUrl: (u: string) => string }, o: Pick<LoadOptions, "siteUrl" | "proxyUrl">, load: (url: string, name: string, o: LoadOptions) => Promise<Loaded> = loadSubmission) => {
  let extensionFirst = false;
  return async (f: BulkFile, signal: AbortSignal, onBytes?: (got: number) => void) => {
    const r = await load(client.fileUrl(f.url), f.name, { ...o, signal, retries: true, extensionFirst, onProgress: onBytes });
    extensionFirst = r.via === "extension";
    return r.bytes;
  };
};
