/**
 * Global moderation list signed by the project owner (ADMIN_PUBKEY). No server: the list is a
 * Nostr replaceable event (kind 30078, d = havruta-global-moderation) and the same signed event
 * can also be published as /moderation.json on GitHub Pages. The client keeps the valid copy with the
 * highest seq (anti-rollback) and caches it in IndexedDB for offline use.
 *
 * This is soft control: it governs what the official client shows and allows. Public relays stay
 * open, and anyone can run a modified copy. Personal data is never locked: under app_lock the user can
 * still export grades, drafts and backups.
 */
import { finalizeEvent, verifyEvent, type Event } from "nostr-tools";
import { getKV, setKV } from "../db/db";
import { ADMIN_PUBKEY } from "../config/owner";

import { MOD_D, MOD_KIND, REASON_CODES, moderationList, setModerationList, type GlobalModerationListV1, type ReasonCode } from "./moderationStore";
export * from "./moderationStore";

const HEX64 = /^[0-9a-f]{64}$/;

/** Shape check of the content; anything unexpected rejects the whole list. */
export function parseList(content: string): GlobalModerationListV1 | null {
  let v: any;
  try { v = JSON.parse(content); } catch { return null; }
  if (!v || v.schemaVersion !== 1 || !Number.isInteger(v.seq) || v.seq < 0) return null;
  if (!Array.isArray(v.blockedPubkeys) || !Array.isArray(v.blockedEventIds)) return null;
  const okReason = (r: unknown) => REASON_CODES.includes(r as ReasonCode);
  const pubs = v.blockedPubkeys.filter((b: any) => b && HEX64.test(b.pubkey) && (b.action === "hide_posts" || b.action === "app_lock") && okReason(b.reasonCode)
    && (b.expiresAt === null || typeof b.expiresAt === "number"));
  const evs = v.blockedEventIds.filter((b: any) => b && HEX64.test(b.eventId) && okReason(b.reasonCode));
  const a = v.announcement;
  const ann = a && typeof a.id === "string" && (a.level === "info" || a.level === "warning") && ["titleHe", "titleEn", "bodyHe", "bodyEn"].every((k) => typeof a[k] === "string") ? a : null;
  return {
    schemaVersion: 1, seq: v.seq, updatedAt: Number(v.updatedAt) || 0,
    blockedPubkeys: pubs.map((b: any) => ({ pubkey: b.pubkey, action: b.action, reasonCode: b.reasonCode, publicNote: typeof b.publicNote === "string" ? b.publicNote.slice(0, 160) : undefined, expiresAt: b.expiresAt, addedAt: Number(b.addedAt) || 0 })),
    blockedEventIds: evs.map((b: any) => ({ eventId: b.eventId, reasonCode: b.reasonCode, addedAt: Number(b.addedAt) || 0 })),
    announcement: ann,
  };
}

/** A list counts only if the owner's key signed it, with the right kind and d tag. */
export function verifyModerationEvent(ev: unknown, adminPk: string | null = ADMIN_PUBKEY): GlobalModerationListV1 | null {
  if (!adminPk || !ev || typeof ev !== "object") return null;
  const e = ev as Event;
  try {
    if (e.pubkey !== adminPk || e.kind !== MOD_KIND) return null;
    if (!e.tags?.some((t) => t[0] === "d" && t[1] === MOD_D)) return null;
    // Verify a clean copy: nostr-tools caches a "verified" mark on the object, which a copied-and-edited
    // object would carry along.
    const fresh = { id: e.id, pubkey: e.pubkey, created_at: e.created_at, kind: e.kind, tags: e.tags, content: e.content, sig: e.sig };
    if (!verifyEvent(fresh)) return null;
  } catch { return null; }
  return parseList(e.content);
}

/** Anti-rollback: the verified list with the highest seq wins; on a tie, the newest event. */
export function pickNewest(candidates: unknown[], adminPk: string | null = ADMIN_PUBKEY): { ev: Event; list: GlobalModerationListV1 } | null {
  let best: { ev: Event; list: GlobalModerationListV1 } | null = null;
  for (const c of candidates) {
    const list = verifyModerationEvent(c, adminPk);
    if (!list) continue;
    const ev = c as Event;
    if (!best || list.seq > best.list.seq || (list.seq === best.list.seq && ev.created_at > best.ev.created_at)) best = { ev, list };
  }
  return best;
}

/** The list is public: warn before signing a note that looks like an email or a phone number. */
export function privacyLint(text = ""): ("email" | "phone")[] {
  const out: ("email" | "phone")[] = [];
  if (/[^\s@]+@[^\s@]+\.[^\s@]{2,}/.test(text)) out.push("email");
  if (/(\+?\d[\d\s-]{7,}\d)/.test(text)) out.push("phone");
  return out;
}

export function buildModerationEvent(list: GlobalModerationListV1, sk: Uint8Array, nowSec = Math.floor(Date.now() / 1000)): Event {
  return finalizeEvent({ kind: MOD_KIND, created_at: nowSec, tags: [["d", MOD_D], ["t", "havruta-v1"]], content: JSON.stringify(list) }, sk);
}

/* ---------- loading (non-blocking, cached) ---------- */

const CACHE_KEY = "moderation.event";

function adopt(found: { ev: Event; list: GlobalModerationListV1 } | null) {
  const current = moderationList();
  if (!found || (found.list.seq < current.seq)) return;
  if (found.list.seq === current.seq && current.seq !== 0) return;
  void setKV(CACHE_KEY, found.ev);
  setModerationList(found.list);
}

/** Load cache, then /moderation.json and the relays, keeping the highest valid seq. Never throws. */
export async function loadModeration(opts: { relays?: string[]; fetchImpl?: typeof fetch; query?: (relays: string[]) => Promise<Event[]> } = {}) {
  if (!ADMIN_PUBKEY) return;
  const cached = await getKV<Event | null>(CACHE_KEY, null).catch(() => null);
  const candidates: unknown[] = cached ? [cached] : [];
  adopt(pickNewest(candidates));
  const f = opts.fetchImpl ?? fetch;
  try {
    const r = await f(`${import.meta.env.BASE_URL}moderation.json`, { cache: "no-cache" });
    if (r.ok) candidates.push(await r.json());
  } catch { /* optional file */ }
  try {
    if (opts.query && opts.relays?.length) candidates.push(...(await opts.query(opts.relays)));
  } catch { /* offline */ }
  adopt(pickNewest(candidates));
}

