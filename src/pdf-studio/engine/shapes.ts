/** Tidy shapes: a rough line, arrow, box, circle or triangle becomes an exact one. Also what each shape looks like. */
import { recognise } from "../../social/boardTools";
import { graph, headAt as head } from "./graphs";
import { thinned, type Paint, type Seg } from "./ink";
import { gapOf, isDark, newId, round, transform, turn, type Look, type Shape } from "./model";

const len = (a: number, b: number) => Math.hypot(a, b);
/** `pts` = x, y, pressure. null: it does not look like any of them. */
export function snap(raw: number[], c: string, lw: number): Shape | null {
  const pts = thinned(raw, 1); // a shaking hand makes the way longer, not the shape different
  const p: number[] = []; for (let i = 0; i < pts.length; i += 3) p.push(pts[i], pts[i + 1]);
  const base = { id: newId(), k: "shape" as const, rot: 0, c, lw };
  const two = asDouble(p); if (two) return { ...base, s: "double", ...two };
  const arrow = asArrow(p); if (arrow) return { ...base, s: "arrow", ...arrow };
  // The board's recogniser wants shapes of at least 16 units; on a page a box of 8 points is already meant.
  const r = small(recognise(p.map((v) => v * 2)));
  if (!r || !["line", "rect", "ellipse", "triangle"].includes(r.kind)) return many(p, base);
  // Five or six sides are close to a circle: whichever lies nearer to what was drawn.
  if (r.kind === "ellipse") { const g = many(p, base, 5, awayFromRound(p) / 2); if (g) return g; }
  if (r.kind === "triangle" && r.pts) {
    const xs = [r.pts[0], r.pts[2], r.pts[4]], ys = [r.pts[1], r.pts[3], r.pts[5]], x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    return { ...base, s: "tri", x: round(x), y: round(y), w: round(w), h: round(h), p: xs.flatMap((v, i) => [round((v - x) / w), round((ys[i] - y) / h)]) };
  }
  const box = r as { kind: string; x: number; y: number; w: number; h: number }, at = { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) };
  if (box.kind === "line") return { ...base, s: "line", ...at };
  if (box.kind === "rect" || box.kind === "ellipse") return { ...base, s: box.kind, ...at };
  return null;
}
type Base = Pick<Shape, "id" | "k" | "rot" | "c" | "lw">;
/** As a polygon, when it has at least `sides` and lies within `most` of the drawing. */
function many(p: number[], base: Base, sides = 4, most = Infinity): Shape | null { const g = asPolygon(p); if (!g || g.poly.length < sides * 2 || g.off > most) return null; const { off: _, ...o } = g; return { ...base, s: "rect", ...o }; }
/** How far the points are, on average, from the ellipse in their box. */
function awayFromRound(p: number[]): number {
  const xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2 === 1), x = Math.min(...xs), y = Math.min(...ys), a = (Math.max(...xs) - x) / 2, b = (Math.max(...ys) - y) / 2;
  let s = 0, way = 0; for (let i = 1; i < xs.length; i++) { const l = len(xs[i] - xs[i - 1], ys[i] - ys[i - 1]), n = Math.ceil(l / 4); for (let k = 0; k < n; k++) { const t = k / n; s += (Math.abs(len((xs[i - 1] + (xs[i] - xs[i - 1]) * t - x - a) / a, (ys[i - 1] + (ys[i] - ys[i - 1]) * t - y - b) / b) - 1) * (a + b)) / 2; way++; } }
  return s / Math.max(1, way);
}
const small = (r: ReturnType<typeof recognise>): ReturnType<typeof recognise> => (!r ? null : r.kind === "triangle" ? { ...r, pts: r.pts.map((v) => v / 2) } : { ...r, x: r.x / 2, y: r.y / 2, w: r.w / 2, h: r.h / 2 });
/** A line with a hook at both ends, in one stroke. */
function asDouble(p: number[]): Pick<Shape, "x" | "y" | "w" | "h"> | null {
  if (p.length < 12) return null;
  let far = 0, a = 0, b = 0; for (let i = 0; i < p.length; i += 2) for (let j = i + 2; j < p.length; j += 2) { const d = len(p[j] - p[i], p[j + 1] - p[i + 1]); if (d > far) { far = d; a = i; b = j; } }
  // A head drawn with both of its sides passes the tip twice: the line itself is between the last time here and the first time there.
  const same = (i: number, j: number) => len(p[i] - p[j], p[i + 1] - p[j + 1]) < far * 0.06, a0 = a, b0 = b; for (let i = a + 2; i < b; i += 2) if (same(i, a0)) a = i; for (let j = b - 2; j > a; j -= 2) if (same(j, b0)) b = j;
  if (far < 30 || a === 0 || b === p.length - 2) return null;
  const w = p[b] - p[a], h = p[b + 1] - p[a + 1], way = (i: number, j: number) => { let s = 0; for (let k = i + 2; k <= j; k += 2) s += len(p[k] - p[k - 2], p[k + 1] - p[k - 1]); return s; };
  if (way(a, b) > far * 1.08) return null;
  for (const [i, j, x, y, s] of [[0, a, p[a], p[a + 1], 1], [b, p.length - 2, p[b], p[b + 1], -1]]) {
    const rest = way(i, j); if (rest < far * 0.08 || rest > far * 0.9) return null; let off = 0;
    for (let k = i; k <= j; k += 2) { const dx = p[k] - x, dy = p[k + 1] - y; if ((s * (dx * w + dy * h)) / far > far * 0.45) return null; off = Math.max(off, Math.abs(dx * h - dy * w) / far); }
    if (off < far * 0.03 || off > far * 0.4) return null;
  }
  return { x: round(p[a]), y: round(p[a + 1]), w: round(w), h: round(h) };
}
/** A closed shape with 4 to 8 straight sides. */
function asPolygon(p: number[]): (Pick<Shape, "x" | "y" | "w" | "h"> & { poly: number[]; off: number }) | null {
  const n = p.length / 2; if (n < 5) return null;
  const xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2 === 1), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y, size = len(w, h); let way = 0; for (let i = 1; i < n; i++) way += len(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  if (size < 30 || Math.min(w, h) < 14 || len(xs[n - 1] - xs[0], ys[n - 1] - ys[0]) > way * 0.12 || way > (w + h) * 2.3) return null;
  // Starts at the point furthest from the middle, which is surely a corner; the end is brought to it.
  const mx = x + w / 2, my = y + h / 2; let s = 0; for (let i = 0; i < n; i++) if (len(xs[i] - mx, ys[i] - my) > len(xs[s] - mx, ys[s] - my)) s = i;
  const loop: number[] = []; for (let i = 0; i <= n; i++) { const k = (s + i) % n; loop.push(xs[k], ys[k], 0.5); }
  const c = thinned(loop, size * 0.07), at: [number, number][] = []; for (let i = 0; i + 3 < c.length; i += 3) at.push([c[i], c[i + 1]]);
  // Two corners almost together are one that was rounded by the hand.
  const own = at.filter(([a, b], i) => { const [q, r] = at[(i + 1) % at.length]; return len(a - q, b - r) > size * 0.13; });
  if (own.length < 4 || own.length > 8) return null;
  let off = 0; for (let i = 0; i < n; i++) off += Math.min(...own.map(([a, b], k) => { const [q, r] = own[(k + 1) % own.length], dx = q - a, dy = r - b, t = Math.max(0, Math.min(1, ((xs[i] - a) * dx + (ys[i] - b) * dy) / (dx * dx + dy * dy || 1))); return len(xs[i] - a - t * dx, ys[i] - b - t * dy); })) / n;
  if (off > size * 0.03) return null;
  const X = own.map((q) => q[0]), Y = own.map((q) => q[1]), x0 = Math.min(...X), y0 = Math.min(...Y), W = Math.max(...X) - x0, H = Math.max(...Y) - y0;
  return { x: round(x0), y: round(y0), w: round(W), h: round(H), poly: own.flatMap(([a, b]) => [round((a - x0) / W), round((b - y0) / H)]), off };
}
/** After a shape was straightened the pen is still down: a line's end follows it, anything else grows and turns around its middle. */
export function adjust(o: Shape, from: [number, number], to: [number, number]): Shape {
  if (o.s === "line" || o.s === "arrow" || o.s === "double") return { ...o, w: round(to[0] - o.x), h: round(to[1] - o.y) };
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2, a = len(from[0] - cx, from[1] - cy), b = len(to[0] - cx, to[1] - cy); if (a < 4 || b < 2) return o;
  let deg = ((Math.atan2(to[1] - cy, to[0] - cx) - Math.atan2(from[1] - cy, from[0] - cx)) * 180) / Math.PI; deg = ((deg + 540) % 360) - 180; const q = Math.round((o.rot + deg) / 45) * 45 - o.rot; if (Math.abs(q - deg) < 7) deg = q;
  const n = transform(o, { s: Math.max(0.15, b / a), deg, cx, cy }); return { ...n, lw: o.lw };
}

