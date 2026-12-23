/**
 * Brings a student's submitted file into memory, so it can be shown inside Havruta instead of framing a Moodle address
 * (Moodle forbids framing). Tries, in order: the browser itself, the Havruta extension, the user's own Moodle proxy.
 * Everything stays in RAM: nothing here writes to a database, storage or a cache, and no error carries an address or token.
 */
import { extensionSupportsFiles, extensionVersion, fetchFileViaExtension, ExtensionFileError } from "../moodle/extension";

export const MAX_FILE = 50 * 1024 * 1024;
const IDLE_MS = 30_000;

export type ExtState = "none" | "old" | "noAccess" | "failed";
export type FailCode = "tooBig" | "moodle" | "expired" | "missing" | "blocked";
export class SubmissionError extends Error {
  constructor(public code: FailCode, public ext: ExtState = "none", public detail = "") { super(code); }
}

/** The site asked for a pause (429) or is failing for now (5xx). Only thrown to callers that try again themselves. */
export class BusyError extends Error { constructor(public status: number, public waitMs = 0) { super("BUSY"); } }

export interface Loaded { bytes: Uint8Array; type: string; via: "direct" | "extension" | "proxy" }
export interface LoadOptions {
  siteUrl?: string; proxyUrl?: string; signal?: AbortSignal; onProgress?: (got: number, total: number) => void;
  /** The caller waits and tries again: a busy site ends the attempt with BusyError. */
  retries?: boolean;
  /** Start with the extension: this site already refused the direct way. */
  extensionFirst?: boolean;
  /** For tests. */
  fetchImpl?: typeof fetch;
  ext?: { version: () => string | null; fetch: typeof fetchFileViaExtension };
}

/**
 * The address that accepts a token: /pluginfile.php/ needs Moodle's cookies, /webservice/pluginfile.php/ takes the token
 * and allows other sites to read it. The token is only ever added on the user's own Moodle site.
 */
