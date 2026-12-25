/** Talks to the Havruta browser extension (see /extension) through window.postMessage. */

/** Version of the extension zip this build of the site ships (kept in step with extension/manifest.json by a test). */
export const LATEST_EXTENSION = "0.12.1";

/** true when the installed extension is older than the one this site ships. */
export function extensionOutdated(installed: string | null, latest = LATEST_EXTENSION): boolean {
  if (!installed) return false;
  const a = installed.split(".").map(Number), b = latest.split(".").map(Number);
  for (let i = 0; i < 3; i++) { if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0); }
  return false;
}

export function extensionVersion(): string | null {
  return document.documentElement.dataset.havrutaExtension ?? null;
}

export const hasExtension = () => !!extensionVersion();

/** Resolves true once the extension's content script answers (or is already marked on <html>). */
export function detectExtension(timeoutMs = 800): Promise<boolean> {
  if (extensionVersion()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onMsg = (e: MessageEvent) => {
      if (e.source === window && e.data?.type === "havruta:extension-ready") { cleanup(); resolve(true); }
    };
    const timer = setTimeout(() => { cleanup(); resolve(!!extensionVersion()); }, timeoutMs);
    const cleanup = () => { clearTimeout(timer); window.removeEventListener("message", onMsg); };
    window.addEventListener("message", onMsg);
    window.postMessage({ type: "havruta:ping-extension" }, location.origin);
  });
}

export class ExtensionTokenError extends Error {
  constructor(public code: string) { super(code); }
}

/** Ask the extension to fetch a Moodle mobile token for siteUrl. The user approves and logs in in a new tab. `sso`: the site's university login, when we know it. */
export function requestTokenViaExtension(siteUrl: string, sso?: string, timeoutMs = 10 * 60 * 1000): Promise<{ token: string; verified: boolean }> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== window || d?.type !== "havruta:token-result" || d.requestId !== requestId) return;
      cleanup();
      if (d.ok && typeof d.token === "string") resolve({ token: d.token, verified: !!d.verified });
      else reject(new ExtensionTokenError(d.error ?? "UNKNOWN"));
    };
    const timer = setTimeout(() => { cleanup(); reject(new ExtensionTokenError("TIMEOUT")); }, timeoutMs);
    const cleanup = () => { clearTimeout(timer); window.removeEventListener("message", onMsg); };
    window.addEventListener("message", onMsg);
    window.postMessage({ type: "havruta:request-token", siteUrl, requestId, sso }, location.origin);
  });
}

/* ---------- files (extension 0.7.0 and up) ---------- */
export const extensionSupportsFiles = (v: string | null) => !!v && !extensionOutdated(v, "0.7.0");

/** Asks the extension for permission to this Moodle site only (it opens a page with an Allow button). */
export function requestFileAccess(siteUrl: string, timeoutMs = 3 * 60 * 1000, what: "portal" | "cloud" | false = false): Promise<void> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== window || d?.type !== "havruta:token-result" || d.requestId !== requestId) return;
      cleanup();
      if (d.ok) resolve(); else reject(new ExtensionTokenError(d.error ?? "UNKNOWN"));
    };
    const timer = setTimeout(() => { cleanup(); reject(new ExtensionTokenError("TIMEOUT")); }, timeoutMs);
    const cleanup = () => { clearTimeout(timer); window.removeEventListener("message", onMsg); };
    window.addEventListener("message", onMsg);
    window.postMessage({ type: "havruta:request-access", siteUrl, requestId, portal: what === "portal", cloud: what === "cloud" }, location.origin);
  });
}

export class ExtensionFileError extends Error { constructor(public code: string) { super(code); } }

/** Fetches a Moodle file through the extension, which is not bound by the site's framing and cross-site rules. In parts, kept only in memory. */
export const fetchFileViaExtension = (url: string, o: ReceiveOptions): Promise<{ bytes: Uint8Array; type: string }> => receiveFile({ type: "havruta:fetch-file", url }, o);
interface ReceiveOptions { maxBytes: number; signal?: AbortSignal; onProgress?: (got: number, total: number) => void; idleMs?: number }
export function receiveFile(message: Record<string, unknown>, o: ReceiveOptions): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string; name: string }> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const parts: Uint8Array[] = [];
    let got = 0, total = 0, type = "", name = "", timer = 0;
    const end = (e?: unknown) => {
      clearTimeout(timer); window.removeEventListener("message", onMsg); o.signal?.removeEventListener("abort", onAbort);
      if (e) { window.postMessage({ type: "havruta:fetch-file-cancel", requestId }, location.origin); reject(e); }
    };
    const onAbort = () => end(new DOMException("Aborted", "AbortError"));
    const beat = () => { clearTimeout(timer); timer = window.setTimeout(() => end(new ExtensionFileError("TIMEOUT")), o.idleMs ?? 30_000); };
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== window || d?.type !== "havruta:file-part" || d.requestId !== requestId) return;
      beat();
      if (d.error) return end(new ExtensionFileError(String(d.error)));
      if (d.head) { type = String(d.head.type ?? ""); name = String(d.head.name ?? ""); total = Number(d.head.size) || 0; }
      if (typeof d.chunk === "string") {
        const bin = atob(d.chunk), b = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
        parts.push(b); got += b.length;
        if (got > o.maxBytes) return end(new ExtensionFileError("TOO_BIG"));
        o.onProgress?.(got, total);
      }
      if (d.done) {
        end();
        const out = new Uint8Array(got);
        let at = 0;
        for (const p of parts) { out.set(p, at); at += p.length; }
        resolve({ bytes: out, type, name });
      }
    };
    window.addEventListener("message", onMsg);
    o.signal?.addEventListener("abort", onAbort);
    if (o.signal?.aborted) return onAbort();
    beat();
    window.postMessage({ ...message, requestId }, location.origin);
  });
}