/** An arrow in one stroke: a straight shaft, then a small hook back and forth at its end. */
function asArrow(p: number[]): Pick<Shape, "x" | "y" | "w" | "h"> | null {
  if (p.length < 8) return null;
  const [ax, ay] = p; let far = 0, tip = 0;
  for (let i = 0; i < p.length; i += 2) { const d = len(p[i] - ax, p[i + 1] - ay); if (d > far) { far = d; tip = i; } }
  let shaft = 0, rest = 0;
  for (let i = 2; i < p.length; i += 2) { const d = len(p[i] - p[i - 2], p[i + 1] - p[i - 1]); if (i <= tip) shaft += d; else rest += d; }
  const w = p[tip] - ax, h = p[tip + 1] - ay;
  if (far < 24 || shaft > far * 1.08 || rest < far * 0.12 || rest > far * 1.3) return null;
  // The hook stays near the tip, and part of it is off the shaft.
  let off = 0;
  for (let i = tip; i < p.length; i += 2) { const x = p[i] - ax, y = p[i + 1] - ay; if ((x * w + y * h) / far < far * 0.55) return null; off = Math.max(off, Math.abs(x * h - y * w) / far); }
  return off > far * 0.035 && off < far * 0.4 ? { x: round(ax), y: round(ay), w: round(w), h: round(h) } : null;
}

