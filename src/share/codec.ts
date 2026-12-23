/**
 * Link and file transport for shared items. Tier 1: deflate-raw + base64url inside the hash route
 * (#/s/u/<payload>): no server, works offline, never expires. A leading "z" marks compressed data, "j" plain
 * JSON for browsers without CompressionStream.
 */
import { LIMITS, validateShared, type SharedItem } from "./payload";

export const b64url = {
  encode(u: Uint8Array): string {
    let s = "";
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(s: string): Uint8Array {
    if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("BAD_CHARS");
    let b: string;
    try { b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)); } catch { throw new Error("BAD_CHARS"); } // e.g. a link cut short
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  },
};

const canCompress = () => typeof CompressionStream === "function" && typeof DecompressionStream === "function";

async function pump(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { await reader.cancel().catch(() => {}); throw new Error("TOO_LARGE"); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const run = (data: Uint8Array, ts: TransformStream<Uint8Array, Uint8Array>, max: number) =>
  pump(new Blob([data as BlobPart]).stream().pipeThrough(ts), max);

/** Encode an item for a link: "z" + base64url(deflate-raw(json)), or "j" + base64url(json). */
export async function encodeItem(item: SharedItem): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(item));
  if (json.length > LIMITS.maxJsonBytes) throw new Error("TOO_LARGE");
  if (!canCompress()) return `j${b64url.encode(json)}`;
  return `z${b64url.encode(await run(json, new CompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>, LIMITS.maxJsonBytes + 1024))}`;
}

/** Decode a payload from a link or file. Throws on anything malformed, oversized or of an unknown kind. */
export async function decodeItem(payload: string): Promise<SharedItem> {
  const p = payload.trim();
  if (!p || p.length > LIMITS.maxEncodedChars) throw new Error("TOO_LARGE");
  const bytes = b64url.decode(p.slice(1));
  let json: Uint8Array;
  if (p[0] === "z") {
    if (!canCompress()) throw new Error("NO_DECOMPRESS");
    try { json = await run(bytes, new DecompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>, LIMITS.maxJsonBytes); }
    catch (e) { throw new Error((e as Error)?.message === "TOO_LARGE" ? "TOO_LARGE" : "BAD_DATA"); } // corrupt or truncated stream
  } else if (p[0] === "j") {
    if (bytes.length > LIMITS.maxJsonBytes) throw new Error("TOO_LARGE");
    json = bytes;
  } else throw new Error("BAD_FORMAT");
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json)); } catch { throw new Error("BAD_JSON"); }
  const item = validateShared(raw);
  if (!item) throw new Error("BAD_ITEM");
  return item;
}

export const linkBase = () => `${location.origin}${location.pathname}`;
export const shareUrl = (payload: string, base = linkBase()) => `${base}#/s/u/${payload}`;

/** The payload of a "#/s/u/<payload>" hash, or null. */
export function payloadFromHash(hash: string): string | null {
  const m = hash.match(/^#\/s\/u\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

/** The .havruta.json file: a wrapper, so a stray JSON file is not taken for a shared item. */
export function toFile(item: SharedItem): Blob {
  return new Blob([JSON.stringify({ havruta: "share", v: 1, item }, null, 1)], { type: "application/json" });
}
export async function fromFile(file: Blob): Promise<SharedItem> {
  if (file.size > LIMITS.maxJsonBytes * 2) throw new Error("TOO_LARGE");
  let raw: unknown;
  try { raw = JSON.parse(await file.text()); } catch { throw new Error("BAD_JSON"); }
  const o = (raw ?? {}) as { havruta?: unknown; item?: unknown };
  const item = o.havruta === "share" ? validateShared(o.item) : null;
  if (!item) throw new Error("BAD_ITEM");
  return item;
}
export const fileName = (item: SharedItem) => `${(item.title || item.t).replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 60) || item.t}.havruta.json`;
/** Link to an item kept (encrypted) on the relays; see relay.ts. */
export const relayShareUrl = (ref: string, base = linkBase()) => `${base}#/s/n/${ref}`;

/** Any text, packed the same way ("z" compressed, "j" plain). */
export async function deflate(text: string): Promise<string> {
  const u = new TextEncoder().encode(text);
  return canCompress() ? `z${b64url.encode(await run(u, new CompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>, u.length + 1024))}` : `j${b64url.encode(u)}`;
}
export async function inflate(packed: string, max: number): Promise<string> {
  const u = b64url.decode(packed.slice(1));
  return new TextDecoder().decode(packed[0] === "z" ? await run(u, new DecompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>, max) : u);
}
