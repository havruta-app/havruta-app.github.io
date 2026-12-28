/**
 * What a PDF in the studio is made of: pages, and the marks on each one as editable things (never pixels).
 * Everything is in PDF points in the page as it is seen (upright, y down). A change makes a new Doc that shares what did
 * not change, so history is a list of Docs. Pure; tests/pdfStudio.test.ts.
 */
import { graph, GRAPHS, pieces, type Graph } from "./graphs";
/**
 * Newer kinds of marks are written as an older kind with one more field on it (`calli`, `g`, `poly`, `dot`), so a version
 * of Havruta that does not know them still shows something close and never drops them when it saves the file.
 */
export type PenKind = "ball" | "fountain" | "pencil" | "hl" | "white";
export type ShapeKind = "line" | "arrow" | "double" | "rect" | "ellipse" | "tri" | "axes";
export type Template = "blank" | "lined" | "grid" | "dots" | "cornell";
export const TEMPLATES: Template[] = ["blank", "lined", "grid", "dots", "cornell"];

/** `pts` = x, y, pressure (0..1) for every point. */
export interface Ink { id: string; k: "ink"; pen: PenKind; pts: number[]; c: string; w: number; /** A flat nib: the width depends on the direction. */ calli?: boolean; /** How solid, 0.1–1. */ a?: number; /** A pencil held low shades: 0–1. */ sh?: number; /** Only while drawing: the paper is dark. */ dark?: boolean }
interface Box { id: string; x: number; y: number; w: number; h: number; /** Degrees clockwise around the middle. */ rot: number }
/** Lines and arrows go from (x, y) to (x + w, y + h). `p`: a triangle's own corners, as shares of its box. */
export interface Shape extends Box { k: "shape"; s: ShapeKind; c: string; lw: number; dash?: boolean; /** Dots instead of dashes. */ dot?: boolean; /** On "axes": which ready drawing. */ g?: Graph; /** On "rect": corners of a polygon, as shares of the box. */ poly?: number[]; fill?: string; p?: number[]; /** A cover-up patch. */ white?: boolean }
export interface TextBox extends Box { k: "text"; text: string; fs: number; c: string; bold?: boolean; italic?: boolean; bg?: string; border?: boolean }
export interface Formula extends Box { k: "math"; tex: string; c: string }
/** `a`: the picture's id in the file's assets. `crop`: the part that shows, as shares of the picture. */
export interface Pic extends Box { k: "img"; a: string; crop?: [number, number, number, number] }
export interface Sticky extends Box { k: "note"; text: string; c: string; open?: boolean }
export type Obj = Ink | Shape | TextBox | Formula | Pic | Sticky;
export type BoxObj = Exclude<Obj, Ink>;

export interface Page {
  id: string;
  /** Which page of the clean file is under the marks; null for a page added here. */
  src: number | null;
  tpl?: Template; /** Millimetres between lines, or the side of a square. */ gap?: number; /** Closer lines or smaller squares: how it was written before there was `gap`, and what older versions read. */ fine?: boolean; /** The paper's colour, when it is not white. */ tint?: string;
  w: number; h: number;
  /** Turned here, on top of the page's own rotation. */
  rot: number;
  mark?: boolean;
  objs: Obj[];
}
export interface Doc { v: 1; pages: Page[] }
/** Pictures by id: always JPEG bytes. */
export type Assets = Record<string, Uint8Array>;

export const A4: [number, number] = [595, 842];
export const newId = () => Math.random().toString(36).slice(2, 10);
export const round = (n: number) => Math.round(n * 100) / 100;
export type Line = Shape & { s: "line" | "arrow" | "double" };
export const isLine = (o: Obj): o is Line => o.k === "shape" && (o.s === "line" || o.s === "arrow" || o.s === "double");