export function shapePaint(o: Shape): Paint[] {
  const { x, y, w, h, lw } = o, cx = x + w / 2, cy = y + h / 2, tip = Math.max(7, lw * 4), dash = o.dot ? [0.01, lw * 2.4 + 1] : o.dash ? [lw * 3 + 2, lw * 2 + 3] : undefined;
  if (o.white) return [{ d: poly([x, y, x + w, y, x + w, y + h, x, y + h]).map((s) => spin(s, cx, cy, o.rot)), fill: o.c }];
  if (o.s === "line" || o.s === "arrow" || o.s === "double") {
    const heads = o.s === "line" ? [] : [...head(x + w, y + h, w, h, tip), ...(o.s === "double" ? head(x, y, -w, -h, tip) : [])];
    return [{ d: [["M", x, y], ["L", x + w, y + h]], stroke: o.c, lw, dash }, ...(heads.length ? [{ d: heads, stroke: o.c, lw }] : [])];
  }
  if (o.g) {
    const q = graph(o.g, w, h, tip), at = (d: Seg[]) => d.map((s) => spin(s[0] === "Z" ? s : ([s[0], ...(s.slice(1) as number[]).map((v, i) => v + (i % 2 ? y : x))] as Seg), cx, cy, o.rot));
    return [...(o.fill && q.closed ? [{ d: at(q.closed), fill: o.fill, alpha: 0.28 }] : []), ...(q.thin.length ? [{ d: at(q.thin), stroke: o.c, lw: lw * 0.6, alpha: 0.7 }] : []), { d: at(q.line), stroke: o.c, lw, dash }];
  }
  if (o.s === "axes") {
    const d: Seg[] = [["M", x, y + h], ["L", x + w, y + h], ["M", x, y + h], ["L", x, y]], ticks: Seg[] = [], step = 24;
    for (let i = step; i < w - tip; i += step) ticks.push(["M", x + i, y + h - 2.5], ["L", x + i, y + h + 2.5]);
    for (let i = step; i < h - tip; i += step) ticks.push(["M", x - 2.5, y + h - i], ["L", x + 2.5, y + h - i]);
    const all = [...d, ...head(x + w, y + h, 1, 0, tip), ...head(x, y, 0, -1, tip)];
    return [{ d: all.map((s) => spin(s, cx, cy, o.rot)), stroke: o.c, lw, dash: undefined }, { d: ticks.map((s) => spin(s, cx, cy, o.rot)), stroke: o.c, lw: lw * 0.7 }];
  }
  let d: Seg[];
  if (o.s === "ellipse") {
    const rx = w / 2, ry = h / 2, k = 0.5523;
    d = [["M", cx + rx, cy], ["C", cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry], ["C", cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy], ["C", cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry], ["C", cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy], ["Z"]];
  } else if (o.s === "tri") { const c = o.p ?? [0.5, 0, 1, 1, 0, 1]; d = poly(c.map((v, i) => (i % 2 ? y + v * h : x + v * w))); }
  else if (o.poly) d = poly(o.poly.map((v, i) => (i % 2 ? y + v * h : x + v * w)));
  else d = poly([x, y, x + w, y, x + w, y + h, x, y + h]);
  d = d.map((s) => spin(s, cx, cy, o.rot));
  return [...(o.fill ? [{ d, fill: o.fill, alpha: 0.28 }] : []), { d, stroke: o.c, lw, dash }];
}
const poly = (p: number[]): Seg[] => { const d: Seg[] = []; for (let i = 0; i < p.length; i += 2) d.push([i ? "L" : "M", p[i], p[i + 1]]); return [...d, ["Z"]]; };
function spin(s: Seg, cx: number, cy: number, deg: number): Seg {
  if (!deg || s[0] === "Z") return s;
  const out: number[] = []; for (let i = 1; i < s.length; i += 2) out.push(...turn(s[i] as number, s[i + 1] as number, cx, cy, deg));
  return [s[0], ...out] as Seg;
}
/** From the press to the release, held to squares, circles and 45° steps with Shift. */
export function dragShape(s: Shape["s"], x0: number, y0: number, x1: number, y1: number, even: boolean): Pick<Shape, "x" | "y" | "w" | "h"> {
  let w = x1 - x0, h = y1 - y0;
  if (s === "line" || s === "arrow" || s === "double") {
    if (even) { const a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4), l = len(w, h); w = l * Math.cos(a); h = l * Math.sin(a); }
    return { x: round(x0), y: round(y0), w: round(w), h: round(h) };
  }
  if (even) { const m = Math.max(Math.abs(w), Math.abs(h)); w = m * (Math.sign(w) || 1); h = m * (Math.sign(h) || 1); }
  return { x: round(Math.min(x0, x0 + w)), y: round(Math.min(y0, y0 + h)), w: round(Math.abs(w)), h: round(Math.abs(h)) };
}

