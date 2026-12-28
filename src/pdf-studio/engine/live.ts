/**
 * The line that is being written right now. It has to stay under the tip of a fast pen, so nothing is drawn twice:
 *
 * - `body` holds the settled part. Every new piece of the curve is added once and never cleared until the pen is lifted.
 * - `tip` holds the last piece, up to where the pen really is, and where the browser thinks it will be a moment later.
 *   Only the small rectangle it covered is cleared before the next one.
 *
 * Both are drawn solid; a marker or a pencil gets its softness from the element around the two canvases, so pieces that
 * lie on each other do not get darker. Knows nothing about the page or React; tests/samsungStudio.test.ts.
 */
import { piece, radius, stepsOf, type InkLook, type Nib, type Sample, type Stroke } from "./ink";

/** What is needed of a canvas. */
export type Pad = Pick<CanvasRenderingContext2D, "save" | "restore" | "setTransform" | "clearRect" | "beginPath" | "moveTo" | "lineTo" | "bezierCurveTo" | "stroke" | "fill" | "arc"> & { lineWidth: number; lineCap: CanvasLineCap; lineJoin: CanvasLineJoin; strokeStyle: unknown; fillStyle: unknown };
export type Rect = [number, number, number, number];

/** Where a page is on the screen, measured once when the pen comes down: measuring again for every point costs the whole frame. */
export interface Spot { left: number; top: number; k: number }
export const spotOf = (r: { left: number; top: number; width: number }, w: number): Spot => ({ left: r.left, top: r.top, k: r.width / w });
export const onSpot = (s: Spot, e: { clientX: number; clientY: number }): [number, number] => [(e.clientX - s.left) / s.k, (e.clientY - s.top) / s.k];

type Ev = { timeStamp: number; getCoalescedEvents?: () => Ev[]; getPredictedEvents?: () => Ev[] };
/** Every point the pen passed since the last event, also those the browser gathered into one. A point that was already read is left out. */
export function passed<E extends Ev>(e: E, since = -1): E[] { const l = (e.getCoalescedEvents?.() ?? []) as E[], all = l.length ? l : [e]; return since < 0 ? all : all.filter((q) => q.timeStamp > since); }
/** Where the browser expects the pen next. Only those that are still ahead. */
export const expected = <E extends Ev>(e: E): E[] => ((e.getPredictedEvents?.() ?? []) as E[]).filter((q) => q.timeStamp >= e.timeStamp).slice(0, 4);

export class LiveInk {
  /** How many pieces of the curve are settled. */ settled = 0;
  private way = 0; private dirty: Rect | null = null;
  constructor(private body: Pad, private tip: Pad, readonly stroke: Stroke, readonly look: InkLook) { for (const c of [body, tip]) { c.lineCap = "round"; c.lineJoin = "round"; c.strokeStyle = look.c; c.fillStyle = look.c; } }
  private get nib(): Nib { return this.look.calli ? "calli" : this.look.pen; }
  private get even() { return this.nib === "ball" || this.nib === "hl" || this.nib === "white"; }

