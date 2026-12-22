/**
 * Course reviews shared by every semester of a course (its courseKey), on public Nostr relays.
 * Each review is signed with a key made only for that course from the student's own key: one review per student
 * per course, and nothing in it connects to their name, their feed posts or their other reviews.
 */
import { finalizeEvent, getPublicKey, verifyEvent, type Event } from "nostr-tools";
import { db, getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";

export const REVIEW_KIND = 30078; // addressable: a new one replaces the old one of the same key
const TAG = "havruta-review", MAX = 500;
export const reviewsKey = (courseKey: string) => `reviews.${courseKey}`;

export interface ReviewBody { hours: number; fair: number; material: number; rec: boolean; tip?: string; sem?: string }
export interface Review extends ReviewBody { id: string; author: string; at: number }
type Store = Record<string, Review | { at: number; gone: true }>;

const line = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
/** null unless every number is there and in range. */
export function cleanReview(raw: unknown): ReviewBody | null {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, a: number, b: number) => typeof v === "number" && Number.isInteger(v) && v >= a && v <= b;
  if (!num(o.hours, 0, 40) || !num(o.fair, 1, 5) || !num(o.material, 1, 5) || typeof o.rec !== "boolean") return null;
  const tip = line(o.tip, 280), sem = line(o.sem, 12);
  return { hours: o.hours as number, fair: o.fair as number, material: o.material as number, rec: o.rec, ...(tip ? { tip } : {}), ...(/^\d{4}-?[ABS]$/i.test(sem) ? { sem: sem.replace("-", "").toUpperCase() } : {}) };
}

export async function reviewKey(sk: Uint8Array, courseKey: string): Promise<Uint8Array> {
  const mac = await crypto.subtle.importKey("raw", sk.slice(), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", mac, new TextEncoder().encode(`havruta:review-key|${courseKey}`)));
}
const dTag = (courseKey: string) => `${TAG}:${courseKey.slice(0, 32)}`;
export function reviewEvent(sk: Uint8Array, courseKey: string, body: ReviewBody | null, at = Math.floor(Date.now() / 1000)): Event {
  return finalizeEvent({ kind: REVIEW_KIND, created_at: at, tags: [["d", dTag(courseKey)], ["t", TAG], ["r", courseKey]], content: JSON.stringify(body ?? { gone: true }) }, sk);
}
/** Signature, course and content checked; null for anything else. */
export function readReview(ev: Event, courseKey: string, now = Date.now()): { author: string; value: Store[string] } | null {
  const tag = (k: string) => ev.tags.find((t) => t[0] === k)?.[1];
  if (ev.kind !== REVIEW_KIND || tag("d") !== dTag(courseKey) || tag("r") !== courseKey || ev.content.length > 4000 || ev.created_at > now / 1000 + 3600 || !verifyEvent(ev)) return null;
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(ev.content); } catch { return null; }
  if (raw?.gone === true) return { author: ev.pubkey, value: { at: ev.created_at, gone: true } };
  const body = cleanReview(raw);
  return body && { author: ev.pubkey, value: { ...body, id: ev.id, author: ev.pubkey, at: ev.created_at } };
}
export function mergeReviews(cur: Store, add: { author: string; value: Store[string] }[]): Store {
  const next = { ...cur };
  for (const { author, value } of add) if (!next[author] || next[author].at < value.at) next[author] = value;
  const all = Object.entries(next);
  return all.length > MAX ? Object.fromEntries(all.sort((a, b) => b[1].at - a[1].at).slice(0, MAX)) : next;
}
const put = (courseKey: string, add: Parameters<typeof mergeReviews>[1]) => db.transaction("rw", db.kv, async () => {
  await setKV(reviewsKey(courseKey), mergeReviews(await getKV<Store>(reviewsKey(courseKey), {}), add));
});
export const listReviews = async (courseKey: string): Promise<Review[]> =>
  Object.values(await getKV<Store>(reviewsKey(courseKey), {})).filter((r): r is Review => !("gone" in r)).sort((a, b) => b.at - a.at);

/** This device's identity for one course. */
export async function myReviewKey(courseKey: string) {
  const { identity } = await import("./nostr");
  const sk = await reviewKey((await identity()).sk, courseKey);
  return { sk, pk: getPublicKey(sk) };
}
const RATE = "reviews.sent", DAY = 86400_000;
/** Publishes (or, with null, withdraws) my review. At most one a minute and ten a day. */
export async function sendReview(courseKey: string, body: ReviewBody | null, now = Date.now()) {
  const sent = (await getKV<number[]>(RATE, [])).filter((x) => now - x < DAY);
  if (body && (sent.length >= 10 || sent.some((x) => now - x < 60_000))) throw new Error("RATE");
  const { sk, pk } = await myReviewKey(courseKey);
  const prev = (await getKV<Store>(reviewsKey(courseKey), {}))[pk]?.at ?? 0;
  const ev = reviewEvent(sk, courseKey, body && cleanReview(body), Math.max(Math.floor(now / 1000), prev + 1));
  const r = readReview(ev, courseKey, now);
  if (!r) throw new Error("BAD");
  await put(courseKey, [r]);
  await setKV(RATE, [...sent, now]);
  if (!isDemo()) { const { enqueue } = await import("../sync/outbox"); await enqueue("nostr-publish", ev); }
}
export async function subscribeReviews(courseKey: string): Promise<() => void> {
  if (isDemo()) return () => {};
  const { getReviewPool, relays } = await import("./nostr");
  let wait: Parameters<typeof mergeReviews>[1] = [], timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => { timer = undefined; const batch = wait; wait = []; void put(courseKey, batch).catch(() => {}); };
  const sub = getReviewPool().subscribeMany(await relays(), { kinds: [REVIEW_KIND], "#r": [courseKey], "#t": [TAG], limit: MAX }, {
    onevent: (ev) => { const r = readReview(ev, courseKey); if (r && wait.length < MAX) { wait.push(r); timer ??= setTimeout(flush, 300); } },
  });
  return () => { sub.close(); if (timer) { clearTimeout(timer); flush(); } };
}

export function summary(list: Review[]) {
  const n = list.length, avg = (f: (r: Review) => number) => (n ? list.reduce((s, r) => s + f(r), 0) / n : 0);
  return { n, hours: avg((r) => r.hours), fair: avg((r) => r.fair), material: avg((r) => r.material), rec: Math.round(avg((r) => (r.rec ? 100 : 0))) };
}
