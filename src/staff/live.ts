/**
 * Live sessions without a server: the office-hours queue and the end-of-class pulse.
 * The teacher's tab holds the session and answers over Nostr relays with ephemeral events (relays pass them on
 * and don't keep them). The teacher's messages are encrypted with a key that exists only in the link, and checked
 * against the public key in the link, so a student can't pretend to be the teacher. A student's messages are
 * also encrypted to the teacher's own key (NIP-44), so others who hold the link can't read names or questions.
 * In demo mode the same messages go through a BroadcastChannel between tabs of this browser, never to a relay.
 */
import { finalizeEvent, generateSecretKey, getPublicKey, nip44, SimplePool, verifyEvent, type Event } from "nostr-tools";
import { b64url, linkBase } from "../share/codec";
import { decryptForGroup, encryptForGroup } from "../social/nostr";

export const LIVE_KIND = 21_077;
export type LiveType = "queue" | "pulse";
export interface LiveRef { type: LiveType; id: string; key: string; host: string; demo: boolean }

const hexToB64 = (h: string) => b64url.encode(Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16))));
const b64ToHex = (s: string) => [...b64url.decode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const liveUrl = (r: LiveRef, base = linkBase()) => `${base}#/s/${r.type === "queue" ? "q" : "p"}/${r.demo ? "d" : "n"}${r.id}~${r.key}~${hexToB64(r.host)}`;
export function parseLiveRef(kind: string, raw: string): LiveRef | null {
  const m = /^([dn])([A-Za-z0-9_-]{12,24})~([A-Za-z0-9_-]{43})~([A-Za-z0-9_-]{43})$/.exec(raw);
  if (!m || (kind !== "q" && kind !== "p")) return null;
  try { const host = b64ToHex(m[4]); return host.length === 64 ? { type: kind === "q" ? "queue" : "pulse", id: m[2], key: m[3], host, demo: m[1] === "d" } : null; } catch { return null; }
}
export interface LiveSecret extends LiveRef { sk: string }
export function newSession(type: LiveType, demo: boolean): LiveSecret {
  const sk = generateSecretKey(), rnd = (n: number) => b64url.encode(crypto.getRandomValues(new Uint8Array(n)));
  return { type, id: rnd(12), key: rnd(32), host: getPublicKey(sk), demo, sk: b64url.encode(sk) };
}

/** The link carries URL-safe base64; the group cipher reads the standard alphabet. */
const stdKey = (k: string) => btoa(String.fromCharCode(...b64url.decode(k)));
export const seal = (ref: Pick<LiveRef, "key">, m: unknown) => encryptForGroup(stdKey(ref.key), JSON.stringify(m));
export const unseal = async (ref: Pick<LiveRef, "key">, content: string): Promise<unknown> => JSON.parse(await decryptForGroup(stdKey(ref.key), content));

/** Student to teacher: only the teacher's private key opens it, and only someone with the link could have made it. */
const talk = (sk: Uint8Array, pk: string) => nip44.v2.utils.getConversationKey(sk, pk);
export const sealToHost = async (ref: Pick<LiveRef, "key" | "host">, sk: Uint8Array, m: unknown) => nip44.v2.encrypt(await seal(ref, m), talk(sk, ref.host));
export const openFromGuest = async (ref: Pick<LiveRef, "key">, sk: Uint8Array, from: string, content: string) => unseal(ref, nip44.v2.decrypt(content, talk(sk, from)));

export interface Channel { me: string; send(m: unknown): Promise<boolean>; close(): void }
/** Joins a session's channel. `onMsg` gets decrypted messages from others with the sender's verified public key. */
export async function openChannel(ref: LiveRef, skB64: string, onMsg: (m: Record<string, unknown>, from: string) => void): Promise<Channel> {
  const sk = b64url.decode(skB64), me = getPublicKey(sk), isHost = me === ref.host;
  const make = async (m: unknown) => finalizeEvent({ kind: LIVE_KIND, created_at: Math.floor(Date.now() / 1000), tags: [["d", ref.id]], content: isHost ? await seal(ref, m) : await sealToHost(ref, sk, m) }, sk);
  const seen = new Set<string>();
  const take = async (ev: Event) => {
    if (seen.has(ev.id) || ev.pubkey === me || ev.kind !== LIVE_KIND || ev.content.length > 60_000 || (!isHost && ev.pubkey !== ref.host) || !verifyEvent(ev)) return;
    // Old messages replayed by someone else are ignored. Loose, because clocks of phones and laptops differ.
    if (Math.abs(ev.created_at - Date.now() / 1000) > 7200) return;
    seen.add(ev.id);
    try { const m = isHost ? await openFromGuest(ref, sk, ev.pubkey, ev.content) : await unseal(ref, ev.content); if (m && typeof m === "object" && !Array.isArray(m)) onMsg(m as Record<string, unknown>, ev.pubkey); } catch { /* not for this session */ }
  };
  if (ref.demo) {
    const bc = new BroadcastChannel(`havruta-live-${ref.id}`);
    bc.onmessage = (e) => void take(e.data as Event);
    return { me, send: async (m) => { bc.postMessage(await make(m)); return true; }, close: () => bc.close() };
  }
  const { DEFAULT_RELAYS, relays } = await import("../social/nostr");
  // A guest has the default relays; a teacher with their own list uses both, so the two sides meet.
  const urls = [...new Set([...(await relays().catch(() => [])), ...DEFAULT_RELAYS])];
  // Its own connections, which come back and listen again after a phone was locked or the network dropped.
  const pool = new SimplePool({ enableReconnect: true, enablePing: true });
  const sub = pool.subscribeMany(urls, { kinds: [LIVE_KIND], "#d": [ref.id] }, { onevent: (ev) => void take(ev) });
  return {
    me,
    send: async (m) => {
      const wait = <T,>(p: Promise<T>) => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error("timeout")), 6000))]);
      return (await Promise.allSettled(pool.publish(urls, await make(m)).map(wait))).some((r) => r.status === "fulfilled");
    },
    close: () => { sub.close(); pool.destroy(); },
  };
}