/** The lines of a paper, in points: rows and squares as far apart as was chosen (8 and 5 mm at first). Its colour comes first. */
export function paper({ tpl: t, gap, fine, tint }: Look, w: number, h: number): Paint[] {
  const MM = 72 / 25.4, night = isDark(tint), line = night ? "#4b5a72" : "#c3d0e6", step = gapOf({ tpl: t, gap, fine }) * MM, out: Paint[] = [];
  if (tint) out.push({ d: poly([0, 0, w, 0, w, h, 0, h]), fill: tint });
  if (t === "lined" || t === "cornell") {
    const side = w * 0.28, foot = h - h * 0.18, d: Seg[] = [], end = t === "cornell" ? foot : h - 24;
    for (let y = 60; y < end; y += step) d.push(["M", t === "cornell" ? side : 24, y], ["L", w - 24, y]);
    out.push({ d, stroke: line, lw: 0.6 });
    if (t === "cornell") out.push({ d: [["M", side, 36], ["L", side, foot], ["M", 24, foot], ["L", w - 24, foot], ["M", 24, 36], ["L", w - 24, 36]], stroke: night ? "#7186a8" : "#8fa6cf", lw: 1 });
  }
  if (t === "grid") {
    const d: Seg[] = [], s = step, x0 = (w % s) / 2, y0 = (h % s) / 2;
    for (let x = x0; x <= w; x += s) d.push(["M", x, 0], ["L", x, h]);
    for (let y = y0; y <= h; y += s) d.push(["M", 0, y], ["L", w, y]);
    out.push({ d, stroke: night ? "#3b4960" : "#d3ddee", lw: 0.45 });
  }
  if (t === "dots") {
    const s = step, d: Seg[] = [];
    // A dashed line whose dashes have no length: one round dot every step.
    for (let y = (h % s) / 2; y <= h; y += s) d.push(["M", (w % s) / 2, y], ["L", w, y]);
    out.push({ d, stroke: night ? "#64748b" : "#a9b8d2", lw: 1.3, dash: [0.01, s - 0.01] });
  }
  return out;
}
