/**
 * A pen's line: raw points in, smooth strokes out. The same outline is drawn on the screen and written into the PDF.
 * Uniform pens are a curve with a width. Pens whose width changes are a filled shape around that curve.
 */
import type { Ink, PenKind } from "./model";
import { round } from "./model";

export type Seg = ["M" | "L", number, number] | ["C", number, number, number, number, number, number] | ["Z"];

export interface Sample { x: number; y: number; /** ms */ t: number; /** A pen's real pressure; a finger or a mouse has none. */ p?: number; tiltX?: number; tiltY?: number }

/** How wide a flat nib writes in this direction: across the way it leans it is full, along it thin. */
export function nib(dx: number, dy: number, tiltX = 0, tiltY = 0): number {
  const lean = Math.min(1, Math.hypot(tiltX, tiltY) / 50);
  if (lean < 0.15 || (!dx && !dy)) return 1;
  return 1 - lean * 0.55 * Math.abs(Math.cos(Math.atan2(dy, dx) - Math.atan2(tiltY, tiltX)));
}

/** A flat nib of a calligraphy pen, held at 45°: thin along its edge, full across it. It never turns with the hand, so letters stay alike. */
export const flat = (dx: number, dy: number): number => (!dx && !dy ? 0.6 : 0.3 + 0.7 * Math.abs(Math.sin(Math.atan2(dy, dx) + Math.PI / 4)));
/** What a hand can hold. Calligraphy is stored as a fountain pen with a flat nib (see model.ts). */
export type Nib = PenKind | "calli";

/** Collects one stroke. Shaky input is calmed as it comes; without a real pressure, speed stands in for it. */
export class Stroke {
  pts: number[] = [];
  private last: Sample | null = null;
  private p = 0.5; private dx = 0; private dy = 0; private lean = 0; private n = 0; private far = 0;
  /** The last raw point: where the nib is, a little ahead of the calmed line. */ tip: [number, number] = [0, 0];
  constructor(private kind: Nib, /** Smallest step worth keeping. */ private min = 0.6, /** How much the hand's pressure counts: 0 not at all, 1 as it is. */ private feel = 1) {}
  private press(p: number) { return this.kind === "fountain" ? Math.max(0, Math.min(1, 0.5 + (p - 0.5) * this.feel)) : p; }
  add(s: Sample) {
    const l = this.last; this.tip = [s.x, s.y]; this.lean += Math.hypot(s.tiltX ?? 0, s.tiltY ?? 0); this.n++;
    // A line starts a little thin and fills up as it goes. Starting at full width would leave a ball at its head.
    if (!l) { this.p = this.kind === "fountain" ? 0.15 + 0.3 * this.press(s.p ?? 0.5) : this.kind === "calli" ? 0.3 : s.p ?? 0.5; this.last = s; this.pts.push(round(s.x), round(s.y), round(this.p)); return; }
    const x = l.x + (s.x - l.x) * 0.7, y = l.y + (s.y - l.y) * 0.7, d = Math.hypot(x - l.x, y - l.y);
    // The hand trembles as the pen lands: that is not a line yet.
    if (d < (this.n > 1 && this.pts.length === 3 && (this.kind === "fountain" || this.kind === "calli") ? Math.max(this.min, 1.1) : this.min)) return;
    this.far += d;
    const slow = this.press(s.p ?? 1 - 0.65 * Math.min(1, d / Math.max(1, s.t - l.t) / 1.6)), want = this.kind === "fountain" && s.p === undefined && this.far < 8 ? Math.min(slow, 0.5) : slow; // every line starts slowly: without a real pressure that says nothing
    if (this.kind === "calli") {
      // By the way the last few points went, not by one shaky step: the width changes slowly along the line.
      const k = Math.min(1, d / 3.5); this.dx += ((x - l.x) / d - this.dx) * (this.n < 4 ? 1 : k); this.dy += ((y - l.y) / d - this.dy) * (this.n < 4 ? 1 : k);
      const f = flat(this.dx, this.dy); this.p += (f - this.p) * Math.min(1, d / 3); this.last = { ...s, x, y }; this.pts.push(round(x), round(y), round(Math.max(0.05, Math.min(1, this.p)))); return;
    }
    this.p += (want - this.p) * (this.kind !== "fountain" ? 0.35 : want < this.p ? 0.16 : 0.3);
    const k = this.kind === "fountain" ? nib(x - l.x, y - l.y, s.tiltX, s.tiltY) : 1;
    this.last = { ...s, x, y };
    this.pts.push(round(x), round(y), round(Math.max(0.05, Math.min(1, this.p * k))));
  }
  /** How low the pen was held: 0 upright or unknown, 1 nearly flat on the glass. */
  get shade() { return round(Math.max(0, Math.min(1, (this.lean / Math.max(1, this.n) - 38) / 24))); }
  /** The last raw point, so the line ends where the pen left the page. */
  end(x: number, y: number) { const n = this.pts.length; if (n >= 6 && Math.hypot(x - this.pts[n - 3], y - this.pts[n - 2]) > 0.2) this.pts.push(round(x), round(y), this.pts[n - 1]); return thinned(this.kind === "fountain" || this.kind === "calli" ? calmEnds(this.pts) : this.pts); }
}

