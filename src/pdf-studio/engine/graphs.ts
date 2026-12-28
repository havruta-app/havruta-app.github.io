/** Ready drawings for sciences: axes, curves and parts of a block diagram, as lines in a box from (0, 0) to (w, h). Pure. */
import type { Seg } from "./ink";

export type Graph = "q4" | "d3" | "polar" | "sin" | "cos" | "bell" | "parab" | "elbow" | "block" | "rhomb";
export const GRAPHS: Graph[] = ["q4", "d3", "polar", "sin", "cos", "bell", "parab", "elbow", "block", "rhomb"];
/** `line`: the drawing itself, `thin`: ticks and helping lines, `closed`: what a filling goes into. */
export interface Drawn { line: Seg[]; thin: Seg[]; closed?: Seg[] }

export const headAt = (x: number, y: number, dx: number, dy: number, size: number): Seg[] => {
  const l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  return [["M", x - ux * size - uy * size * 0.5, y - uy * size + ux * size * 0.5], ["L", x, y], ["L", x - ux * size + uy * size * 0.5, y - uy * size - ux * size * 0.5]];
};
const line = (...p: number[]): Seg[] => { const d: Seg[] = []; for (let i = 0; i < p.length; i += 2) d.push([i ? "L" : "M", p[i], p[i + 1]]); return d; };
const plot = (n: number, f: (k: number) => [number, number]) => line(...Array.from({ length: n + 1 }, (_, i) => f(i / n)).flat());
const ring = (cx: number, cy: number, rx: number, ry: number): Seg[] => { const k = 0.5523; return [["M", cx + rx, cy], ["C", cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry], ["C", cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy], ["C", cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry], ["C", cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy], ["Z"]]; };

export function graph(g: Graph, w: number, h: number, tip: number): Drawn {
  const cx = w / 2, cy = h / 2, thin: Seg[] = [], T = 2.5;
  const cross = (x: number, y: number) => { for (let q = x + 24; q < w - tip; q += 24) thin.push(...line(q, y - T, q, y + T)); for (let q = x - 24; q > 4; q -= 24) thin.push(...line(q, y - T, q, y + T)); for (let q = y + 24; q < h - 4; q += 24) thin.push(...line(x - T, q, x + T, q)); for (let q = y - 24; q > tip; q -= 24) thin.push(...line(x - T, q, x + T, q)); };
  const axes = (x: number, y: number) => [...line(0, y, w, y), ...headAt(w, y, 1, 0, tip), ...line(x, h, x, 0), ...headAt(x, 0, 0, -1, tip)];
  if (g === "q4") { cross(cx, cy); return { line: [...axes(cx, cy), ...headAt(0, cy, -1, 0, tip), ...headAt(cx, h, 0, 1, tip)], thin }; }
  if (g === "d3") { // Y to the right, Z up, X towards us
    const ox = w * 0.36, oy = h * 0.62, r = Math.min(ox, h - oy);
    for (let q = 24; q < w - ox - tip; q += 24) thin.push(...line(ox + q, oy - T, ox + q, oy + T)); for (let q = 24; q < oy - tip; q += 24) thin.push(...line(ox - T, oy - q, ox + T, oy - q)); for (let q = 17; q < r - tip * 0.7; q += 17) thin.push(...line(ox - q - T, oy + q - T, ox - q + T, oy + q + T));
    return { line: [...line(ox, oy, w, oy), ...headAt(w, oy, 1, 0, tip), ...line(ox, oy, ox, 0), ...headAt(ox, 0, 0, -1, tip), ...line(ox, oy, ox - r, oy + r), ...headAt(ox - r, oy + r, -1, 1, tip)], thin };
  }
  if (g === "polar") {
    const rx = (w / 2) * 0.86, ry = (h / 2) * 0.86; for (const k of [1 / 3, 2 / 3]) thin.push(...ring(cx, cy, rx * k, ry * k));
    for (let a = 30; a < 180; a += 30) if (a !== 90) { const c = Math.cos((a * Math.PI) / 180) * rx, s = Math.sin((a * Math.PI) / 180) * ry; thin.push(...line(cx - c, cy + s, cx + c, cy - s)); }
    return { line: [...ring(cx, cy, rx, ry), ...axes(cx, cy)], thin, closed: ring(cx, cy, rx, ry) };
  }
  if (g === "sin" || g === "cos") {
    thin.push(...axes(0, cy)); for (let i = 1; i <= 4; i++) thin.push(...line((w * 0.92 * i) / 4, cy - T, (w * 0.92 * i) / 4, cy + T));
    return { line: plot(72, (k) => [k * w * 0.92, cy - (g === "sin" ? Math.sin : Math.cos)(k * 4 * Math.PI) * cy * 0.8]), thin };
  }
  if (g === "bell") { thin.push(...line(0, h, w, h), ...headAt(w, h, 1, 0, tip)); for (let i = -2; i <= 2; i++) thin.push(...line(cx + (i * w) / 7, h - T, cx + (i * w) / 7, h + T)); thin.push(...line(cx, h, cx, h * 0.06)); const c = plot(64, (k) => [w * (0.02 + 0.94 * k), h - h * 0.94 * Math.exp(-(((0.02 + 0.94 * k - 0.5) * 7) ** 2) / 2)]); return { line: c, thin, closed: c }; }
  if (g === "parab") { thin.push(...axes(cx, h * 0.88)); return { line: plot(48, (k) => [w * (0.1 + 0.8 * k), h * 0.88 - h * 0.8 * (2 * k - 1) ** 2]), thin }; }
  if (g === "elbow") return { line: [...line(0, 0, cx, 0, cx, h, w, h), ...headAt(w, h, 1, 0, tip)], thin };
  if (g === "block") { const a = w * 0.2, b: Seg[] = [...line(a, 0, w - a, 0, w - a, h, a, h), ["Z"]]; return { line: [...b, ...line(0, cy, a, cy), ...headAt(a, cy, 1, 0, tip), ...line(w - a, cy, w, cy), ...headAt(w, cy, 1, 0, tip)], thin, closed: b }; }
  const d: Seg[] = [...line(cx, 0, w, cy, cx, h, 0, cy), ["Z"]]; return { line: d, thin, closed: d };
}
/** The drawing as straight pieces, for finding what a finger touched: [ax, ay, bx, by] each. */
export function pieces(d: Seg[]): number[][] {
  const out: number[][] = []; let x = 0, y = 0, sx = 0, sy = 0;
  for (const s of d) {
    if (s[0] === "M") { [x, y] = [s[1], s[2]]; [sx, sy] = [x, y]; }
    else if (s[0] === "Z") { out.push([x, y, sx, sy]); [x, y] = [sx, sy]; }
    else if (s[0] === "L") { out.push([x, y, s[1], s[2]]); [x, y] = [s[1], s[2]]; }
    else if (s[0] === "C") { const x0 = x, y0 = y; for (let k = 1; k <= 8; k++) { const t = k / 8, u = 1 - t, nx = u ** 3 * x0 + 3 * u * u * t * s[1] + 3 * u * t * t * s[3] + t ** 3 * s[5], ny = u ** 3 * y0 + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t ** 3 * s[6]; out.push([x, y, nx, ny]); [x, y] = [nx, ny]; } }
  }
  return out;
}
