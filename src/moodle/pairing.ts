/**
 * Pairing a phone from a computer that is already connected, with no server.
 *
 * The computer shows a QR code with a link to Havruta whose #fragment holds what the user chose to
 * send (Moodle connections by default; optionally preferences, study groups with the Nostr identity,
 * and AI/TURN keys), encrypted with AES-GCM-256 under a key derived (PBKDF2-SHA256) from a 6-digit
 * code shown next to the QR, never inside it. The fragment never reaches a server (not even GitHub
 * Pages), the phone removes it from the address bar before anything else runs, the link is valid for
 * 2 minutes, and its one-time nonce is remembered so the same link cannot be imported twice.
 *
 * Limit, stated plainly: the code has 6 digits. Someone holding a photo of the QR could try every
 * code offline; PBKDF2 makes each guess slow, and Moodle tokens can be revoked in Moodle
 * (Preferences → Security keys). Keys are off by default for this reason.
 */
import { CAL_KEY } from "../calendar/gcal";
import { getKV, setKV } from "../db/db";

const ITER = 250_000;
export const PAIR_TTL = 2 * 60 * 1000;
const USED = "pair.usedNonces";
const enc = new TextEncoder();

export interface PairedAccount { institutionId: string; siteUrl: string; token: string }
/** Colors and names of courses, small enough for a QR: `c` by course id, `n` by course id as [name, hidden, semester]. */
export interface PairLook { theme?: string; density?: string; c?: Record<string, string>; n?: Record<string, [string, 0 | 1, string]> }
export interface PairExtras {
  /** Preferences: selected KV settings, language, timetable rows. */
  prefs?: { kv: Record<string, unknown>; lang?: string; classes?: unknown[]; degrees?: { list: unknown[]; of: Record<string, string> }; look?: PairLook };
  /** Study groups (with their shared keys) and the Nostr secret key, so posts stay "mine". */
  groups?: { list: unknown[]; nostrSk?: string };
  /** Vault secrets: AI provider keys and TURN credentials. */
  keys?: Record<string, string>;
}
export interface PairBundle extends PairExtras { accounts: PairedAccount[]; nonce: string; exp: number }

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function keyFor(code: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export function newPairCode(): string {
  // Rejection sampling: no bias towards low codes.
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= 4_294_000_000);
  return String(a[0] % 1_000_000).padStart(6, "0");
}

export async function makePairLink(accounts: PairedAccount[], code: string, appUrl: string, now = Date.now(), extras: PairExtras = {}): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const nonce = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const body = JSON.stringify({ v: 2, exp: now + PAIR_TTL, n: nonce, a: accounts.map((a) => [a.institutionId, a.siteUrl, a.token]), ...extras });
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFor(code, salt), enc.encode(body)));
  const blob = new Uint8Array(salt.length + iv.length + ct.length);
  blob.set(salt); blob.set(iv, 16); blob.set(ct, 28);
  return `${appUrl.replace(/#.*$/, "")}#pair=${b64u(blob)}`;
}

/** Throws BAD_CODE (wrong code or damaged link) or EXPIRED. Does not mark the link as used: see claimPairNonce. */
export async function openPairLink(blob: string, code: string, now = Date.now()): Promise<PairBundle> {
  let body: { v: number; exp: number; n?: string; a: [string, string, string][] } & PairExtras;
  try {
    const raw = unb64u(blob);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(16, 28) }, await keyFor(code.replace(/\D/g, ""), raw.slice(0, 16)), raw.slice(28));
    body = JSON.parse(new TextDecoder().decode(pt));
  } catch { throw new Error("BAD_CODE"); }
  if (now > body.exp) throw new Error("EXPIRED");
  return {
    accounts: body.a.map(([institutionId, siteUrl, token]) => ({ institutionId, siteUrl, token })),
    prefs: body.prefs, groups: body.groups, keys: body.keys,
    // v1 links had no nonce: the blob itself (random salt + iv) is unique, so it serves as one.
    nonce: body.n ?? blob.slice(0, 40), exp: body.exp,
  };
}

