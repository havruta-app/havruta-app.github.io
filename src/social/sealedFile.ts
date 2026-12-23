import { parseJson } from "../lib/safe";
/**
 * End-to-end encrypted attachments for study groups.
 * Each file gets its own random AES-GCM-256 key and IV. The ciphertext covers the original name,
 * type and the bytes, so the uploaded blob (`<random>.hvenc` in the sender's cloud) reveals only its size.
 * The key travels inside the group post, which is itself encrypted with the group key.
 * The receiver checks SHA-256 of the blob before decrypting.
 */

export const SEALED_LIMIT = 25 * 1024 * 1024;
export const SEALED_WARN = 10 * 1024 * 1024;

export interface SealedRef { k: string; iv: string; sha256: string }
export interface Opened { name: string; type: string; bytes: Uint8Array<ArrayBuffer> }

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha256Hex = async (b: Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest("SHA-256", b));

export async function sealBytes(name: string, type: string, bytes: Uint8Array): Promise<{ blob: Uint8Array<ArrayBuffer>; ref: SealedRef }> {
  if (bytes.length > SEALED_LIMIT) throw new Error("TOO_BIG");
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const meta = new TextEncoder().encode(JSON.stringify({ n: name.slice(0, 200), t: type.slice(0, 100) }));
  const plain = new Uint8Array(4 + meta.length + bytes.length);
  new DataView(plain.buffer).setUint32(0, meta.length);
  plain.set(meta, 4);
  plain.set(bytes, 4 + meta.length);
  const blob = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  return { blob, ref: { k: b64u(raw), iv: b64u(iv), sha256: await sha256Hex(blob) } };
}

export async function sealFile(file: File) {
  return sealBytes(file.name, file.type, new Uint8Array(await file.arrayBuffer()));
}

/** Throws "TAMPERED" when the blob isn't the one the sender uploaded, "BAD_KEY" when it doesn't decrypt. */
export async function openSealed(blob: Uint8Array<ArrayBuffer>, ref: SealedRef): Promise<Opened> {
  if ((await sha256Hex(blob)) !== ref.sha256) throw new Error("TAMPERED");
  let plain: Uint8Array;
  try {
    const key = await crypto.subtle.importKey("raw", unb64u(ref.k), "AES-GCM", false, ["decrypt"]);
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(ref.iv) }, key, blob));
  } catch { throw new Error("BAD_KEY"); }
  const len = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
  const meta = parseJson<{ n?: string; t?: string }>(new TextDecoder().decode(plain.subarray(4, 4 + len)), {});
  return { name: String(meta.n ?? "file").slice(0, 200), type: String(meta.t ?? ""), bytes: plain.slice(4 + len) };
}

/**
 * What may be shown inline, decided by the bytes themselves and never by the claimed type or name.
 * HTML, SVG and everything else are only offered as a download (as application/octet-stream).
 */
export function safePreview(bytes: Uint8Array): "image/png" | "image/jpeg" | "application/pdf" | null {
  const at = (sig: number[]) => sig.every((v, i) => bytes[i] === v);
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // %PDF-
  return null;
}

/** A Blob for the opened file: a safe inline type when the bytes match one, otherwise a plain download. */
export function openedBlob(o: Opened): { blob: Blob; inline: boolean } {
  const kind = safePreview(o.bytes);
  return { blob: new Blob([o.bytes], { type: kind ?? "application/octet-stream" }), inline: !!kind };
}

const DRIVE = "https://drive.usercontent.google.com";
/** Addresses that may return the raw bytes of a shared cloud link, best first. */
export function directUrls(url: string): string[] {
  try {
    const u = new URL(url);
    if (/(^|\.)dropbox\.com$/.test(u.hostname)) {
      u.searchParams.delete("dl"); u.searchParams.set("raw", "1");
      const page = u.toString(); u.hostname = "dl.dropboxusercontent.com"; // the file host, which lets other sites read
      return [u.toString(), page];
    }
    const id = u.hostname === "drive.google.com" ? /\/file\/d\/([\w-]+)/.exec(u.pathname)?.[1] ?? u.searchParams.get("id") : null;
    if (id) return [`${DRIVE}/download?id=${encodeURIComponent(id)}&export=download`];
  } catch { /* fall through */ }
  return [url];
}
/** Google Drive never lets a page read a file; the extension can, once the student allows that one address. */
export const viaExtensionUrl = (url: string): string | null => directUrls(url).find((u) => u.startsWith(`${DRIVE}/`)) ?? null;

export function isSealedRef(x: unknown): x is SealedRef {
  const r = x as SealedRef;
  return !!r && typeof r.k === "string" && /^[A-Za-z0-9_-]{43}$/.test(r.k) && typeof r.iv === "string" && /^[A-Za-z0-9_-]{16}$/.test(r.iv) && typeof r.sha256 === "string" && /^[0-9a-f]{64}$/.test(r.sha256);
}
