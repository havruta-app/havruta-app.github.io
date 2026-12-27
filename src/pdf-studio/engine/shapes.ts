/** Tidy shapes: a rough line, arrow, box, circle or triangle becomes an exact one. Also what each shape looks like. */
import { recognise } from "../../social/boardTools";
import { thinned, type Paint, type Seg } from "./ink";
import { newId, round, turn, type Shape, type Template } from "./model";

const len = (a: number, b: number) => Math.hypot(a, b);
/** `pts` = x, y, pressure. null: it does not look like any of them. */
export function snap(raw: number[], c: string, lw: number): Shape | null {
  const pts = thinned(raw, 1); // a shaking hand makes the way longer, not the shape different
  const p: number[] = []; for (let i = 0; i < pts.length; i += 3) p.push(pts[i], pts[i + 1]);
  const base = { id: newId(), k: "shape" as const, rot: 0, c, lw };
  const arrow = asArrow(p); if (arrow) return { ...base, s: "arrow", ...arrow };
  // The board's recogniser wants shapes of at least 16 units; on a page a box of 8 points is already meant.
  const r = small(recognise(p.map((v) => v * 2))); if (!r) return null;
  if (r.kind === "triangle" && r.pts) {
    const xs = [r.pts[0], r.pts[2], r.pts[4]], ys = [r.pts[1], r.pts[3], r.pts[5]], x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    return { ...base, s: "tri", x: round(x), y: round(y), w: round(w), h: round(h), p: xs.flatMap((v, i) => [round((v - x) / w), round((ys[i] - y) / h)]) };
  }
  const box = r as { kind: string; x: number; y: number; w: number; h: number }, at = { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) };
  if (box.kind === "line") return { ...base, s: "line", ...at };
  if (box.kind === "rect" || box.kind === "ellipse") return { ...base, s: box.kind, ...at };
  return null; // a diamond is not one of the studio's shapes
}
const small = (r: ReturnType<typeof recognise>): ReturnType<typeof recognise> => (!r ? null : r.kind === "triangle" ? { ...r, pts: r.pts.map((v) => v / 2) } : { ...r, x: r.x / 2, y: r.y / 2, w: r.w / 2, h: r.h / 2 });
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

const head = (x: number, y: number, dx: number, dy: number, size: number): Seg[] => {
  const l = len(dx, dy) || 1, ux = dx / l, uy = dy / l;
  return [["M", x - ux * size - uy * size * 0.5, y - uy * size + ux * size * 0.5], ["L", x, y], ["L", x - ux * size + uy * size * 0.5, y - uy * size - ux * size * 0.5]];
};
export function shapePaint(o: Shape): Paint[] {
  const { x, y, w, h, lw } = o, cx = x + w / 2, cy = y + h / 2, tip = Math.max(7, lw * 4), dash = o.dash ? [lw * 3 + 2, lw * 2 + 3] : undefined;
  if (o.white) return [{ d: poly([x, y, x + w, y, x + w, y + h, x, y + h]).map((s) => spin(s, cx, cy, o.rot)), fill: o.c }];
  if (o.s === "line" || o.s === "arrow" || o.s === "double") {
    const heads = o.s === "line" ? [] : [...head(x + w, y + h, w, h, tip), ...(o.s === "double" ? head(x, y, -w, -h, tip) : [])];
    return [{ d: [["M", x, y], ["L", x + w, y + h]], stroke: o.c, lw, dash }, ...(heads.length ? [{ d: heads, stroke: o.c, lw }] : [])];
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

/** The lines of a paper, in points: rows 8 mm apart, squares of 5 mm. */
export function paper(t: Template, w: number, h: number): Paint[] {
  const MM = 72 / 25.4, line = "#c3d0e6", out: Paint[] = [];
  if (t === "lined" || t === "cornell") {
    const side = w * 0.28, foot = h - h * 0.18, d: Seg[] = [], end = t === "cornell" ? foot : h - 24;
    for (let y = 60; y < end; y += 8 * MM) d.push(["M", t === "cornell" ? side : 24, y], ["L", w - 24, y]);
    out.push({ d, stroke: line, lw: 0.6 });
    if (t === "cornell") out.push({ d: [["M", side, 36], ["L", side, foot], ["M", 24, foot], ["L", w - 24, foot], ["M", 24, 36], ["L", w - 24, 36]], stroke: "#8fa6cf", lw: 1 });
  }
  if (t === "grid") {
    const d: Seg[] = [], s = 5 * MM, x0 = (w % s) / 2, y0 = (h % s) / 2;
    for (let x = x0; x <= w; x += s) d.push(["M", x, 0], ["L", x, h]);
    for (let y = y0; y <= h; y += s) d.push(["M", 0, y], ["L", w, y]);
    out.push({ d, stroke: "#d3ddee", lw: 0.45 });
  }
  if (t === "dots") {
    const s = 5 * MM, d: Seg[] = [];
    // A dashed line whose dashes have no length: one round dot every step.
    for (let y = (h % s) / 2; y <= h; y += s) d.push(["M", (w % s) / 2, y], ["L", w, y]);
    out.push({ d, stroke: "#a9b8d2", lw: 1.3, dash: [0.01, s - 0.01] });
  }
  return out;
}
