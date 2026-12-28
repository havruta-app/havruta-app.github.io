/**
 * Hybrid logical clock: the order of changes between devices whose clocks disagree. A stamp is
 * `<ms, 13 digits>-<counter, 4 hex>-<device>`, so comparing two as text is comparing them in time. A change made after
 * seeing another always gets a later stamp, also on a computer that is ten minutes behind. Pure.
 */
export interface Hlc { ts: number; n: number; dev: string }
const MAX_N = 0xffff, MAX_TS = 9_999_999_999_999;

export const packHlc = (h: Hlc) => `${String(Math.min(MAX_TS, Math.max(0, Math.floor(h.ts)))).padStart(13, "0")}-${h.n.toString(16).padStart(4, "0")}-${h.dev}`;
export function unpackHlc(s: string): Hlc {
  const m = /^(\d{13})-([0-9a-f]{4})-(.+)$/.exec(s);
  if (!m) throw new Error("BAD_HLC");
  return { ts: Number(m[1]), n: parseInt(m[2], 16), dev: m[3] };
}
export const isHlc = (s: unknown): s is string => typeof s === "string" && /^\d{13}-[0-9a-f]{4}-.+$/.test(s);
/** Below zero: a is earlier. Two devices at the same moment are told apart by their names, the same way everywhere. */
export const compareHlc = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);
export const laterHlc = (a: string, b: string) => (compareHlc(a, b) >= 0 ? a : b);

const step = (ts: number, n: number, dev: string) => packHlc(n > MAX_N ? { ts: ts + 1, n: 0, dev } : { ts, n, dev });
/** The stamp of a change made here, after `last` (the latest stamp known for it). */
export function tickHlc(last: string | null | undefined, now: number, dev: string): string {
  if (!last) return step(now, 0, dev);
  const l = unpackHlc(last);
  return now > l.ts ? step(now, 0, dev) : step(l.ts, l.n + 1, dev);
}
/** This device's clock after hearing from another one: later than both. */
export function receiveHlc(last: string | null | undefined, theirs: string, now: number, dev: string): string {
  return tickHlc(last ? laterHlc(last, theirs) : theirs, now, dev);
}
