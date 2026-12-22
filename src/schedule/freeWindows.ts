/**
 * Free time shared between friends, with no server: each person's week is a busy/free bitmask of
 * half-hour slots, Sunday to Friday, 08:00–22:00 (6 × 28 = 168 bits = 21 bytes). By default only the
 * mask and a display name go into the link: no course names, rooms or grades.
 */
export const SLOT = 30, DAY_START = 8 * 60, DAY_END = 22 * 60;
export const SLOTS_PER_DAY = (DAY_END - DAY_START) / SLOT; // 28
export const DAYS = 6; // Sunday … Friday
export const MASK_BYTES = (SLOTS_PER_DAY * DAYS) / 8; // 21

export interface Busy { day: number; start: number; end: number; label?: string }

const bit = (day: number, slot: number) => day * SLOTS_PER_DAY + slot;
export const isBusy = (mask: Uint8Array, day: number, slot: number) => {
  const b = bit(day, slot); return (mask[b >> 3] >> (b & 7)) & 1;
};
export function setBusy(mask: Uint8Array, day: number, slot: number, on: boolean) {
  const b = bit(day, slot);
  if (on) mask[b >> 3] |= 1 << (b & 7); else mask[b >> 3] &= ~(1 << (b & 7));
}

/** Busy intervals (minutes from midnight) → mask. A slot is busy if anything touches it. */
export function maskFromBusy(items: Busy[]): Uint8Array {
  const m = new Uint8Array(MASK_BYTES);
  for (const it of items) {
    if (it.day < 0 || it.day >= DAYS || !(it.end > it.start)) continue;
    const a = Math.max(0, Math.floor((it.start - DAY_START) / SLOT));
    const z = Math.min(SLOTS_PER_DAY, Math.ceil((it.end - DAY_START) / SLOT));
    for (let s = a; s < z; s++) setBusy(m, it.day, s, true);
  }
  return m;
}

export const maskToB64 = (m: Uint8Array) => btoa(String.fromCharCode(...m)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function maskFromB64(s: string): Uint8Array | null {
  if (typeof s !== "string" || !/^[\w-]{20,40}$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    if (bin.length !== MASK_BYTES) return null;
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch { return null; }
}

export interface Window { day: number; start: number; end: number; free: number; total: number; /** For "almost": index of the one person who is busy. */ who?: number }

/** Runs of slots where everyone (or everyone but one, `almost`) is free, at least `minSlots` long. */
export function commonWindows(masks: Uint8Array[], opts: { almost?: boolean; minSlots?: number } = {}): Window[] {
  const total = masks.length, min = opts.minSlots ?? 2;
  const out: Window[] = [];
  if (!total) return out;
  for (let d = 0; d < DAYS; d++) {
    // Per slot: -1 = everyone is free, 0… = the only busy person, -2 = not usable. A window keeps one value,
    // so "all but one" always means the same one person missing.
    let run = 0, cur = -2;
    for (let s = 0; s <= SLOTS_PER_DAY; s++) {
      const busy = s < SLOTS_PER_DAY ? masks.flatMap((m, i) => (isBusy(m, d, s) ? [i] : [])) : [];
      const v = s === SLOTS_PER_DAY ? -2 : opts.almost ? (busy.length === 1 && total > 1 ? busy[0] : -2) : busy.length ? -2 : -1;
      if (v === cur) continue;
      if (cur !== -2 && s - run >= min) out.push({ day: d, start: DAY_START + run * SLOT, end: DAY_START + s * SLOT, free: cur >= 0 ? total - 1 : total, total, ...(cur >= 0 ? { who: cur } : {}) });
      run = s; cur = v;
    }
  }
  return out.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.day - b.day || a.start - b.start);
}

/** How many people are free in each slot (for colouring the overlay grid). */
export function freeCounts(masks: Uint8Array[]): number[][] {
  return Array.from({ length: DAYS }, (_, d) => Array.from({ length: SLOTS_PER_DAY }, (_, s) => masks.filter((m) => !isBusy(m, d, s)).length));
}

export const toMin = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + (m || 0); };
