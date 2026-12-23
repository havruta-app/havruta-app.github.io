/**
 * The phone's side of notifications from the student's own computer. No server: the phone makes a push address with a
 * key pair for that computer, and leaves both on the public relays for ten minutes, encrypted with a code shown on the
 * phone. The student types the code on the computer. The code has 60 random bits and is stretched, so it can't be guessed.
 */
import { SimplePool, finalizeEvent, getPublicKey } from "nostr-tools";
import { getKV, setKV } from "../db/db";
import { isIOS, isStandalone } from "../pwa/install";
import { decryptForGroup, encryptForGroup, relays } from "../social/nostr";

export interface PhoneAddress { endpoint: string; p256dh: string; auth: string; vapid: { x: string; y: string; d: string } }
export const PUSH_ON = "push.since"; // on the phone, this device only
const LIFE = 10 * 60, ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => ALPHABET[b % 32]).join("");
export const showCode = (c: string) => c.replace(/(.{4})(?=.)/g, "$1-");
/** Letters that look like digits are read as digits. Null when it is not a whole code. */
export function readCode(typed: string): string | null {
  const c = typed.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/[^0-9A-Z]/g, "");
  return c.length === 12 && [...c].every((x) => ALPHABET.includes(x)) ? c : null;
}
async function keysOf(code: string) {
  const enc = new TextEncoder(), base = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode("havruta-phone-push-v1"), iterations: 250_000, hash: "SHA-256" }, base, 512));
  return { sk: bits.slice(0, 32), key: btoa(String.fromCharCode(...bits.slice(32))) };
}

/** "ok", or why this browser can't: iPhone needs Havruta on the Home Screen. */
export function phoneCan(): "ok" | "ios" | "no" {
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "ok";
  return isIOS() && !isStandalone() ? "ios" : "no";
}

/** Must run from a click. Connecting again replaces the computer that was connected before. */
export async function makeAddress(): Promise<PhoneAddress> {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("DENIED");
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey), reg = await navigator.serviceWorker.ready;
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await crypto.subtle.exportKey("raw", pair.publicKey) });
  return { endpoint: sub.endpoint, p256dh: b64u(sub.getKey("p256dh")!), auth: b64u(sub.getKey("auth")!), vapid: { x: jwk.x!, y: jwk.y!, d: jwk.d! } };
}
export async function phoneConnected(): Promise<boolean> {
  if (!(await getKV(PUSH_ON, 0)) || phoneCan() !== "ok") return false;
  return !!(await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription());
}
export async function phoneOff() {
  await setKV(PUSH_ON, 0);
  await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe();
}

export async function leaveAddress(a: PhoneAddress, code: string, urls?: string[]) {
  const { sk, key } = await keysOf(code), now = Math.floor(Date.now() / 1000), pool = new SimplePool(), at = urls ?? await relays();
  const ev = finalizeEvent({ kind: 30078, created_at: now, tags: [["d", "havruta-push"], ["expiration", String(now + LIFE)]], content: await encryptForGroup(key, JSON.stringify(a)) }, sk);
  try { await Promise.any(pool.publish(at, ev)); } catch { throw new Error("RELAYS"); }
  finally { setTimeout(() => pool.close(at), 3000); }
}
/** On the computer. NOT_FOUND: a wrong code, or more than ten minutes passed. */
export async function fetchAddress(code: string, urls?: string[]): Promise<PhoneAddress> {
  const { sk, key } = await keysOf(code), pool = new SimplePool(), at = urls ?? await relays();
  try {
    const ev = await pool.get(at, { kinds: [30078], authors: [getPublicKey(sk)], "#d": ["havruta-push"] }, { maxWait: 6000 });
    if (!ev || ev.created_at < Date.now() / 1000 - LIFE - 60) throw new Error("NOT_FOUND");
    return JSON.parse(await decryptForGroup(key, ev.content)) as PhoneAddress;
  } finally { pool.close(at); }
}