/* ---------- queue ---------- */
/** `tok` names one request to join: the start of the student's key and a random part made at each "Join". */
export interface Waiting { tok: string; name: string; q: string; at: number }
export interface QueueState { title: string; room: string; max: number; paused: boolean; ended: boolean; list: Waiting[]; now: (Waiting & { calledAt: number }) | null; took: number[]; served: number; full: string[]; /** Requests that are over (left, removed, served): a late repeat doesn't bring them back. */ over: string[] }
export const newQueue = (title: string, room: string, max: number): QueueState => ({ title, room, max, paused: false, ended: false, list: [], now: null, took: [], served: 0, full: [], over: [] });
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
export const HARD_MAX = 200;
const TOK = /^[0-9a-f]{16}\.[a-z0-9]{6}$/;
export const newNonce = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => (b % 36).toString(36)).join("");
export const tokenOf = (pk: string, j: unknown) => `${pk.slice(0, 16)}.${String(j)}`;
const close = (s: QueueState, tok: string) => (s.over.includes(tok) ? s.over : [...s.over, tok].slice(-1000));
export const removeFrom = (s: QueueState, tok: string): QueueState => ({ ...s, list: s.list.filter((w) => w.tok !== tok), over: close(s, tok) });

/** A message from a student. Returns the same object when nothing changed. */
export function queueMsg(s: QueueState, m: Record<string, unknown>, pk: string, now: number): QueueState {
  const tok = tokenOf(pk, m.j);
  if (s.ended || !TOK.test(tok) || s.over.includes(tok)) return s;
  if (m.t === "leave") return removeFrom(s, tok); // also when it arrives before the join it cancels
  if (m.t !== "join") return s;
  const name = clip(m.name, 40), q = clip(m.q, 200), own = tok.slice(0, 17);
  if (!name || s.now?.tok === tok || s.list.some((w) => w.tok === tok)) return s;
  // The same phone asked again (a lost "leave"): one place per student.
  if (s.list.some((w) => w.tok.startsWith(own))) return { ...s, list: s.list.map((w) => (w.tok.startsWith(own) ? { ...w, tok, name, q } : w)) };
  if (s.paused) return s;
  if (s.list.length >= Math.min(s.max || HARD_MAX, HARD_MAX)) return s.full.includes(tok) ? s : { ...s, full: [...s.full, tok].slice(-100) };
  return { ...s, list: [...s.list, { tok, name, q, at: now }], full: s.full.filter((x) => x !== tok) };
}
export function finishNow(s: QueueState, now: number): QueueState {
  return s.now ? { ...s, now: null, over: close(s, s.now.tok), served: s.served + 1, took: [...s.took, Math.max(30, Math.round((now - s.now.calledAt) / 1000))].slice(-8) } : s;
}
export function callNext(s: QueueState, now: number): QueueState {
  const d = finishNow(s, now), [first, ...rest] = d.list;
  return first ? { ...d, list: rest, now: { ...first, calledAt: now } } : d;
}
/** Nothing about students is kept once the session is over. */
export const endQueue = (s: QueueState): QueueState => ({ ...s, ended: true, list: [], now: null, full: [], over: [] });
/** Minutes per student: the recent average, 6 until there is one. */
export const avgMinutes = (s: Pick<QueueState, "took">) => (s.took.length ? Math.max(1, Math.round(s.took.reduce((a, b) => a + b, 0) / s.took.length / 60)) : 6);
/** What students receive: places only. Names and questions of others stay with the teacher. */
export interface QueueView { t: "queue"; title: string; paused: boolean; ended: boolean; order: string[]; now: string | null; room: string; avg: number; full: string[] }
export const queueView = (s: QueueState): QueueView => ({ t: "queue", title: s.title, paused: s.paused, ended: s.ended, order: s.list.map((w) => w.tok), now: s.now?.tok ?? null, room: s.room, avg: avgMinutes(s), full: s.full });
export function cleanQueueView(m: Record<string, unknown>): QueueView | null {
  if (m.t !== "queue") return null;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && TOK.test(x)).slice(0, HARD_MAX) : []);
  return { t: "queue", title: clip(m.title, 100), paused: m.paused === true, ended: m.ended === true, order: ids(m.order), now: ids([m.now])[0] ?? null, room: clip(m.room, 500), avg: Math.min(120, Math.max(1, Number(m.avg) || 6)), full: ids(m.full) };
}

