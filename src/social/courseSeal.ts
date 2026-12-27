/**
 * Seals what is written in a course's public feed, so relays, their search pages and passers-by see no text.
 * This is not secrecy: anyone who knows the institution and the course's number can work the key out, and everyone with
 * the course in Havruta does. Things for certain people only belong in a group, which has a random key.
 *
 * The key comes from the institution and the code themselves, never from the room ids on the event (those are public).
 * One content key per text, wrapped for each code the course is known by: classmates always share the one from the short
 * name, and other years share the number found or typed later (see codeOf in moodle/sync.ts).
 */
import { db, type Course } from "../db/db";
import { b64 } from "../crypto/vault";
import { canonicalCode, normaliseCode } from "../crypto/hash";
import { institutionById } from "../moodle/institutions";

const SALT = "havruta:course-seal|v1", MAX_WRAPS = 4;
interface Sealed { hvs: 1; w: string[]; c: string }
type Room = { courseHash?: string; courseKey?: string };
const text = (s: string) => new TextEncoder().encode(s);

const keys = new Map<string, Promise<CryptoKey>>();
export function sealKey(institutionId: string, code: string): Promise<CryptoKey> {
  const id = `${institutionId}|${normaliseCode(code)}`;
  let k = keys.get(id);
  if (!k) {
    k = crypto.subtle.importKey("raw", text(id), "HKDF", false, ["deriveKey"]).then((m) =>
      crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: text(SALT), info: text("feed") }, m, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    keys.set(id, k);
  }
  return k;
}
async function lock(key: CryptoKey, data: BufferSource) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64.encode(iv)}.${b64.encode(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data))}`;
}
async function unlock(key: CryptoKey, sealed: string) {
  const [iv, ct] = sealed.split(".");
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64.decode(iv) }, key, b64.decode(ct));
}

/** The keys of this room: from the student's own course that has one of its ids. Empty when they have no such course. */
async function keysOf({ courseHash, courseKey }: Room): Promise<CryptoKey[]> {
  let mine: Course[] = courseHash ? await db.courses.where("courseHash").equals(courseHash).toArray() : [];
  if (!mine.length && courseKey) mine = await db.courses.filter((c) => c.courseKey === courseKey || c.altKey === courseKey).toArray();
  const ids = new Map<string, [string, string]>();
  for (const c of mine) {
    const inst = (await db.accounts.get(c.accountId))?.institutionId;
    if (!inst) continue;
    for (const code of [canonicalCode(c.shortname, institutionById(inst)?.canonicalCodeRules), c.courseCode]) if (code) ids.set(`${inst}|${normaliseCode(code)}`, [inst, code]);
  }
  return Promise.all([...ids.values()].slice(0, MAX_WRAPS).map(([i, c]) => sealKey(i, c)));
}

/** null when no key can be made (then the caller decides). */
export async function sealForCourse(room: Room, plain: string): Promise<string | null> {
  const wraps = await keysOf(room);
  if (!wraps.length) return null;
  const raw = crypto.getRandomValues(new Uint8Array(32)), once = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  return JSON.stringify({ hvs: 1, w: await Promise.all(wraps.map((k) => lock(k, raw))), c: await lock(once, text(plain)) } satisfies Sealed);
}

/** The text inside; the content itself when it was never sealed (older posts); null when it can't be opened here. */
export async function openForCourse(room: Room, content: string): Promise<string | null> {
  let s: Partial<Sealed> | null;
  try { s = JSON.parse(content) as Partial<Sealed>; } catch { return content; }
  if (s?.hvs !== 1) return content;
  if (typeof s.c !== "string" || !Array.isArray(s.w)) return null;
  const mine = await keysOf(room);
  for (const w of s.w.slice(0, MAX_WRAPS)) for (const k of mine) {
    try {
      const once = await crypto.subtle.importKey("raw", await unlock(k, String(w)), "AES-GCM", false, ["decrypt"]);
      return new TextDecoder().decode(await unlock(once, s.c));
    } catch { /* wrapped for another code */ }
  }
  return null;
}
