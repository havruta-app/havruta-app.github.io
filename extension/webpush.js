/**
 * Sends a notification to the student's own phone through the free push service of its browser (Web Push).
 * The content is encrypted for that phone alone (RFC 8291); Google, Apple or Mozilla pass it on and can't read it.
 * Only the phone's address, its public key and the key it made for this computer are kept, in this browser.
 */
const enc = new TextEncoder();
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const un = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

const HOSTS = /^(fcm\.googleapis\.com|jmt17\.google\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
/** A phone record from the page, checked field by field; null when anything is off. */
export function cleanPhone(p) {
  try {
    const u = new URL(p.endpoint), key = /^[\w-]{40,90}$/;
    if (u.protocol !== "https:" || u.port || !HOSTS.test(u.hostname) || p.endpoint.length > 1000) return null;
    if (!key.test(p.p256dh) || !/^[\w-]{20,30}$/.test(p.auth) || ![p.vapid.x, p.vapid.y, p.vapid.d].every((v) => key.test(v))) return null;
    return { endpoint: u.href, p256dh: p.p256dh, auth: p.auth, vapid: { x: p.vapid.x, y: p.vapid.y, d: p.vapid.d } };
  } catch { return null; }
}

/**
 * What the student approves before anything goes to the phone: the address of its push service and, in Firefox, also its
 * own "data collection" consent, because a notice with a course name leaves this browser (encrypted).
 * Other browsers don't know that kind of permission and would refuse the whole request.
 */
export const phoneAccess = (origin, firefox) => ({ origins: [origin], ...(firefox ? { data_collection: ["websiteContent"] } : {}) });
export const isFirefox = (runtime) => runtime.getURL("").startsWith("moz-extension:");

async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bytes * 8));
}

/** `fixed` (salt and key pair) is for the test with the standard's own example. */
export async function encryptPush(text, phone, fixed) {
  const curve = { name: "ECDH", namedCurve: "P-256" }, theirs = un(phone.p256dh);
  const pair = fixed?.pair ?? await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const mine = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, curve, false, []) }, pair.privateKey, 256));
  const ikm = await hkdf(un(phone.auth), shared, join(enc.encode("WebPush: info\0"), theirs, mine), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16), iv = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]), join(enc.encode(text), new Uint8Array([2])));
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, new Uint8Array(ct));
}

export async function vapidHeader(phone, now) {
  const { x, y, d } = phone.vapid;
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x, y, d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o) => b64u(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(phone.endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: "https://havruta-app.github.io" })}`;
  return `vapid t=${head}.${b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head)))}, k=${b64u(join(new Uint8Array([4]), un(x), un(y)))}`;
}

/** "ok", "gone" (the phone was disconnected) or "failed" (no network, service busy…). */
export async function sendPush(phone, message, { fetchImpl = fetch, now = Date.now() } = {}) {
  try {
    const res = await fetchImpl(phone.endpoint, {
      method: "POST", credentials: "omit",
      headers: { TTL: "172800", Urgency: "normal", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", Authorization: await vapidHeader(phone, now) },
      body: await encryptPush(JSON.stringify(message), phone),
    });
    return res.ok ? "ok" : res.status === 404 || res.status === 410 ? "gone" : "failed";
  } catch { return "failed"; }
}