/** What a page added here looks like. */
export interface Look { tpl: Template; gap?: number; fine?: boolean; tint?: string }
export const lookOfPage = (g: Page): Look => ({ tpl: g.tpl ?? "blank", gap: g.gap, fine: g.fine, tint: g.tint });
export const hasRows = (t?: Template) => t === "lined" || t === "cornell";
/** How far apart the lines can be, in millimetres, and the sizes people look for. */
export const GAPS = { rows: { min: 4, max: 20, quick: [6, 7, 8, 10, 12] }, squares: { min: 2, max: 20, quick: [3, 4, 5, 7, 10] } };
export const gapOf = (l: Pick<Look, "gap" | "fine"> & { tpl?: Template }) => l.gap ?? (hasRows(l.tpl) ? (l.fine ? 6 : 8) : l.fine ? 4 : 5);
const gapFields = (l: Look): { gap?: number; fine?: true } => (l.tpl === "blank" ? {} : { ...(l.gap ? { gap: l.gap } : {}), ...(gapOf(l) <= (hasRows(l.tpl) ? 6 : 4) ? { fine: true as const } : {}) });
export const TINTS = ["#ffffff", "#fdf6e6", "#fff9d6", "#1f2937"];
/** Paper that needs light ink. */
export const isDark = (c?: string) => !!c && lum(c) < 0.4;
export const lum = (c: string) => (parseInt(c.slice(1, 3), 16) * 0.299 + parseInt(c.slice(3, 5), 16) * 0.587 + parseInt(c.slice(5, 7), 16) * 0.114) / 255;
export const blankPage = (w = A4[0], h = A4[1], tpl: Template = "blank", look: Omit<Look, "tpl"> = {}): Page => ({ id: newId(), src: null, tpl, ...gapFields({ ...look, tpl }), ...(look.tint && look.tint !== TINTS[0] ? { tint: look.tint } : {}), w: round(w), h: round(h), rot: 0, objs: [] });
export const setLook = (d: Doc, ids: string[], l: Look): Doc => ({ ...d, pages: d.pages.map((p) => (p.src === null && ids.includes(p.id) ? { ...p, tpl: l.tpl, gap: undefined, fine: undefined, ...gapFields(l), tint: l.tint && l.tint !== TINTS[0] ? l.tint : undefined } : p)) });