/** Records a link's nonce on this device; throws REPLAYED if it was already imported here. */
export async function claimPairNonce(nonce: string, exp: number, now = Date.now()) {
  const used = (await getKV<{ n: string; exp: number }[]>(USED, [])).filter((u) => u.exp > now - 24 * 3600_000);
  if (used.some((u) => u.n === nonce)) throw new Error("REPLAYED");
  await setKV(USED, [...used, { n: nonce, exp }]);
}

export { capturePairLink, clearPair, notePairTry, pendingPair, storePairLink } from "./pairLink";

/* ---------- what can be sent, and how the phone takes it ---------- */

/** Settings that may travel to a phone. The receiving side applies only these, whatever the link holds. */
export const PREF_KEYS = [
  "settings.displayName", "settings.llm", "settings.relays", "settings.proxyUrl", "settings.autoSync",
  "settings.googleClientId", "settings.dropboxAppKey", "settings.msalClientId",
  "reminders.enabled", "reminders.offsets", "dash.collapsed", "dash.upcomingFilter", "grades.meta", "grades.degreeTarget", CAL_KEY,
] as const;
const KEY_NAMES = /^(llm:(anthropic|openai|gemini)|turn)$/;

export interface PairChoice { prefs: boolean; groups: boolean; keys: boolean }

export async function collectExtras(choice: PairChoice): Promise<PairExtras> {
  const { db } = await import("../db/db");
  const { vault } = await import("../crypto/vault");
  const out: PairExtras = {};
  if (choice.prefs) {
    const kv: Record<string, unknown> = {};
    for (const k of PREF_KEYS) { const v = await getKV<unknown>(k, undefined); if (v !== undefined && v !== null && v !== "") kv[k] = v; }
    out.prefs = { kv, lang: localStorage.getItem("havruta.lang") ?? undefined, classes: (await db.classes.toArray()).filter((c) => !c.deleted) };
    const degrees = (await db.degrees.toArray()).filter((d) => !d.deleted);
    out.prefs.look = await collectLook();
    if (degrees.length > 1) out.prefs.degrees = { list: degrees, of: Object.fromEntries((await db.courses.toArray()).flatMap((c) => (c.degreeId ? [[c.id, c.degreeId]] : []))) };
  }
  if (choice.groups) out.groups = { list: await db.groups.toArray(), nostrSk: (await vault.get("nostr:sk")) ?? undefined };
  if (choice.keys) {
    const keys: Record<string, string> = {};
    for (const name of ["llm:anthropic", "llm:openai", "llm:gemini", "turn"]) { const v = await vault.get(name); if (v) keys[name] = v; }
    out.keys = keys;
  }
  return out;
}

async function collectLook(): Promise<PairLook> {
  const { db } = await import("../db/db");
  const { COLORS_KEY, PREFS_KEY } = await import("../courses/prefs");
  const { colorKey } = await import("../components/ui/palette");
  const colors = await getKV<Record<string, string>>(COLORS_KEY, {}), prefs = await getKV<Record<string, { alias?: string; hidden?: boolean; semester?: string }>>(PREFS_KEY, {});
  const look: PairLook = { theme: localStorage.getItem("havruta.theme") ?? undefined, density: localStorage.getItem("havruta.density") ?? undefined, c: {}, n: {} };
  for (const c of await db.courses.toArray()) {
    const tone = colors[colorKey(c)], p = prefs[c.id];
    if (tone) look.c![c.id] = tone;
    if (p?.alias || p?.hidden || p?.semester) look.n![c.id] = [p.alias ?? "", p.hidden ? 1 : 0, p.semester ?? ""];
  }
  return look;
}

