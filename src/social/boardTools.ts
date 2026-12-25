/** What makes the whiteboard helpful: pages, arrows that hold on to shapes, lining things up, tidying a drawn shape, templates. */
import { bounds, type Box, type Canvas, type El, type Kind } from "./canvas";

// ---------- pages ----------
/**
 * A page is a stretch of the same endless board, far enough from the next one that they never meet. Nothing new is sent
 * between devices: an item's place says which page it is on.
 */
export const PAGE_W = 20_000;
export const MAX_PAGES = 20;
export const pageX = (p: number) => p * PAGE_W;
export const pageOf = (e: Pick<El, "x" | "w">) => Math.min(MAX_PAGES - 1, Math.max(0, Math.round((e.x + e.w / 2) / PAGE_W)));
export const pageCount = (cv: Canvas) => Object.values(cv.els).reduce((n, e) => Math.max(n, pageOf(e) + 1), 1);

// ---------- arrows that hold on ----------
/** An end of a line held by an item: its id, and the place on its box (0..1). */
export type Hold = [string, number, number];
const HOLDERS: Kind[] = ["rect", "ellipse", "diamond", "sticky", "image", "text"];
const SIDES: [number, number][] = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
export const canHold = (e: El) => HOLDERS.includes(e.kind) && !e.lock;
export const holdPoint = (e: El, h: Hold): [number, number] => [e.x + e.w * h[1], e.y + e.h * h[2]];