  /** Adds what is new since the last call, and the tip up to `ahead`. */
  draw(ahead: Pick<Sample, "x" | "y">[] = []) {
    const { pts } = this.stroke, n = pts.length / 3;
    if (this.even && this.settled < n - 2) { // one path for all the new pieces
      const c = this.body; c.lineWidth = this.look.w; c.beginPath(); c.moveTo(pts[this.settled * 3], pts[this.settled * 3 + 1]);
      for (; this.settled < n - 2; this.settled++) { const s = piece(pts, this.settled); c.bezierCurveTo(s[1], s[2], s[3], s[4], s[5], s[6]); } c.stroke();
    } else for (; this.settled < n - 2; this.settled++) this.way = this.wide(this.body, pts, this.settled, this.way);
    const [tx, ty] = this.stroke.tip, from = Math.max(0, n - 2), p = pts[pts.length - 1], tail = pts.slice(Math.max(0, from - 1) * 3), first = from ? 1 : 0;
    for (const q of [{ x: tx, y: ty }, ...ahead]) if (Math.hypot(q.x - tail[tail.length - 3], q.y - tail[tail.length - 2]) > 0.05) tail.push(q.x, q.y, p);
    this.wipe(); const m = tail.length / 3, t = this.tip;
    if (m < 2) { t.beginPath(); t.arc(tail[0], tail[1], radius(this.nib, this.look.w, tail[2]), 0, 7); t.fill(); }
    else if (this.even) { t.lineWidth = this.look.w; t.beginPath(); t.moveTo(tail[first * 3], tail[first * 3 + 1]); for (let i = first; i < m - 1; i++) { const s = piece(tail, i); t.bezierCurveTo(s[1], s[2], s[3], s[4], s[5], s[6]); } t.stroke(); }
    else { let w = this.way; for (let i = first; i < m - 1; i++) w = this.wide(t, tail, i, w, i === m - 2); }
    this.mark(tail);
  }
  /** One piece of a line whose width changes: its two edges, and a round joint at every step (a little inside, so that the edges stay even). The same shape as outlineOf, in one path. */
  private wide(c: Pad, pts: number[], i: number, way: number, last = false): number {
    const s = piece(pts, i), x0 = pts[i * 3], y0 = pts[i * 3 + 1], p0 = pts[i * 3 + 2], p1 = pts[i * 3 + 5], { w } = this.look, steps = stepsOf(x0, y0, s, w);
    /** Across the way the line goes at `t`. */
    const across = (t: number): [number, number] => { const u = 1 - t, dx = u * u * (s[1] - x0) + 2 * u * t * (s[3] - s[1]) + t * t * (s[5] - s[3]), dy = u * u * (s[2] - y0) + 2 * u * t * (s[4] - s[2]) + t * t * (s[6] - s[4]), l = Math.hypot(dx, dy); return l > 1e-6 ? [-dy / l, dx / l] : [-(s[6] - y0) / (Math.hypot(s[5] - x0, s[6] - y0) || 1), (s[5] - x0) / (Math.hypot(s[5] - x0, s[6] - y0) || 1)]; };
    let x = x0, y = y0, r = radius(this.nib, w, p0, way), n = across(0); c.beginPath(); if (!way) { c.moveTo(x + r, y); c.arc(x, y, r, 0, 7); }
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, u = 1 - t, nx = u ** 3 * x0 + 3 * u * u * t * s[1] + 3 * u * t * t * s[3] + t ** 3 * s[5], ny = u ** 3 * y0 + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t ** 3 * s[6], m = across(t);
      way += Math.hypot(nx - x, ny - y); const q = radius(this.nib, w, p0 + (p1 - p0) * t, way);
      // All turn the same way round, so where they overlap the path stays full.
      c.moveTo(x - n[0] * r, y - n[1] * r); c.lineTo(nx - m[0] * q, ny - m[1] * q); c.lineTo(nx + m[0] * q, ny + m[1] * q); c.lineTo(x + n[0] * r, y + n[1] * r);
      const j = last && k === steps ? q : q * 0.94; c.moveTo(nx + j, ny); c.arc(nx, ny, j, 0, 7); x = nx; y = ny; r = q; n = m;
    }
    c.fill(); return way;
  }
  /** A straight line in place of the freehand one (a ruler, a straight marker): only on the tip, as all of it moves. */
  line(pts: number[]) { this.wipe(); const t = this.tip; t.lineWidth = 2 * radius(this.nib, this.look.w, 0.5); t.beginPath(); t.moveTo(pts[0], pts[1]); t.lineTo(pts[pts.length - 3], pts[pts.length - 2]); t.stroke(); this.mark(pts); }
  /** The rectangle the tip covers now. */ get rect() { return this.dirty; }
  private wipe() { const d = this.dirty; if (d) this.tip.clearRect(d[0], d[1], d[2], d[3]); this.dirty = null; }
  private mark(p: number[]) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i < p.length; i += 3) { a = Math.min(a, p[i]); b = Math.min(b, p[i + 1]); c = Math.max(c, p[i]); d = Math.max(d, p[i + 1]); } const m = this.look.w * 1.2 + 2; this.dirty = [a - m, b - m, c - a + 2 * m, d - b + 2 * m]; }
}

/** The two canvases over a page, kept for the next stroke. */
export class LiveLayer {
  readonly el = document.createElement("div"); private c: HTMLCanvasElement[]; private cx: CanvasRenderingContext2D[];
  constructor() {
    this.el.className = "ps-live"; this.el.setAttribute("aria-hidden", "true"); this.el.hidden = true;
    this.c = [0, 1].map(() => document.createElement("canvas")); this.el.append(...this.c);
    // Never `desynchronized`: such a canvas may be handed to the screen by itself, and there its empty part is black instead of clear.
    this.cx = this.c.map((c) => c.getContext("2d", { alpha: true })!);
  }
  /** Clean, over this element, in points. `k`: canvas pixels for a point. `v`: only this part of the page, when it is zoomed in far. */
  open(over: HTMLElement, w: number, h: number, k: number, v: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w, h }): [CanvasRenderingContext2D, CanvasRenderingContext2D] {
    if (this.el.parentElement !== over) over.append(this.el);
    const W = Math.round(v.w * k), H = Math.round(v.h * k), q = W / v.w; Object.assign(this.el.style, { left: `${(v.x / w) * 100}%`, top: `${(v.y / h) * 100}%`, width: `${(v.w / w) * 100}%`, height: `${(v.h / h) * 100}%` });
    this.c.forEach((c, i) => { if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } else { this.cx[i].setTransform(1, 0, 0, 1, 0, 0); this.cx[i].clearRect(0, 0, W, H); } this.cx[i].setTransform(q, 0, 0, q, -v.x * q, -v.y * q); this.cx[i].setLineDash([]); });
    this.el.hidden = false; return [this.cx[0], this.cx[1]];
  }
  /** A marker darkens what is under it, and a pencil is soft. `flip`: the page is shown with its light turned over. */
  soft(l: InkLook | null, flip = false) { const hl = l?.pen === "hl"; this.el.style.mixBlendMode = hl && !l.dark ? (flip ? "screen" : "multiply") : ""; this.el.style.opacity = hl ? String((l.a ?? 0.85) * (l.dark ? 0.45 : 1)) : l?.pen === "pencil" ? String((l.a ?? 1) * 0.72) : ""; }
  close() { if (this.el.hidden) return; this.el.hidden = true; this.soft(null); this.c.forEach((c, i) => { this.cx[i].setTransform(1, 0, 0, 1, 0, 0); this.cx[i].clearRect(0, 0, c.width, c.height); }); }
  free() { this.el.remove(); this.c.forEach((c) => { c.width = 0; }); }
}