/** After the phone's first Moodle sync, when its courses are there. Everything is checked again: a link can hold anything. */
export async function applyLookExtras(look: PairLook | undefined) {
  if (!look || typeof look !== "object") return;
  const { db } = await import("../db/db");
  const { setAlias, setCourseColor, setHidden, setSemester } = await import("../courses/prefs");
  const { colorKey, isTone } = await import("../components/ui/palette");
  if (look.theme === "dark" || look.theme === "light") localStorage.setItem("havruta.theme", look.theme);
  if (look.density === "compact") localStorage.setItem("havruta.density", "compact");
  (await import("../theme")).applyLook();
  for (const c of await db.courses.toArray()) {
    const tone = look.c?.[c.id], n = look.n?.[c.id];
    if (isTone(tone)) await setCourseColor(colorKey(c), tone);
    if (!Array.isArray(n)) continue;
    if (typeof n[0] === "string" && n[0]) await setAlias(c.id, n[0]);
    if (n[1] === 1) await setHidden(c.id, true);
    if (typeof n[2] === "string" && /^\d{4}[ABS]$/.test(n[2])) await setSemester([c.id], n[2]);
  }
}

/** Summary for the phone's confirmation screen: what is inside, never the values. */
export function describeBundle(b: PairBundle) {
  return {
    sites: b.accounts.map((a) => { try { return new URL(a.siteUrl).host; } catch { return "?"; } }),
    prefs: b.prefs ? Object.keys(b.prefs.kv).length + (b.prefs.lang ? 1 : 0) : 0,
    classes: b.prefs?.classes?.length ?? 0,
    look: new Set([...Object.keys(b.prefs?.look?.c ?? {}), ...Object.keys(b.prefs?.look?.n ?? {})]).size,
    groups: b.groups?.list.length ?? 0,
    nostr: !!b.groups?.nostrSk,
    keys: Object.keys(b.keys ?? {}).filter((k) => KEY_NAMES.test(k)).map((k) => (k === "turn" ? "TURN" : k.slice(4))),
  };
}

/** Applies everything except the Moodle accounts (those go through connectAccount). Vault must be unlocked. */
export async function applyExtras(b: PairExtras) {
  const { db } = await import("../db/db");
  const { vault } = await import("../crypto/vault");
  if (b.prefs) {
    for (const k of PREF_KEYS) if (k in b.prefs.kv && !(k === CAL_KEY && (await getKV(k, "")))) await setKV(k, b.prefs.kv[k]); // a calendar this device already fills stays its own
    if (b.prefs.lang === "he" || b.prefs.lang === "en") localStorage.setItem("havruta.lang", b.prefs.lang);
    type Slot = { id: string; updatedAt: number };
    const rows = (b.prefs.classes ?? []).filter((c): c is Slot => !!c && typeof (c as Slot).id === "string" && typeof (c as Slot).updatedAt === "number");
    for (const c of rows) {
      const mine = await db.classes.get(c.id);
      if (!mine || mine.updatedAt < c.updatedAt) await db.classes.put(c as never);
    }
    // Degree tracks. The courses themselves arrive with the first Moodle sync, which reads this map.
    const deg = b.prefs.degrees;
    if (deg && Array.isArray(deg.list) && deg.of && typeof deg.of === "object") {
      for (const d of deg.list as Slot[]) if (d && typeof d.id === "string" && typeof d.updatedAt === "number") { const mine = await db.degrees.get(d.id); if (!mine || mine.updatedAt < d.updatedAt) await db.degrees.put(d as never); }
      await setKV("degrees.map", Object.fromEntries(Object.entries(deg.of).filter(([, v]) => typeof v === "string")));
    }
  }
  if (b.groups) {
    const { mergeGroup } = await import("../social/groups");
    type G = { id: string; name: string; courseHash: string; key: string; createdAt: number };
    for (const g of b.groups.list as G[]) if (g && typeof g.id === "string" && typeof g.key === "string") await db.groups.put(mergeGroup(await db.groups.get(g.id), g));
    if (typeof b.groups.nostrSk === "string" && /^[0-9a-f]{64}$/i.test(b.groups.nostrSk)) await vault.set("nostr:sk", b.groups.nostrSk);
  }
  for (const [k, v] of Object.entries(b.keys ?? {})) if (KEY_NAMES.test(k) && typeof v === "string" && v.length < 4000) await vault.set(k, v);
}