/** The item and side a line's end at (x, y) should hold on to, within `tol`, or null. */
export function holdAt(list: El[], x: number, y: number, tol: number, not?: string): Hold | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (e.id === not || !canHold(e) || x < e.x - tol || x > e.x + e.w + tol || y < e.y - tol || y > e.y + e.h + tol) continue;
    const [u, v] = SIDES.reduce((a, b) => (Math.hypot(e.x + e.w * b[0] - x, e.y + e.h * b[1] - y) < Math.hypot(e.x + e.w * a[0] - x, e.y + e.h * a[1] - y) ? b : a));
    return [e.id, u, v];
  }
  return null;
}
/** A line with its held ends put back in place; `get` finds the items as they are now. */
export function pulled(line: El, get: (id: string) => El | undefined): El {
  const a = line.from && get(line.from[0]), b = line.to && get(line.to[0]);
  const [x0, y0] = a ? holdPoint(a, line.from!) : [line.x, line.y], [x1, y1] = b ? holdPoint(b, line.to!) : [line.x + line.w, line.y + line.h];
  return x0 === line.x && y0 === line.y && x1 === line.x + line.w && y1 === line.y + line.h ? line : { ...line, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** The lines that must follow when `now` (items by id) changes place, already in their new place. */
export function followers(all: El[], now: Map<string, El>): El[] {
  const get = (id: string) => now.get(id) ?? all.find((e) => e.id === id);
  return all.filter((e) => (e.from || e.to) && !now.has(e.id) && ((e.from && now.has(e.from[0])) || (e.to && now.has(e.to[0])))).map((e) => pulled(e, get));
}

// ---------- lining up ----------
export interface Guide { v: boolean; at: number; a: number; b: number }
/** How far to nudge a moving box so an edge or the middle lines up with another item's, and the lines to show. */
export function lineUp(b: Box, others: Box[], tol: number): { dx: number; dy: number; guides: Guide[] } {
  const near = (mine: number[], theirs: (o: Box) => number[]) => {
    let best: { d: number; at: number; o: Box } | null = null;
    for (const o of others) for (const t of theirs(o)) for (const m of mine) if (Math.abs(t - m) <= tol && (!best || Math.abs(t - m) < Math.abs(best.d))) best = { d: t - m, at: t, o };
    return best;
  };
  const x = near([b.x0, (b.x0 + b.x1) / 2, b.x1], (o) => [o.x0, (o.x0 + o.x1) / 2, o.x1]), y = near([b.y0, (b.y0 + b.y1) / 2, b.y1], (o) => [o.y0, (o.y0 + o.y1) / 2, o.y1]);
  const dx = x?.d ?? 0, dy = y?.d ?? 0, guides: Guide[] = [];
  if (x) guides.push({ v: true, at: x.at, a: Math.min(b.y0 + dy, x.o.y0), b: Math.max(b.y1 + dy, x.o.y1) });
  if (y) guides.push({ v: false, at: y.at, a: Math.min(b.x0 + dx, y.o.x0), b: Math.max(b.x1 + dx, y.o.x1) });
  return { dx, dy, guides };
}
/** Items worth lining up with: not lines and not freehand. */
export const linesUp = (e: El) => e.kind !== "stroke" && e.kind !== "line" && e.kind !== "arrow";

// ---------- tidying a drawn shape ----------
/** Corners of a drawn path: points kept by the Douglas–Peucker rule. */
function corners(p: [number, number][], eps: number): [number, number][] {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = l ? Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / l : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
    if (d > far) { far = d; at = i; }
  }
  return far <= eps ? [a, b] : [...corners(p.slice(0, at + 1), eps).slice(0, -1), ...corners(p.slice(at), eps)];
}
export type Shape = { kind: "rect" | "ellipse" | "diamond" | "line"; x: number; y: number; w: number; h: number } | { kind: "triangle"; pts: number[] };
/** What a freehand path (world points x0,y0,x1,y1…) was meant to be, or null when it is just a drawing. */
export function recognise(pts: number[]): Shape | null {
  const p: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 2) p.push([pts[i], pts[i + 1]]);
  if (p.length < 2) return null;
  let len = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  p.forEach(([x, y], i) => { if (i) len += Math.hypot(x - p[i - 1][0], y - p[i - 1][1]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
  const w = x1 - x0, h = y1 - y0, [ax, ay] = p[0], [bx, by] = p[p.length - 1], gap = Math.hypot(bx - ax, by - ay);
  if (len < 20) return null;
  if (gap / len > 0.94) {
    // Nearly level or upright lines are made exactly so.
    const flat = Math.abs(by - ay) < gap * 0.07, up = Math.abs(bx - ax) < gap * 0.07;
    return { kind: "line", x: ax, y: flat ? (ay + by) / 2 : ay, w: up ? 0 : bx - ax, h: flat ? 0 : by - ay };
  }
  if (gap > len * 0.16 || w < 16 || h < 16 || len > (w + h) * 2.6) return null;
  // Evenly spaced points, so a slow corner does not weigh more than a fast side.
  const even: [number, number][] = [p[0]], step = len / 72;
  let left = step;
  for (let i = 1; i < p.length; i++) {
    let [qx, qy] = p[i - 1];
    for (let d = Math.hypot(p[i][0] - qx, p[i][1] - qy); d >= left && d > 0;) { qx += ((p[i][0] - qx) * left) / d; qy += ((p[i][1] - qy) * left) / d; even.push([qx, qy]); d -= left; left = step; if (even.length > 200) return null; }
    left -= Math.hypot(p[i][0] - qx, p[i][1] - qy);
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const off = (f: (u: number, v: number) => number) => even.reduce((s, [x, y]) => s + Math.abs(f((x - cx) / (w / 2), (y - cy) / (h / 2))), 0) / even.length;
  const tries = [["ellipse", off((u, v) => Math.hypot(u, v) - 1)], ["rect", off((u, v) => Math.max(Math.abs(u), Math.abs(v)) - 1)], ["diamond", off((u, v) => (Math.abs(u) + Math.abs(v) - 1) * 0.8)]] as const;
  const [kind, e] = tries.reduce((a, b) => (b[1] < a[1] ? b : a));
  // A closed path with three corners.
  const start = even.reduce((m, q, i) => (Math.hypot(q[0] - cx, q[1] - cy) > Math.hypot(even[m][0] - cx, even[m][1] - cy) ? i : m), 0);
  const c = corners([...even.slice(start), ...even.slice(0, start + 1)], Math.hypot(w, h) * 0.09).slice(0, -1);
  if (c.length === 3 && e > 0.06) return { kind: "triangle", pts: [...c.flat(), ...c[0]] };
  if (e > 0.13) return null;
  const same = kind !== "diamond" && Math.abs(w - h) < Math.max(w, h) * 0.16, s = (w + h) / 2; // almost a circle or a square: exactly one
  return same ? { kind, x: cx - s / 2, y: cy - s / 2, w: s, h: s } : { kind, x: x0, y: y0, w, h };
}

// ---------- templates ----------
export const TEMPLATES = ["axes", "tree", "table", "venn"] as const;
export type Template = (typeof TEMPLATES)[number];
type Part = Partial<El> & Pick<El, "kind" | "x" | "y" | "w" | "h">;
/** The items of a template around (cx, cy). `id` makes ids; colours and the author are added by the board. */
export function template(t: Template, cx: number, cy: number, id: () => string): (Part & { id: string })[] {
  const out: (Part & { id: string })[] = [], add = (p: Part) => { const e = { ...p, id: id() }; out.push(e); return e; };
  const label = (s: string, x: number, y: number) => add({ kind: "text", x, y, w: 24, h: 25, text: s, fs: 20, tex: true });
  if (t === "axes") {
    add({ kind: "arrow", x: cx - 220, y: cy, w: 440, h: 0 }); add({ kind: "arrow", x: cx, y: cy + 180, w: 0, h: -360 });
    for (let i = -4; i <= 4; i++) if (i) add({ kind: "line", x: cx + i * 48, y: cy - 5, w: 0, h: 10 });
    for (let i = -3; i <= 3; i++) if (i) add({ kind: "line", x: cx - 5, y: cy + i * 48, w: 10, h: 0 });
    label("x", cx + 226, cy - 12); label("y", cx - 6, cy - 212);
  } else if (t === "tree") {
    const R = 44, rows = [[0], [-150, 150], [-225, -75, 75, 225]];
    const nodes = rows.map((r, i) => r.map((x) => add({ kind: "ellipse", x: cx + x - R / 2, y: cy - 130 + i * 110 - R / 2, w: R, h: R })));
    for (let i = 1; i < rows.length; i++) nodes[i].forEach((n, j) => {
      const p = nodes[i - 1][j >> 1], line = { kind: "line" as const, x: 0, y: 0, w: 0, h: 0, from: [p.id, 0.5, 1] as Hold, to: [n.id, 0.5, 0] as Hold };
      add({ ...line, x: p.x + R / 2, y: p.y + R, w: n.x - p.x, h: n.y - p.y - R });
    });
  } else if (t === "table") {
    const W = 480, H = 240, x = cx - W / 2, y = cy - H / 2;
    add({ kind: "rect", x, y, w: W, h: H });
    for (let i = 1; i < 4; i++) { add({ kind: "line", x: x + (W / 4) * i, y, w: 0, h: H }); add({ kind: "line", x, y: y + (H / 4) * i, w: W, h: 0 }); }
  } else {
    add({ kind: "ellipse", x: cx - 220, y: cy - 130, w: 270, h: 260, fill: true }); add({ kind: "ellipse", x: cx - 50, y: cy - 130, w: 270, h: 260, fill: true });
    label("A", cx - 200, cy - 150); label("B", cx + 180, cy - 150);
  }
  return out;
}
export const boxOf = (e: El): Box => (linesUp(e) ? { x0: e.x, y0: e.y, x1: e.x + e.w, y1: e.y + e.h } : bounds(e));