export function normalizeFileUrl(url: string, opts: { token?: string; siteUrl?: string } = {}): string {
  const u = new URL(url);
  if (!/\/pluginfile\.php\//.test(u.pathname)) return u.toString();
  if (!/\/webservice\/pluginfile\.php\//.test(u.pathname)) u.pathname = u.pathname.replace("/pluginfile.php/", "/webservice/pluginfile.php/");
  if (u.searchParams.has("forcedownload")) u.searchParams.set("forcedownload", "0");
  if (opts.token && (!opts.siteUrl || new URL(opts.siteUrl).origin === u.origin)) u.searchParams.set("token", opts.token);
  return u.toString();
}

const isHtmlName = (n: string) => /\.x?html?$/i.test(n);
const head = (b: Uint8Array, n: number) => new TextDecoder().decode(b.subarray(0, n)).replace(/^\uFEFF/, "").trimStart();

/** Moodle answers some failures with "200 OK" and an error in JSON, or with its login page. Returns what it really is. */
export function disguisedError(bytes: Uint8Array, type: string, name: string): { kind: "moodle"; code: string } | { kind: "html" } | null {
  const start = head(bytes, 600);
  if (start.startsWith("{") && bytes.length < 64 * 1024 && (/json/i.test(type) || /"(error|exception|errorcode)"\s*:/.test(start))) {
    try {
      const j = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
      // A student's own .json may have an "error" field; Moodle's always comes with errorcode or exception.
      if (("error" in j || "exception" in j) && ("errorcode" in j || "exception" in j || !/\.(json|ipynb)$/i.test(name))) return { kind: "moodle", code: String(j.errorcode ?? "") };
    } catch { /* not JSON: a real file */ }
  }
  if (/^(<!doctype html|<html|<head)/i.test(start)) {
    if (!isHtmlName(name)) return { kind: "html" };
    const all = head(bytes, 200_000);
    if (/name=["']logintoken["']|id=["']page-login-index["']/i.test(all)) return { kind: "html" };
  }
  return null;
}

/** Reads a response with a size limit, giving up when nothing arrives for a while. */
async function readBody(res: Response, onProgress: LoadOptions["onProgress"], beat: () => void): Promise<Uint8Array> {
  const total = Number(res.headers.get("content-length")) || 0;
  if (total > MAX_FILE) { void res.body?.cancel().catch(() => {}); throw new SubmissionError("tooBig"); }
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader(), parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    beat();
    got += value.length;
    if (got > MAX_FILE) { void reader.cancel().catch(() => {}); throw new SubmissionError("tooBig"); }
    parts.push(value);
    onProgress?.(got, total);
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const isBusy = (s: number) => s === 429 || (s >= 500 && s < 600);

/** One attempt with fetch. Throws SubmissionError when the answer is final, any other error when the next way is worth a try. */
async function viaFetch(url: string, init: RequestInit, name: string, o: LoadOptions): Promise<{ bytes: Uint8Array; type: string }> {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  let timer = setTimeout(stop, IDLE_MS);
  const beat = () => { clearTimeout(timer); timer = setTimeout(stop, IDLE_MS); };
  o.signal?.addEventListener("abort", stop);
  try {
    // no-store: a student's file must not land in the browser's disk cache.
    const res = await (o.fetchImpl ?? fetch)(url, { mode: "cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", ...init, signal: ctl.signal });
    if (o.retries && isBusy(res.status)) { void res.body?.cancel().catch(() => {}); throw new BusyError(res.status, (Number(res.headers.get("retry-after")) || 0) * 1000); }
    const bytes = await readBody(res, o.onProgress, beat);
    const type = res.headers.get("content-type") ?? "";
    check(bytes, type, name);
    if (res.status === 404) throw new SubmissionError("missing");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { bytes, type };
  } finally { clearTimeout(timer); o.signal?.removeEventListener("abort", stop); }
}

function check(bytes: Uint8Array, type: string, name: string) {
  const bad = disguisedError(bytes, type, name);
  if (bad?.kind === "moodle") throw new SubmissionError(/invalidtoken|invalidsesskey/.test(bad.code) ? "expired" : /filenotfound/.test(bad.code) ? "missing" : "moodle", "none", bad.code.replace(/[^\w/-]/g, "").slice(0, 60));
  if (bad) throw new Error("HTML_INSTEAD_OF_FILE");
}

/** The address of a file through the personal proxy, with the token in the request body rather than the address. */
export function proxyRequest(url: string, siteUrl: string, proxyUrl: string): { url: string; body: URLSearchParams } | null {
  const u = new URL(url), site = new URL(siteUrl);
  const root = site.pathname.replace(/\/+$/, "");
  if (u.origin !== site.origin || !u.pathname.startsWith(`${root}/webservice/pluginfile.php/`)) return null;
  const target = `${site.origin}${root}`;
  const body = new URLSearchParams(u.search);
  return { url: `${proxyUrl.replace(/\/+$/, "")}/?target=${encodeURIComponent(target)}&path=${encodeURIComponent(u.pathname.slice(root.length))}`, body };
}

/** Loads one file, trying each way in turn. */
export async function loadSubmission(rawUrl: string, name: string, o: LoadOptions = {}): Promise<Loaded> {
  const url = normalizeFileUrl(rawUrl);
  const gone = () => { if (o.signal?.aborted) throw new DOMException("Aborted", "AbortError"); };
  const final = (e: unknown) => { gone(); if (e instanceof SubmissionError || e instanceof BusyError) throw e; };
  gone();
  const direct = async () => { try { return { ...(await viaFetch(url, { method: "GET" }, name, o)), via: "direct" as const }; } catch (e) { final(e); return null; } };
  const first = o.extensionFirst ? null : await direct();
  if (first) return first;

  const own = !!o.siteUrl && new URL(o.siteUrl).origin === new URL(url).origin && /\/webservice\/pluginfile\.php\//.test(new URL(url).pathname);
  const ext = o.ext ?? { version: extensionVersion, fetch: fetchFileViaExtension };
  const version = ext.version();
  let state: ExtState = !version ? "none" : !extensionSupportsFiles(version) ? "old" : "failed";
  if (own && state === "failed") {
    try {
      const r = await ext.fetch(url, { maxBytes: MAX_FILE, signal: o.signal, onProgress: o.onProgress });
      check(r.bytes, r.type, name);
      return { ...r, via: "extension" };
    } catch (e) {
      final(e);
      if (e instanceof ExtensionFileError) {
        if (e.code === "TOO_BIG") throw new SubmissionError("tooBig");
        if (e.code === "HTTP_404") throw new SubmissionError("missing");
        if (e.code === "NO_PERMISSION") state = "noAccess";
        const status = Number(/^HTTP_(\d+)$/.exec(e.code)?.[1]);
        if (o.retries && isBusy(status)) throw new BusyError(status);
      }
    }
  }

  const late = o.extensionFirst ? await direct() : null;
  if (late) return late;

  const px = own && o.proxyUrl ? proxyRequest(url, o.siteUrl!, o.proxyUrl) : null;
  if (px) {
    try { return { ...(await viaFetch(px.url, { method: "POST", body: px.body }, name, o)), via: "proxy" }; } catch (e) { final(e); }
  }
  throw new SubmissionError("blocked", state);
}

/** The last few files, in memory only, so moving back and forth between students is instant. */
export class FileCache {
  private m = new Map<string, Loaded>();
  private epoch = 0;
  constructor(private max = 6, private maxBytes = 120 * 1024 * 1024) {}
  get(k: string): Loaded | undefined {
    const v = this.m.get(k);
    if (v) { this.m.delete(k); this.m.set(k, v); }
    return v;
  }
  /** Marks the start of a load: its result is kept only if the cache was not cleared meanwhile. */
  ticket() { return this.epoch; }
  put(k: string, v: Loaded, ticket = this.epoch) {
    if (ticket !== this.epoch || v.bytes.length > this.maxBytes) return;
    this.m.delete(k); this.m.set(k, v);
    let sum = 0;
    for (const x of this.m.values()) sum += x.bytes.length;
    for (const [key, x] of this.m) { if (this.m.size <= this.max && sum <= this.maxBytes) break; this.m.delete(key); sum -= x.bytes.length; }
  }
  clear() { this.epoch++; this.m.clear(); }
  get size() { return this.m.size; }
}
export const submissionCache = new FileCache();