/* ---------- geometry ---------- */
export type Rect = [x0: number, y0: number, x1: number, y1: number];
const rad = (d: number) => (d * Math.PI) / 180;
export function turn(x: number, y: number, cx: number, cy: number, deg: number): [number, number] {
  if (!deg) return [x, y];
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg)), dx = x - cx, dy = y - cy;
  return [cx + dx * c - dy * s, cy + dx * s + dy * c];
}
/** The corners of a box as it lies on the page. */
export function cornersOf(o: Pick<Box, "x" | "y" | "w" | "h" | "rot">): [number, number][] {
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  return ([[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]] as const).map(([x, y]) => turn(x, y, cx, cy, o.rot));
}
export function boxOf(o: Obj): Rect {
  const p: [number, number][] = [];
  let m = 0;
  if (o.k === "ink") { for (let i = 0; i < o.pts.length; i += 3) p.push([o.pts[i], o.pts[i + 1]]); m = o.w / 2; }
  else if (isLine(o)) { p.push([o.x, o.y], [o.x + o.w, o.y + o.h]); m = o.lw / 2 + (o.s === "line" ? 0 : o.lw * 2); }
  else { p.push(...cornersOf(o)); m = o.k === "shape" ? o.lw / 2 : 0; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return [x0 - m, y0 - m, x1 + m, y1 + m];
}
export function unionBox(list: Obj[]): Rect | null {
  if (!list.length) return null;
  return list.map(boxOf).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
}

/** Scale by `s` and turn by `deg` around (cx, cy), then move. Keeps every kind of mark editable. */
export interface Move { s?: number; deg?: number; cx?: number; cy?: number; dx?: number; dy?: number }
export function transform<T extends Obj>(o: T, m: Move): T {
  const s = m.s ?? 1, deg = m.deg ?? 0, cx = m.cx ?? 0, cy = m.cy ?? 0, dx = m.dx ?? 0, dy = m.dy ?? 0;
  const at = (x: number, y: number): [number, number] => { const [a, b] = turn(cx + (x - cx) * s, cy + (y - cy) * s, cx, cy, deg); return [round(a + dx), round(b + dy)]; };
  const q = o as Obj;
  if (q.k === "ink") {
    const pts = q.pts.slice();
    for (let i = 0; i < pts.length; i += 3) [pts[i], pts[i + 1]] = at(pts[i], pts[i + 1]);
    return { ...q, pts, w: round(q.w * s) } as Obj as T;
  }
  if (isLine(q)) { const [ax, ay] = at(q.x, q.y), [bx, by] = at(q.x + q.w, q.y + q.h); return { ...q, x: ax, y: ay, w: round(bx - ax), h: round(by - ay), lw: round(q.lw * s) } as Obj as T; }
  const [mx, my] = at(q.x + q.w / 2, q.y + q.h / 2), w = round(q.w * s), h = round(q.h * s);
  const box = { ...q, x: round(mx - w / 2), y: round(my - h / 2), w, h, rot: q.k === "note" ? 0 : ((q.rot + deg) % 360 + 360) % 360 };
  if (box.k === "shape") box.lw = round(box.lw * s);
  if (box.k === "text") box.fs = round(box.fs * s);
  return box as Obj as T;
}

/* ---------- finding what is under a point or inside a loop ---------- */
const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, k = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - k * dx, py - ay - k * dy);
};
/** The lines a shape is made of, as pieces on the page. */
function linesOf(o: Shape): number[][] {
  if (o.g) { const d = graph(o.g, o.w, o.h, 7), cx = o.x + o.w / 2, cy = o.y + o.h / 2; return pieces([...d.line, ...d.thin]).map(([ax, ay, bx, by]) => [...turn(o.x + ax, o.y + ay, cx, cy, o.rot), ...turn(o.x + bx, o.y + by, cx, cy, o.rot)]); }
  const p = outline(o); return p.slice(1).map((q, i) => [...p[i], ...q]);
}
/** The outline a shape is drawn along, as points. */
function outline(o: Shape): [number, number][] {
  if (isLine(o)) return [[o.x, o.y], [o.x + o.w, o.y + o.h]];
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2, p: [number, number][] = [];
  if (o.s === "ellipse") for (let i = 0; i <= 32; i++) p.push([cx + Math.cos((i / 16) * Math.PI) * (o.w / 2), cy + Math.sin((i / 16) * Math.PI) * (o.h / 2)]);
  else if (o.s === "tri") { const c = o.p ?? [0.5, 0, 1, 1, 0, 1]; for (let i = 0; i <= 6; i += 2) p.push([o.x + c[i % 6] * o.w, o.y + c[(i + 1) % 6] * o.h]); }
  else if (o.poly) for (let i = 0; i <= o.poly.length; i += 2) p.push([o.x + o.poly[i % o.poly.length] * o.w, o.y + o.poly[(i % o.poly.length) + 1] * o.h]);
  else if (o.s === "axes") p.push([o.x, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h]);
  else p.push([o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h], [o.x, o.y]);
  return p.map(([x, y]) => turn(x, y, cx, cy, o.rot));
}
/** Does a circle of radius `r` around the point touch this mark? */
export function hits(o: Obj, x: number, y: number, r: number): boolean {
  const b = boxOf(o);
  if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) return false;
  if (o.k === "ink") {
    const m = r + o.w / 2;
    for (let i = 0; i < o.pts.length; i += 3) { const j = Math.max(0, i - 3); if (segDist(x, y, o.pts[j], o.pts[j + 1], o.pts[i], o.pts[i + 1]) <= m) return true; }
    return false;
  }
  if (o.k === "shape" && !o.fill && !o.white) {
    const m = r + o.lw / 2;
    return linesOf(o).some(([ax, ay, bx, by]) => segDist(x, y, ax, ay, bx, by) <= m);
  }
  const [px, py] = turn(x, y, o.x + o.w / 2, o.y + o.h / 2, -o.rot);
  return px >= o.x - r && px <= o.x + o.w + r && py >= o.y - r && py <= o.y + o.h + r;
}
export const topAt = (list: Obj[], x: number, y: number, r: number) => { for (let i = list.length - 1; i >= 0; i--) if (hits(list[i], x, y, r)) return list[i]; return undefined; };