/** Without the little knot a hand leaves where it lands and where it lifts: under a wide line it looks like a ball. */
function calmEnds(pts: number[], near = 1.6): number[] {
  const n = pts.length / 3, off = (i: number, k: number) => Math.hypot(pts[i * 3] - pts[k * 3], pts[i * 3 + 1] - pts[k * 3 + 1]); if (n < 4 || lengthOf(pts) < 8) return pts;
  let a = 1, b = n - 2; while (a < b && off(a, 0) < near) a++; while (b > a && off(b, n - 1) < near) b--;
  return [...pts.slice(0, 3), ...pts.slice(a * 3, (b + 1) * 3), ...pts.slice(-3)];
}
const lengthOf = (pts: number[]) => { let l = 0; for (let i = 3; i < pts.length; i += 3) l += Math.hypot(pts[i] - pts[i - 3], pts[i + 1] - pts[i - 2]); return l; };
/** Drops points that lie on the line between their neighbours, and brings back those without which the curve would run elsewhere. */
export function thinned(pts: number[], tol = 0.08): number[] {
  if (pts.length <= 9) return pts;
  const keep = new Uint8Array(pts.length / 3); keep[0] = keep[keep.length - 1] = 1;
  const stack: [number, number][] = [[0, keep.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!; if (b - a < 2) continue;
    const ax = pts[a * 3], ay = pts[a * 3 + 1], ap = pts[a * 3 + 2], dx = pts[b * 3] - ax, dy = pts[b * 3 + 1] - ay, dp = pts[b * 3 + 2] - ap, l = Math.hypot(dx, dy) || 1e-6;
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = pts[i * 3] - ax, y = pts[i * 3 + 1] - ay, k = Math.max(0, Math.min(1, (x * dx + y * dy) / (l * l)));
      const d = Math.hypot(x - k * dx, y - k * dy) + Math.abs(pts[i * 3 + 2] - ap - k * dp) * 1.2;
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  for (let round = 0; round < 5; round++) {
    const at = [...keep.keys()].filter((i) => keep[i]), kept = at.flatMap((i) => [pts[i * 3], pts[i * 3 + 1], 0]); let back = 0;
    for (let k = 0; k < at.length - 1; k++) {
      if (at[k + 1] - at[k] < 2) continue;
      const c = piece(kept, k), x0 = kept[k * 3], y0 = kept[k * 3 + 1], way: number[] = [];
      for (let j = 0; j <= 10; j++) { const t = j / 10, u = 1 - t; way.push(u ** 3 * x0 + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t ** 3 * c[5], u ** 3 * y0 + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t ** 3 * c[6]); }
      let far = tol * 1.3, which = -1;
      for (let i = at[k] + 1; i < at[k + 1]; i++) {
        let near = Infinity; const px = pts[i * 3], py = pts[i * 3 + 1];
        for (let j = 0; j < 20; j += 2) { const dx = way[j + 2] - way[j], dy = way[j + 3] - way[j + 1], q = Math.max(0, Math.min(1, ((px - way[j]) * dx + (py - way[j + 1]) * dy) / (dx * dx + dy * dy || 1))); near = Math.min(near, Math.hypot(px - way[j] - q * dx, py - way[j + 1] - q * dy)); }
        if (near > far) { far = near; which = i; }
      }
      // Beside a corner one point is not enough: its neighbours hold the straight parts straight.
      if (which >= 0) { keep[which] = keep[at[k] + 1] = keep[at[k + 1] - 1] = 1; back++; }
    }
    if (!back) break;
  }
  return pts.filter((_, i) => keep[Math.floor(i / 3)]);
}

/** Catmull-Rom through the points, as curves. */
export function curve(pts: number[]): Seg[] {
  const n = pts.length / 3, x = (i: number) => pts[Math.max(0, Math.min(n - 1, i)) * 3], y = (i: number) => pts[Math.max(0, Math.min(n - 1, i)) * 3 + 1];
  const out: Seg[] = [["M", x(0), y(0)]];
  if (n === 1) out.push(["L", x(0) + 0.01, y(0)]);
  else if (n === 2) out.push(["L", x(1), y(1)]);
  else for (let i = 0; i < n - 1; i++) out.push(piece(pts, i));
  return out;
}
/** The curve from point `i` to the next one. It depends on the point before and the one after, and on nothing further. */
export function piece(pts: number[], i: number): Extract<Seg, ["C", ...unknown[]]> {
  const n = pts.length / 3, x = (k: number) => pts[Math.max(0, Math.min(n - 1, k)) * 3], y = (k: number) => pts[Math.max(0, Math.min(n - 1, k)) * 3 + 1];
  // Handles never longer than a third of the step: close points beside far ones don't make loops.
  const l = Math.hypot(x(i + 1) - x(i), y(i + 1) - y(i)) / 3;
  const h = (ax: number, ay: number): [number, number] => { const d = Math.hypot(ax, ay) || 1, k = Math.min(1 / 6, l / d); return [ax * k, ay * k]; };
  const [ax, ay] = h(x(i + 1) - x(i - 1), y(i + 1) - y(i - 1)), [bx, by] = h(x(i + 2) - x(i), y(i + 2) - y(i));
  return ["C", x(i) + ax, y(i) + ay, x(i + 1) - bx, y(i + 1) - by, x(i + 1), y(i + 1)];
}

const RANGE: Record<Nib, [number, number]> = { calli: [0.15, 1.55], ball: [1, 1], hl: [1, 1], white: [1, 1], pencil: [0.7, 1.2], fountain: [0.5, 1.4] };
const ease = (t: number) => t * t * (3 - 2 * t);
/** In how many straight steps a piece of the curve is walked, so that no edge shows even at 500%. */
export const stepsOf = (x0: number, y0: number, c: readonly [unknown, number, number, number, number, number, number], w: number): number => {
  const bend = Math.max(Math.hypot(x0 - 2 * c[1] + c[3], y0 - 2 * c[2] + c[4]), Math.hypot(c[1] - 2 * c[3] + c[5], c[2] - 2 * c[4] + c[6]));
  return Math.max(1, Math.min(32, Math.ceil(Math.max(Math.hypot(c[5] - x0, c[6] - y0) / Math.max(1, w * 0.4), Math.sqrt(bend * 60)))));
};
/** Half the width at a point: by pressure, and narrowing a little to a round tip at both ends of a fountain pen's line. */
export function radius(kind: Nib, w: number, p: number, fromStart = Infinity, toEnd = Infinity): number {
  const [lo, hi] = RANGE[kind], tip = kind === "fountain" ? 0.62 + 0.38 * ease(Math.min(1, fromStart / (w * 2), toEnd / (w * 2.5))) : 1;
  return (w / 2) * (lo + (hi - lo) * p) * tip;
}

const K = 0.5523;
const circle = (x: number, y: number, r: number): Seg[] => [["M", x + r, y], ["C", x + r, y + r * K, x + r * K, y + r, x, y + r], ["C", x - r * K, y + r, x - r, y + r * K, x - r, y], ["C", x - r, y - r * K, x - r * K, y - r, x, y - r], ["C", x + r * K, y - r, x + r, y - r * K, x + r, y], ["Z"]];

/** How a line looks, without its points. */
export type InkLook = Pick<Ink, "pen" | "c" | "w" | "calli" | "a" | "dark">;
/** The filled shape of a line whose width changes. */
export function outlineOf(o: Pick<Ink, "pen" | "pts" | "w" | "calli">): Seg[] {
  const { pts, w } = o, pen: Nib = o.calli ? "calli" : o.pen, n = pts.length / 3;
  if (n < 2) return circle(pts[0], pts[1], radius(pen, w, pts[2]));
  // Walk along the curve in short even steps.
  const s: { x: number; y: number; p: number; d: number }[] = [{ x: pts[0], y: pts[1], p: pts[2], d: 0 }], segs = curve(pts);
  let d = 0;
  for (let i = 1; i < segs.length; i++) {
    const a = segs[i], x0 = pts[(i - 1) * 3], y0 = pts[(i - 1) * 3 + 1], p0 = pts[(i - 1) * 3 + 2], p1 = pts[i * 3 + 2], x3 = pts[i * 3], y3 = pts[i * 3 + 1];
    const steps = a[0] === "C" ? stepsOf(x0, y0, a, w) : Math.max(1, Math.min(24, Math.ceil(Math.hypot(x3 - x0, y3 - y0) / Math.max(1, w * 0.4))));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      const [x, y] = a[0] === "C" ? [u ** 3 * x0 + 3 * u * u * t * a[1] + 3 * u * t * t * a[3] + t ** 3 * x3, u ** 3 * y0 + 3 * u * u * t * a[2] + 3 * u * t * t * a[4] + t ** 3 * y3] : [x0 + (x3 - x0) * t, y0 + (y3 - y0) * t];
      const l = s[s.length - 1], step = Math.hypot(x - l.x, y - l.y);
      if (step < 0.05) continue;
      d += step; s.push({ x, y, p: p0 + (p1 - p0) * t, d });
    }
  }
  if (s.length < 2) return circle(pts[0], pts[1], radius(pen, w, pts[2]));
  const r = s.map((q) => radius(pen, w, q.p, q.d, d - q.d)), out: Seg[] = [];
  // Never wider at an end than just inside the line: a slow landing or a pen that rests before it lifts would look like a ball.
  if (pen === "fountain" || pen === "calli") {
    const reach = Math.min(Math.max(5, w * 2.5), d * 0.45); let a = 0, b = s.length - 1; while (s[a].d < reach && a < b) a++; while (d - s[b].d < reach && b > 0) b--;
    for (let i = a - 1; i >= 0; i--) r[i] = Math.min(r[i], r[i + 1]); for (let i = b + 1; i < s.length; i++) r[i] = Math.min(r[i], r[i - 1]);
  }
  const dir = (i: number) => { const a = s[Math.max(0, i - 1)], b = s[Math.min(s.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return [(b.x - a.x) / l, (b.y - a.y) / l]; };
  const part = (a: number, b: number) => {
    const left: number[] = [], right: number[] = [];
    for (let i = a; i <= b; i++) {
      // At a cut the direction is this piece's own, not an average with the next one.
      const p = s[i === a ? a : i - 1], q = s[i === b ? b : i + 1], l = Math.hypot(q.x - p.x, q.y - p.y) || 1, [ux, uy] = i === a || i === b ? [(q.x - p.x) / l, (q.y - p.y) / l] : dir(i);
      left.push(s[i].x - uy * r[i], s[i].y + ux * r[i]); right.push(s[i].x + uy * r[i], s[i].y - ux * r[i]);
    }
    const poly = [...left]; for (let i = right.length - 2; i >= 0; i -= 2) poly.push(right[i], right[i + 1]);
    let area = 0; for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) area += poly[j] * poly[i + 1] - poly[i] * poly[j + 1];
    // Every piece turns the same way round, so where they overlap the shape stays full.
    if (area < 0) for (let i = 0, j = poly.length - 2; i < j; i += 2, j -= 2) { [poly[i], poly[j]] = [poly[j], poly[i]]; [poly[i + 1], poly[j + 1]] = [poly[j + 1], poly[i + 1]]; }
    for (let i = 0; i < poly.length; i += 2) out.push([i ? "L" : "M", poly[i], poly[i + 1]]);
    out.push(["Z"]);
  };
  let from = 0;
  out.push(...circle(s[0].x, s[0].y, r[0]));
  for (let i = 1; i < s.length - 1; i++) {
    const ax = s[i].x - s[i - 1].x, ay = s[i].y - s[i - 1].y, bx = s[i + 1].x - s[i].x, by = s[i + 1].y - s[i].y;
    if ((ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1) < 0.75) { part(from, i); out.push(...circle(s[i].x, s[i].y, r[i])); from = i; } // a sharp corner is a round join
  }
  part(from, s.length - 1);
  const e = s.length - 1; out.push(...circle(s[e].x, s[e].y, r[e]));
  return out;
}

/** One way to paint: a filled shape or a drawn line. */
export interface Paint { d: Seg[]; fill?: string; stroke?: string; lw?: number; dash?: number[]; butt?: boolean; alpha?: number; /** Darkens what is under it, like a real marker: the text stays black. */ multiply?: boolean }
export function inkPaint(o: Ink): Paint[] {
  if (o.pen === "fountain") return [{ d: outlineOf(o), fill: o.c }];
  if (o.pen === "pencil") {
    // Graphite: a soft body, darker the harder the hand presses, with broken grains beside each other over it.
    const n = o.pts.length / 3, sh = o.sh ?? 0, w = o.w * (1 + 2.2 * sh), a = (o.a ?? 1) * (1 - 0.45 * sh); let p = 0; for (let i = 2; i < o.pts.length; i += 3) p += o.pts[i] / n;
    const body = { ...o, w }, grain = (k: number, dash: number[], alpha: number): Paint => ({ d: curve(beside(o.pts, k * w)), stroke: o.c, lw: w * 0.3, dash, butt: true, alpha: alpha * a });
    return [{ d: outlineOf(body), fill: o.c, alpha: a * (0.3 + 0.45 * p) }, grain(-0.28, [0.8, 1.3, 1.7, 0.9, 0.4, 1.5], 0.32), grain(0.02, [0.7, 0.9, 1.6, 0.6, 0.4, 1.1], 0.4), grain(0.3, [1.2, 1.6, 0.5, 0.8, 1.9, 1.2], 0.3)];
  }
  if (o.pen === "hl") return [{ d: curve(o.pts), stroke: o.c, lw: o.w, alpha: (o.a ?? 0.85) * (o.dark ? 0.45 : 1), ...(o.dark ? {} : { multiply: true }) }];
  return [{ d: curve(o.pts), stroke: o.c, lw: o.w }];
}
/** The same line, `by` points to its side. */
function beside(pts: number[], by: number): number[] {
  const out = pts.slice(), n = pts.length; if (n < 6) return out;
  for (let i = 0; i < n; i += 3) { const a = Math.max(0, i - 3), b = Math.min(n - 3, i + 3), dx = pts[b] - pts[a], dy = pts[b + 1] - pts[a + 1], l = Math.hypot(dx, dy) || 1; out[i] -= (dy / l) * by; out[i + 1] += (dx / l) * by; }
  return out;
}
/** A marker line held to a ruler: exactly level, upright or at 45° when it nearly is. */
export function straight(x0: number, y0: number, x1: number, y1: number): number[] {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  if (dy < dx * 0.12) y1 = y0; else if (dx < dy * 0.12) x1 = x0; else if (Math.abs(dx - dy) < Math.max(dx, dy) * 0.14) { const m = (dx + dy) / 2; x1 = x0 + m * Math.sign(x1 - x0); y1 = y0 + m * Math.sign(y1 - y0); }
  return [round(x0), round(y0), 0.5, round(x1), round(y1), 0.5];
}
/** Did the hand mean a straight line? Long enough, and never far from the way between its ends. */
export function nearLine(pts: number[], w: number): boolean {
  const n = pts.length, dx = pts[n - 3] - pts[0], dy = pts[n - 2] - pts[1], l = Math.hypot(dx, dy); if (n < 9 || l < Math.max(12, w * 1.2)) return false;
  for (let i = 3; i < n - 3; i += 3) if (Math.abs((pts[i] - pts[0]) * dy - (pts[i + 1] - pts[1]) * dx) / l > Math.max(w * 0.6, l * 0.16)) return false;
  return true;
}
