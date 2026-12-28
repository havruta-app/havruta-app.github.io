/** The ruler on the screen, and levelling handwriting that climbs. Pure; tests/samsungStudio.test.ts. */
import { boxOf, round, transform, unionBox, type Ink, type Obj } from "./model";

/** The middle of the ruler, its angle in degrees (clockwise) and half its width, all in one unit. */
export interface Rule { x: number; y: number; deg: number; half: number }
export const STOPS = [0, 30, 45, 60, 90, 120, 135, 150];
/** Pulled to the common angles when it is close to one. Always 0–180: a ruler looks the same upside down. */
export function snapDeg(deg: number, near = 3): number {
  const d = ((deg % 180) + 180) % 180, hit = [...STOPS, 180].find((s) => Math.abs(d - s) <= near);
  return hit === undefined ? Math.round(d * 10) / 10 : hit % 180;
}
/** The edge a pen that comes down here follows: a point on it and its direction. null: too far, or on the middle of the ruler. */
export function edgeAt(r: Rule, x: number, y: number, tol: number): { x: number; y: number; ux: number; uy: number } | null {
  const a = (r.deg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), off = -(x - r.x) * uy + (y - r.y) * ux, side = off < 0 ? -1 : 1;
  if (Math.abs(Math.abs(off) - r.half) > tol) return null;
  return { x: r.x - uy * r.half * side, y: r.y + ux * r.half * side, ux, uy };
}
export const along = (e: { x: number; y: number; ux: number; uy: number }, x: number, y: number): [number, number] => { const k = (x - e.x) * e.ux + (y - e.y) * e.uy; return [e.x + e.ux * k, e.y + e.uy * k]; };

/**
 * How much a piece of handwriting climbs, in degrees. The angle at which the writing gathers into the clearest rows wins,
 * so it also works for several lines that climb together.
 */
export function slant(list: Obj[]): number {
  const ink = list.filter((o): o is Ink => o.k === "ink" && o.pen !== "hl" && o.pen !== "white"), p: [number, number][] = [];
  for (const o of ink) for (let i = 3; i < o.pts.length; i += 3) { const n = Math.min(12, Math.max(1, Math.ceil(Math.hypot(o.pts[i] - o.pts[i - 3], o.pts[i + 1] - o.pts[i - 2]) / 2))); for (let k = 0; k < n; k++) p.push([o.pts[i - 3] + ((o.pts[i] - o.pts[i - 3]) * k) / n, o.pts[i - 2] + ((o.pts[i + 1] - o.pts[i - 2]) * k) / n]); }
  if (p.length < 8) return 0;
  const u = unionBox(ink)!, hs = ink.map((o) => { const b = boxOf(o); return b[3] - b[1]; }).sort((a, b) => a - b), bin = Math.max(1, hs[hs.length >> 1] / 5), cx = (u[0] + u[2]) / 2, cy = (u[1] + u[3]) / 2;
  if (u[2] - u[0] < (u[3] - u[1]) * 0.6 && ink.length < 6) return 0; // one tall letter has no line to level
  const score = (deg: number) => { const m = new Map<number, number>(), a = (-deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a); for (const [x, y] of p) { const v = ((x - cx) * s + (y - cy) * c) / bin, i = Math.floor(v), f = v - i; m.set(i, (m.get(i) ?? 0) + 1 - f); m.set(i + 1, (m.get(i + 1) ?? 0) + f); } let q = 0; for (const n of m.values()) q += n * n; return q * (1 - Math.abs(deg) * 0.0015); };
  let best = 0, top = score(0) * 1.02; // level writing stays as it is
  for (const [from, to, step] of [[-40, 40, 1], [-1, 1, 0.25]] as const) { const mid = step < 1 ? best : 0; for (let d = from; d <= to; d += step) { const v = score(mid + d); if (v > top) { top = v; best = mid + d; } } }
  return best;
}
/** The same marks, turned around their middle so the writing is level. */
export function level(list: Obj[]): Obj[] {
  const deg = slant(list), u = unionBox(list); if (!u || Math.abs(deg) < 0.25) return list;
  return list.map((o) => transform(o, { deg: -deg, cx: (u[0] + u[2]) / 2, cy: (u[1] + u[3]) / 2 }));
}

/** The part of a page that the enlarged writing area shows, in points. */
export interface Region { x: number; y: number; w: number; h: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(Math.max(a, b), v));
/** The next stretch of the line: to the left when writing Hebrew. At the end of the line, the start of the next one. */
export function advance(r: Region, pw: number, ph: number, rtl: boolean, row = r.h * 0.8): Region {
  const end = rtl ? r.x <= 0.5 : r.x + r.w >= pw - 0.5; if (end) return nextLine(r, pw, ph, rtl, row);
  return { ...r, x: round(clamp(r.x + (rtl ? -1 : 1) * r.w * 0.7, 0, pw - r.w)) };
}
export const nextLine = (r: Region, pw: number, ph: number, rtl: boolean, row = r.h * 0.8): Region => ({ ...r, x: round(rtl ? Math.max(0, pw - r.w) : 0), y: round(clamp(r.y + row, 0, ph - r.h)) });
/** Did the writing get to where the frame should move on? */
export const nearEnd = (r: Region, x: number, rtl: boolean) => (rtl ? x < r.x + r.w * 0.2 : x > r.x + r.w * 0.8);