export function inside(loop: number[], x: number, y: number): boolean {
  let on = false;
  for (let i = 0, j = loop.length - 2; i < loop.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [loop[i], loop[i + 1], loop[j], loop[j + 1]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on;
  }
  return on;
}
/** What a hand-drawn loop catches: strokes with at least 60% of their points inside, and boxes whose middle is inside. */
export function lassoed(list: Obj[], loop: number[], /** Also what is only partly inside. */ partly = false): Obj[] {
  if (loop.length < 6) return [];
  return list.filter((o) => {
    if (partly) return touched(o, loop);
    if (o.k !== "ink" && !isLine(o)) return inside(loop, o.x + o.w / 2, o.y + o.h / 2);
    const p = o.k === "ink" ? o.pts.filter((_, i) => i % 3 < 2) : [o.x, o.y, o.x + o.w / 2, o.y + o.h / 2, o.x + o.w, o.y + o.h];
    let n = 0; for (let i = 0; i < p.length; i += 2) if (inside(loop, p[i], p[i + 1])) n++;
    return n / (p.length / 2) >= 0.6;
  });
}

const cross = (a: number[], b: number[]) => { const d = (p: number, q: number, r: number[]) => Math.sign((r[2] - r[0]) * (q - r[1]) - (r[3] - r[1]) * (p - r[0])); return d(a[0], a[1], b) !== d(a[2], a[3], b) && d(b[0], b[1], a) !== d(b[2], b[3], a); };
function touched(o: Obj, loop: number[]): boolean {
  const s: number[][] = [];
  if (o.k === "ink") for (let i = 0; i < o.pts.length; i += 3) s.push([...o.pts.slice(Math.max(0, i - 3), Math.max(0, i - 3) + 2), o.pts[i], o.pts[i + 1]]);
  else if (o.k === "shape" && !o.fill && !o.white) s.push(...linesOf(o));
  else { const c = cornersOf(o); s.push(...c.map((q, i) => [...q, ...c[(i + 1) % 4]])); }
  if (s.some(([ax, ay, bx, by]) => inside(loop, ax, ay) || inside(loop, bx, by))) return true;
  for (let i = 0, j = loop.length - 2; i < loop.length; j = i, i += 2) { const e = [loop[j], loop[j + 1], loop[i], loop[i + 1]]; if (s.some((q) => cross(q, e))) return true; }
  return false;
}

/** Rubs out along a circle: what is left of the stroke, as separate strokes. The same array when nothing was touched. */
export function rubInk(o: Ink, x: number, y: number, r: number): Ink[] {
  if (!hits(o, x, y, r)) return [o];
  // Long steps get points in between, so a straight line can be cut in its middle.
  const step = Math.max(0.8, r / 3), p: number[] = o.pts.slice(0, 3);
  for (let i = 3; i < o.pts.length; i += 3) {
    const [ax, ay, ap] = o.pts.slice(i - 3, i), [bx, by, bp] = o.pts.slice(i, i + 3), n = Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    for (let k = 1; k <= Math.max(1, n); k++) { const f = k / Math.max(1, n); p.push(round(ax + (bx - ax) * f), round(ay + (by - ay) * f), round(ap + (bp - ap) * f)); }
  }
  const parts: number[][] = [[]], m = r + o.w / 2;
  for (let i = 0; i < p.length; i += 3) if (Math.hypot(p[i] - x, p[i + 1] - y) <= m) { if (parts[parts.length - 1].length) parts.push([]); } else parts[parts.length - 1].push(p[i], p[i + 1], p[i + 2]);
  return parts.filter((q) => q.length >= 6).map((pts) => ({ ...o, id: newId(), pts }));
}

/** One touch of the eraser on a page. The same array when it met nothing. `hlOnly` leaves everything but the marker. */
export function erase(list: Obj[], x: number, y: number, r: number, how: { part: boolean; hlOnly: boolean }): Obj[] {
  let changed = false; const out: Obj[] = [];
  for (const o of list) {
    if (how.hlOnly && !(o.k === "ink" && o.pen === "hl")) out.push(o);
    else if (o.k === "ink" && how.part) { const parts = rubInk(o, x, y, r); if (parts.length !== 1 || parts[0] !== o) changed = true; out.push(...parts); }
    else if ((o.k === "ink" || o.k === "shape") && hits(o, x, y, r)) changed = true; else out.push(o);
  }
  return changed ? out : list;
}
/** Everything that was written or drawn by hand, or only the marker. Text, pictures, formulas and notes stay. */
export const wipe = (list: Obj[], hlOnly: boolean): Obj[] => { const l = list.filter((o) => (hlOnly ? !(o.k === "ink" && o.pen === "hl") : o.k !== "ink" && o.k !== "shape")); return l.length === list.length ? list : l; };
/** Another colour or thickness for all that was chosen. Pictures stay. */
export const restyle = (list: Obj[], st: { c?: string; w?: number }): Obj[] => list.map((o) => {
  if (o.k === "img") return o; const c = st.c ?? o.c;
  if (o.k === "ink") return { ...o, c, ...(st.w ? { w: o.pen === "hl" ? round(st.w * 8) : st.w } : {}) };
  if (o.k === "shape") return { ...o, c, ...(o.fill ? { fill: c } : {}), ...(st.w && !o.white ? { lw: st.w } : {}) };
  return { ...o, c };
});

/* ---------- pages ---------- */
const at = (d: Doc, id: string) => d.pages.findIndex((p) => p.id === id);
export const setObjs = (d: Doc, pageId: string, fn: (list: Obj[]) => Obj[]): Doc => {
  let changed = false;
  const pages = d.pages.map((p) => { if (p.id !== pageId) return p; const objs = fn(p.objs); if (objs === p.objs) return p; changed = true; return { ...p, objs }; });
  return changed ? { ...d, pages } : d;
};
/** `i`: where the new page will stand. */
export const insertPage = (d: Doc, i: number, p: Page): Doc => ({ ...d, pages: [...d.pages.slice(0, i), p, ...d.pages.slice(i)] });
export const removePage = (d: Doc, id: string): Doc => (d.pages.length < 2 ? d : { ...d, pages: d.pages.filter((p) => p.id !== id) });
export function movePage(d: Doc, id: string, to: number): Doc {
  const i = at(d, id); to = Math.max(0, Math.min(d.pages.length - 1, to));
  if (i < 0 || i === to) return d;
  const pages = [...d.pages]; pages.splice(to, 0, ...pages.splice(i, 1));
  return { ...d, pages };
}
export function copyPage(d: Doc, id: string): Doc {
  const i = at(d, id); if (i < 0) return d;
  const p = d.pages[i];
  return insertPage(d, i + 1, { ...p, id: newId(), mark: undefined, objs: p.objs.map((o) => ({ ...o, id: newId() })) });
}
/** A quarter turn clockwise. The marks turn with the page, so each stays on its spot. */
export const rotatePage = (d: Doc, id: string): Doc => ({ ...d, pages: d.pages.map((p) => {
  if (p.id !== id) return p;
  // Around the origin a point (x, y) goes to (-y, x); moving by the height brings it back onto the page.
  return { ...p, w: p.h, h: p.w, rot: (p.rot + 90) % 360, objs: p.objs.map((o) => {
    if (o.k !== "note") return transform(o, { deg: 90, dx: p.h });
    const cx = p.h - (o.y + o.h / 2), cy = o.x + o.w / 2; // a sticky note stays upright
    return { ...o, x: round(cx - o.w / 2), y: round(cy - o.h / 2) };
  }) };
}) });
export const toggleMark = (d: Doc, id: string): Doc => ({ ...d, pages: d.pages.map((p) => (p.id === id ? { ...p, mark: !p.mark || undefined } : p)) });
export const edited = (d: Doc) => d.pages.some((p) => p.objs.length || p.src === null || p.rot || p.mark);
/** Copies with ids of their own, moved a little so they don't hide what they came from. */
export const cloneObjs = (list: Obj[], by = 12): Obj[] => list.map((o) => ({ ...transform(o, { dx: by, dy: by }), id: newId() }));

/* ---------- history ---------- */
export const HISTORY = 200;
export interface History { doc: Doc; undo: Doc[]; redo: Doc[] }
export const commit = (h: History, doc: Doc): History => (doc === h.doc ? h : { doc, undo: [...h.undo.slice(1 - HISTORY), h.doc], redo: [] });
export const undo = (h: History): History => (h.undo.length ? { doc: h.undo[h.undo.length - 1], undo: h.undo.slice(0, -1), redo: [...h.redo, h.doc] } : h);
export const redo = (h: History): History => (h.redo.length ? { doc: h.redo[h.redo.length - 1], undo: [...h.undo, h.doc], redo: h.redo.slice(0, -1) } : h);

/** Marks read from a file: anything that is not of the right shape is left out, so a strange file can't break the screen. */
export function cleanDoc(raw: unknown): Doc | null {
  const d = raw as Doc | null, num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e6, str = (s: unknown): s is string => typeof s === "string";
  const color = (s: unknown) => str(s) && /^#[0-9a-f]{6}$/i.test(s);
  if (d?.v !== 1 || !Array.isArray(d.pages) || !d.pages.length) return null;
  const obj = (o: Obj): boolean => {
    if (!o || !str(o.id)) return false;
    if (o.k === "ink") return ["ball", "fountain", "pencil", "hl", "white"].includes(o.pen) && Array.isArray(o.pts) && o.pts.length >= 3 && o.pts.length % 3 === 0 && o.pts.every(num) && color(o.c) && num(o.w) && [o.a, o.sh].every((v) => v === undefined || (num(v) && v >= 0 && v <= 1));
    if (![o.x, o.y, o.w, o.h, o.rot].every(num)) return false;
    if (o.k === "shape") return ["line", "arrow", "double", "rect", "ellipse", "tri", "axes"].includes(o.s) && color(o.c) && num(o.lw) && (o.fill === undefined || color(o.fill)) && (o.p === undefined || (Array.isArray(o.p) && o.p.length === 6 && o.p.every(num))) && (o.g === undefined || (o.s === "axes" && GRAPHS.includes(o.g))) && (o.poly === undefined || (Array.isArray(o.poly) && o.poly.length >= 6 && o.poly.length <= 24 && o.poly.length % 2 === 0 && o.poly.every(num)));
    if (o.k === "text") return str(o.text) && num(o.fs) && o.fs > 0 && color(o.c) && (o.bg === undefined || color(o.bg));
    if (o.k === "math") return str(o.tex) && color(o.c);
    if (o.k === "img") return str(o.a) && (o.crop === undefined || (Array.isArray(o.crop) && o.crop.length === 4 && o.crop.every(num)));
    return o.k === "note" && str(o.text) && color(o.c);
  };
  const pages: Page[] = [];
  for (const p of d.pages) {
    if (!p || !num(p.w) || !num(p.h) || p.w <= 0 || p.h <= 0 || !(p.src === null || (Number.isInteger(p.src) && p.src >= 0)) || !Array.isArray(p.objs)) return null;
    pages.push({ id: str(p.id) ? p.id : newId(), src: p.src, ...(p.src === null ? { tpl: TEMPLATES.includes(p.tpl!) ? p.tpl : "blank", ...(p.fine === true ? { fine: true } : {}), ...(num(p.gap) && p.gap >= 2 && p.gap <= 20 ? { gap: p.gap } : {}), ...(color(p.tint) ? { tint: p.tint } : {}) } : {}), w: p.w, h: p.h, rot: [0, 90, 180, 270].includes(p.rot) ? p.rot : 0, ...(p.mark ? { mark: true } : {}), objs: p.objs.filter(obj) });
  }
  return { v: 1, pages };
}

/* ---------- on dark paper ---------- */
/** The same mark as it is drawn on dark paper: dark ink turns light, the marker glows instead of darkening. Nothing is changed in the file. */
export function onDark<T extends Obj>(o: T): T {
  if (o.k === "img" || o.k === "note" || (o.k === "shape" && o.white) || (o.k === "ink" && o.pen === "white") || (o.k === "text" && o.bg)) return o;
  let n = shaded.get(o); if (!n) { const c = light(o.c); n = { ...o, c, ...(o.k === "ink" ? { dark: true } : o.k === "shape" && o.fill ? { fill: light(o.fill) } : {}) } as Obj; shaded.set(o, n); } return n as T;
}
const shaded = new WeakMap<Obj, Obj>();
export const light = (c: string) => { const l = lum(c); if (l > 0.5) return c; const k = l < 0.12 ? 0.92 : 0.45; return "#" + [1, 3, 5].map((i) => { const v = parseInt(c.slice(i, i + 2), 16); return Math.round(v + (255 - v) * k).toString(16).padStart(2, "0"); }).join(""); };