/* ---------- pulse ---------- */
export type Pace = "fast" | "ok" | "slow";
export const PACES: Pace[] = ["fast", "ok", "slow"];
export interface PulseState { title: string; ended: boolean; votes: Record<string, { pace: Pace; topic: string; at: number }> }
export const newPulse = (title: string): PulseState => ({ title, ended: false, votes: {} });
/** One vote per device key; the first one counts. */
export function pulseMsg(s: PulseState, m: Record<string, unknown>, pk: string, now: number): PulseState {
  if (s.ended || m.t !== "vote" || !PACES.includes(m.pace as Pace) || Object.hasOwn(s.votes, pk) || Object.keys(s.votes).length >= 1000) return s;
  return { ...s, votes: { ...s.votes, [pk]: { pace: m.pace as Pace, topic: clip(m.topic, 120), at: now } } };
}
export const paceCounts = (s: PulseState) => { const c: Record<Pace, number> = { fast: 0, ok: 0, slow: 0 }; for (const v of Object.values(s.votes)) c[v.pace]++; return c; };
export interface PulseView { t: "pulse"; title: string; ended: boolean; got: string[] }
export const pulseView = (s: PulseState): PulseView => ({ t: "pulse", title: s.title, ended: s.ended, got: Object.keys(s.votes).map((x) => x.slice(0, 10)) });
export function cleanPulseView(m: Record<string, unknown>): PulseView | null {
  return m.t === "pulse" ? { t: "pulse", title: clip(m.title, 100), ended: m.ended === true, got: Array.isArray(m.got) ? m.got.filter((x): x is string => typeof x === "string").slice(0, 1000) : [] } : null;
}
