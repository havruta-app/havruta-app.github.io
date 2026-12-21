/**
 * The project owner's PUBLIC key (Nostr), from the build variable VITE_ADMIN_PUBKEY (a GitHub
 * repository variable, not a secret: it is public by nature). Accepts npub… or 64-char hex.
 * The private key never appears in the code, the repository or CI.
 * When unset (local development, forks), every owner feature is off and does nothing.
 */

// A small bech32 decoder (BIP-173), so the first page load doesn't carry a whole encoding library for one npub.
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function polymod(values: number[]) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i];
  }
  return chk >>> 0;
}
function bech32Decode(str: string): { prefix: string; bytes: number[] } | null {
  const s = str.toLowerCase();
  if (str !== s && str !== str.toUpperCase()) return null;
  const pos = s.lastIndexOf("1");
  if (pos < 1 || pos + 7 > s.length || s.length > 90) return null;
  const prefix = s.slice(0, pos);
  const data: number[] = [];
  for (const ch of s.slice(pos + 1)) { const v = CHARSET.indexOf(ch); if (v < 0) return null; data.push(v); }
  const expanded = [...prefix].map((c) => c.charCodeAt(0) >> 5).concat(0, [...prefix].map((c) => c.charCodeAt(0) & 31));
  if (polymod(expanded.concat(data)) !== 1) return null;
  let acc = 0, bits = 0; const bytes: number[] = [];
  for (const v of data.slice(0, -6)) {
    acc = (acc << 5) | v; bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 0xff); }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 0xff)) return null;
  return { prefix, bytes };
}

export function normalizePubkey(raw: string | undefined | null): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (/^[0-9a-f]{64}$/i.test(v)) return v.toLowerCase();
  if (v.startsWith("npub1")) {
    const d = bech32Decode(v);
    return d && d.prefix === "npub" && d.bytes.length === 32 ? d.bytes.map((b) => b.toString(16).padStart(2, "0")).join("") : null;
  }
  return null;
}

export const ADMIN_PUBKEY: string | null = normalizePubkey(import.meta.env.VITE_ADMIN_PUBKEY as string | undefined);
export const ownerEnabled = () => ADMIN_PUBKEY !== null;

/** Optional Cloudflare Web Analytics token (public, like the beacon itself). */
/** The Cloudflare Web Analytics site token for havruta-app.github.io. Public by design (it is in every page); a build variable overrides it. */
const SITE_ANALYTICS_TOKEN = "c473279f308a4c559d18421d3af47137";
export const CF_ANALYTICS_TOKEN: string | null = ((import.meta.env.VITE_CF_ANALYTICS_TOKEN as string | undefined) ?? "").trim()
  || (typeof location !== "undefined" && location.hostname === "havruta-app.github.io" ? SITE_ANALYTICS_TOKEN : null); // copies elsewhere are not counted
