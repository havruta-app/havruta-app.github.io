/**
 * The infinite whiteboard: a set of elements (strokes, shapes, text, sticky notes, images) in world
 * coordinates, shared over the room's data channels. Pure functions, so every device reaches the same
 * board whatever order the messages arrive in:
 *  - each element is kept by id, and the newest version (by `up`) wins;
 *  - a delete leaves a tombstone with its time, so an older version arriving late stays deleted,
 *    while a newer one (an undo of the delete) brings it back;
 *  - a clear removes everything created before it.
 * Who made an element (`by`) never changes after it is created; `ed` is the last person who changed it.
 */
import type { Stroke } from "./board";

export type Kind = "stroke" | "rect" | "ellipse" | "diamond" | "line" | "arrow" | "frame" | "text" | "sticky" | "image";
export const KINDS: Kind[] = ["stroke", "rect", "ellipse", "diamond", "line", "arrow", "frame", "text", "sticky", "image"];
export interface Author { id: string; name: string; color: string }
export interface El {
  id: string;
  kind: Kind;
  /** Box. For lines and arrows: start point (x, y) and offset to the end (w, h), which may be negative. */
  x: number; y: number; w: number; h: number;
  /** Stroke points relative to (x, y), flattened [x0, y0, x1, y1, …]. */
  pts?: number[];
  /** Index into INK (and STICKY for sticky notes); ERASE draws with the paper color (old eraser strokes). */
  c: number;
  sw: number;
  hl?: boolean;
  fill?: boolean;
  text?: string;
  fs?: number;
  src?: string;
  z: number;
  by: Author;
  at: number;
  up: number;
  ed?: string;
  /** Lines and arrows: what each end holds on to (item id, place on its box 0..1), see boardTools.ts. */
  from?: [string, number, number]; to?: [string, number, number];
  /** Text that is a formula (LaTeX, see mathBox.ts). */
  tex?: boolean;
  /** A page to write on: not picked, moved or erased until it is unlocked. */
  lock?: boolean;
}
export interface Canvas { els: Record<string, El>; clearedAt: number; dead: Record<string, number> }
export interface Cam { x: number; y: number; z: number }
export interface Box { x0: number; y0: number; x1: number; y1: number }

export const INK = ["#1e293b", "#dc2626", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#db2777", "#0891b2"] as const;
export const INK_DARK0 = "#e5e7eb";
export const STICKY = ["#fef3c7", "#fee2e2", "#dbeafe", "#dcfce7", "#ffedd5", "#ede9fe", "#fce7f3", "#cffafe"] as const;
export const ERASE = -1;
export const PAPER = { light: "#fdfdfb", dark: "#1f2430" } as const;
export const AUTHOR_COLORS = ["#0d9488", "#7c3aed", "#db2777", "#ea580c", "#2563eb", "#65a30d", "#c026d3", "#0891b2", "#b45309", "#4f46e5"];
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 5;
export const MAX_ELS = 4000;
export const MAX_PTS = 3000; // numbers, so 1500 points
export const MAX_TEXT = 4000;
export const MAX_IMAGE = 240_000; // data URL characters; keeps one element inside a data channel message
const LIM = 1_000_000;

export const emptyCanvas = (): Canvas => ({ els: {}, clearedAt: 0, dead: {} });

export function authorColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AUTHOR_COLORS[h % AUTHOR_COLORS.length];
}

const num = (v: unknown, lo: number, hi: number, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Accept an element from the network only in the expected shape and size. */
export function cleanEl(x: unknown): El | null {
  const e = x as El;
  if (!e || typeof e !== "object" || typeof e.id !== "string" || !e.id || e.id.length > 64 || !KINDS.includes(e.kind)) return null;
  const at = Number(e.at), up = Number(e.up);
  if (!Number.isFinite(at) || !Number.isFinite(up) || up < at) return null;
  const line = e.kind === "line" || e.kind === "arrow";
  const out: El = {
    id: e.id, kind: e.kind,
    x: num(e.x, -LIM, LIM), y: num(e.y, -LIM, LIM),
    w: line ? num(e.w, -100_000, 100_000) : num(e.w, 0, 100_000), h: line ? num(e.h, -100_000, 100_000) : num(e.h, 0, 100_000),
    c: Number.isInteger(e.c) && (e.c === ERASE || (e.c >= 0 && e.c < INK.length)) ? e.c : 0,
    sw: num(e.sw, 1, 60, 3), z: num(e.z, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, at), at, up,
    by: { id: str(e.by?.id, 64), name: str(e.by?.name, 40), color: /^#[0-9a-f]{6}$/i.test(String(e.by?.color)) ? e.by.color : "#64748b" },
  };
  if (e.ed) out.ed = str(e.ed, 40);
  if (e.lock === true) out.lock = true;
  if (line) for (const k of ["from", "to"] as const) { const h = e[k]; if (Array.isArray(h) && typeof h[0] === "string" && h[0] && h[0].length <= 64) out[k] = [h[0], num(h[1], 0, 1), num(h[2], 0, 1)]; }
  if (e.kind === "text" && e.tex === true) out.tex = true;
  if (e.hl) out.hl = true;
  if (e.fill) out.fill = true;
  if (e.kind === "stroke") {
    if (!Array.isArray(e.pts) || e.pts.length < 2 || e.pts.length % 2 || e.pts.length > MAX_PTS) return null;
    const pts = e.pts.map(Number);
    if (pts.some((n) => !Number.isFinite(n))) return null;
    out.pts = pts.map((n) => Math.round(n * 10) / 10);
  }
  if (e.kind === "text" || e.kind === "sticky" || e.kind === "frame") { out.text = str(e.text, MAX_TEXT); out.fs = num(e.fs, 8, 200, 20); }
  if (e.kind === "image") {
    if (typeof e.src !== "string" || e.src.length > MAX_IMAGE || !/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(e.src)) return null;
    out.src = e.src;
  }
  return out;
}

/** Same version? Ties break on the editor's name, so both sides pick the same one. */
const newer = (a: El, b: El) => a.up > b.up || (a.up === b.up && (a.ed ?? a.by.id) > (b.ed ?? b.by.id));

export function upsert(cv: Canvas, el: El): Canvas {
  if (el.at < cv.clearedAt) return cv;
  const dead = cv.dead[el.id];
  if (dead !== undefined && dead >= el.up) return cv;
  const cur = cv.els[el.id];
  if (cur && !newer(el, cur)) return cv;
  if (!cur && Object.keys(cv.els).length >= MAX_ELS) return cv;
  const next: El = cur ? { ...el, by: cur.by, at: cur.at } : el;
  const deadOut = dead === undefined ? cv.dead : (({ [el.id]: _, ...rest }) => rest)(cv.dead);
  return { ...cv, els: { ...cv.els, [el.id]: next }, dead: deadOut };
}

export function remove(cv: Canvas, id: string, ts: number): Canvas {
  const cur = cv.els[id];
  if (cur && cur.up > ts) return cv; // edited after this delete was made
  if ((cv.dead[id] ?? -Infinity) >= ts && !cur) return cv;
  const { [id]: _, ...els } = cv.els;
  let dead = { ...cv.dead, [id]: Math.max(ts, cv.dead[id] ?? -Infinity) };
  const keys = Object.keys(dead);
  if (keys.length > 3000) dead = Object.fromEntries(keys.sort((a, b) => dead[b] - dead[a]).slice(0, 2000).map((k) => [k, dead[k]]));
  return { ...cv, els: cur ? els : cv.els, dead };
}

export function clearCanvas(cv: Canvas, ts: number): Canvas {
  if (ts <= cv.clearedAt) return cv;
  return { ...cv, clearedAt: ts, els: Object.fromEntries(Object.entries(cv.els).filter(([, e]) => e.at >= ts)) };
}

export interface Snapshot { els?: unknown[]; clearedAt?: unknown; dead?: unknown[] }
export function mergeCanvas(cv: Canvas, snap: Snapshot): Canvas {
  let out = typeof snap.clearedAt === "number" ? clearCanvas(cv, snap.clearedAt) : cv;
  for (const d of (snap.dead ?? []).slice(-3000)) {
    if (Array.isArray(d) && typeof d[0] === "string" && typeof d[1] === "number") out = remove(out, d[0].slice(0, 64), d[1]);
  }
  for (const raw of (snap.els ?? []).slice(0, MAX_ELS)) { const e = cleanEl(raw); if (e) out = upsert(out, e); }
  return out;
}

/** Split the board into messages small enough for a data channel. */
export function snapshotParts(cv: Canvas, maxChars = 150_000): Snapshot[] {
  const parts: Snapshot[] = [];
  let cur: El[] = [], size = 0;
  for (const e of sorted(cv)) {
    const n = JSON.stringify(e).length;
    if (cur.length && size + n > maxChars) { parts.push({ els: cur }); cur = []; size = 0; }
    cur.push(e); size += n;
  }
  if (cur.length || !parts.length) parts.push({ els: cur });
  parts[0] = { ...parts[0], clearedAt: cv.clearedAt, dead: Object.entries(cv.dead) };
  return parts;
}

/** An old-version stroke (fixed 1600×1000 board) as an element. */
export function fromStroke(s: Stroke): El {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < s.pts.length; i += 2) { x0 = Math.min(x0, s.pts[i]); x1 = Math.max(x1, s.pts[i]); y0 = Math.min(y0, s.pts[i + 1]); y1 = Math.max(y1, s.pts[i + 1]); }
  const eraser = s.c >= 5;
  return {
    id: s.id, kind: "stroke", x: x0, y: y0, w: x1 - x0, h: y1 - y0, pts: s.pts.map((v, i) => v - (i % 2 ? y0 : x0)),
    c: eraser ? ERASE : s.c, sw: s.w * (eraser ? 3 : 1), hl: s.marker && !eraser ? true : undefined, z: s.ts,
    by: { id: "", name: "", color: "#64748b" }, at: s.ts, up: s.ts,
  };
}

export const sorted = (cv: Canvas) => Object.values(cv.els).sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
export const topZ = (cv: Canvas) => Object.values(cv.els).reduce((m, e) => Math.max(m, e.z), 0);
export const bottomZ = (cv: Canvas) => Object.values(cv.els).reduce((m, e) => Math.min(m, e.z), 0);

// ---------- geometry ----------

export function bounds(e: El): Box {
  const pad = e.kind === "stroke" ? (e.hl ? e.sw * 1.5 : e.sw / 2) : e.kind === "line" || e.kind === "arrow" ? e.sw * 2 : 0;
  const x0 = Math.min(e.x, e.x + e.w), x1 = Math.max(e.x, e.x + e.w), y0 = Math.min(e.y, e.y + e.h), y1 = Math.max(e.y, e.y + e.h);
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}

export function union(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  return boxes.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
}
export const intersects = (a: Box, b: Box) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
export const normBox = (ax: number, ay: number, bx: number, by: number): Box => ({ x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) });

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Is world point (px, py) on the element? `tol` is in world units. */
export function hit(e: El, px: number, py: number, tol: number): boolean {
  const b = bounds(e);
  if (px < b.x0 - tol || px > b.x1 + tol || py < b.y0 - tol || py > b.y1 + tol) return false;
  const r = tol + e.sw / 2;
  switch (e.kind) {
    case "stroke": {
      const p = e.pts ?? [];
      const rr = tol + (e.hl ? e.sw * 1.5 : e.sw / 2);
      if (p.length === 2) return Math.hypot(px - e.x - p[0], py - e.y - p[1]) <= rr;
      for (let i = 2; i < p.length; i += 2) if (segDist(px, py, e.x + p[i - 2], e.y + p[i - 1], e.x + p[i], e.y + p[i + 1]) <= rr) return true;
      return false;
    }
    case "line": case "arrow": return segDist(px, py, e.x, e.y, e.x + e.w, e.y + e.h) <= r;
    case "ellipse": {
      const rx = e.w / 2, ry = e.h / 2, cx = e.x + rx, cy = e.y + ry;
      if (!rx || !ry) return false;
      const d = Math.hypot((px - cx) / rx, (py - cy) / ry);
      return e.fill ? d <= 1 + tol / Math.min(rx, ry) : Math.abs(d - 1) * Math.min(rx, ry) <= r;
    }
    case "diamond": {
      const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
      const pts = [cx, e.y, e.x + e.w, cy, cx, e.y + e.h, e.x, cy];
      const inside = e.w && e.h ? Math.abs(px - cx) / (e.w / 2) + Math.abs(py - cy) / (e.h / 2) <= 1 : false;
      if (e.fill && inside) return true;
      for (let i = 0; i < 8; i += 2) if (segDist(px, py, pts[i], pts[i + 1], pts[(i + 2) % 8], pts[(i + 3) % 8]) <= r) return true;
      return false;
    }
    case "rect": case "frame": {
      if (e.fill) return true;
      const inX = px >= e.x - r && px <= e.x + e.w + r, inY = py >= e.y - r && py <= e.y + e.h + r;
      const nearV = Math.abs(px - e.x) <= r || Math.abs(px - e.x - e.w) <= r;
      const nearH = Math.abs(py - e.y) <= r || Math.abs(py - e.y - e.h) <= r;
      // A frame can also be grabbed by its title, above the top edge.
      if (e.kind === "frame" && px >= e.x && px <= e.x + Math.max(e.w, 120) && py <= e.y && py >= e.y - (e.fs ?? 16) * 1.6) return true;
      return (nearV && inY) || (nearH && inX);
    }
    default: return true; // text, sticky, image: anywhere inside the box
  }
}

/** Topmost element under the point, or undefined. */
export function topAt(list: El[], px: number, py: number, tol: number): El | undefined {
  for (let i = list.length - 1; i >= 0; i--) if (!list[i].lock && hit(list[i], px, py, tol)) return list[i];
  return undefined;
}

export const moved = (e: El, dx: number, dy: number): El => ({ ...e, x: e.x + dx, y: e.y + dy });

/** Fit the element into a new box (x0..x1, y0..y1), scaling stroke points. Lines keep their direction. */
export function resized(e: El, b: Box): El {
  const w = Math.max(1, b.x1 - b.x0), h = Math.max(1, b.y1 - b.y0);
  if (e.kind === "line" || e.kind === "arrow") {
    const flipX = e.w < 0, flipY = e.h < 0;
    return { ...e, x: flipX ? b.x1 : b.x0, y: flipY ? b.y1 : b.y0, w: flipX ? -w : w, h: flipY ? -h : h };
  }
  if (e.kind === "stroke" && e.pts) {
    const sx = e.w ? w / e.w : 1, sy = e.h ? h / e.h : 1;
    return { ...e, x: b.x0, y: b.y0, w: e.w ? w : 0, h: e.h ? h : 0, pts: e.pts.map((v, i) => Math.round(v * (i % 2 ? sy : sx) * 10) / 10) };
  }
  return { ...e, x: b.x0, y: b.y0, w, h };
}

/** Shift held: squares and circles, and lines snapped to 45°. */
export function constrain(kind: Kind, dx: number, dy: number): [number, number] {
  if (kind === "line" || kind === "arrow") {
    const len = Math.hypot(dx, dy), a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    return [Math.round(Math.cos(a) * len * 100) / 100, Math.round(Math.sin(a) * len * 100) / 100];
  }
  const s = Math.max(Math.abs(dx), Math.abs(dy));
  return [Math.sign(dx || 1) * s, Math.sign(dy || 1) * s];
}

/** Drop points closer than `min` (world units) to the last kept one. */
export function thinPts(pts: number[], min: number): number[] {
  if (pts.length <= 4) return pts;
  const out = [pts[0], pts[1]];
  for (let i = 2; i < pts.length - 2; i += 2) if (Math.hypot(pts[i] - out[out.length - 2], pts[i + 1] - out[out.length - 1]) >= min) out.push(pts[i], pts[i + 1]);
  out.push(pts[pts.length - 2], pts[pts.length - 1]);
  return out.length > MAX_PTS ? thinPts(out, min * 2) : out;
}

/** World points to a stroke element (box + relative points). */
export function strokeFrom(world: number[], base: Omit<El, "kind" | "x" | "y" | "w" | "h" | "pts">): El {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < world.length; i += 2) { x0 = Math.min(x0, world[i]); x1 = Math.max(x1, world[i]); y0 = Math.min(y0, world[i + 1]); y1 = Math.max(y1, world[i + 1]); }
  return { ...base, kind: "stroke", x: x0, y: y0, w: x1 - x0, h: y1 - y0, pts: world.map((v, i) => Math.round((v - (i % 2 ? y0 : x0)) * 10) / 10) };
}

// ---------- camera ----------

export const toScreen = (cam: Cam, wx: number, wy: number): [number, number] => [(wx - cam.x) * cam.z, (wy - cam.y) * cam.z];
export const toWorld = (cam: Cam, sx: number, sy: number): [number, number] => [sx / cam.z + cam.x, sy / cam.z + cam.y];
export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** Zoom by `factor`, keeping the world point under screen point (sx, sy) in place. */
export function zoomAt(cam: Cam, factor: number, sx: number, sy: number): Cam {
  const z = clampZoom(cam.z * factor);
  const [wx, wy] = toWorld(cam, sx, sy);
  return { z, x: wx - sx / z, y: wy - sy / z };
}

/** Camera showing the whole box in a vw×vh view, never zooming in past 100%. */
export function fitCam(b: Box | null, vw: number, vh: number, pad = 40): Cam {
  if (!b) return { x: -vw / 2, y: -vh / 2, z: 1 };
  const bw = Math.max(1, b.x1 - b.x0), bh = Math.max(1, b.y1 - b.y0);
  const z = clampZoom(Math.min(1, (vw - pad * 2) / bw, (vh - pad * 2) / bh));
  return { z, x: (b.x0 + b.x1) / 2 - vw / 2 / z, y: (b.y0 + b.y1) / 2 - vh / 2 / z };
}
export const viewBox = (cam: Cam, vw: number, vh: number): Box => ({ x0: cam.x, y0: cam.y, x1: cam.x + vw / cam.z, y1: cam.y + vh / cam.z });

// ---------- text ----------

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const LTR = /[A-Za-z\u00c0-\u024f]/;
/** Direction of the first strong character, like dir="auto". */
export function textDir(s: string): "rtl" | "ltr" {
  for (const ch of s) { if (RTL.test(ch)) return "rtl"; if (LTR.test(ch)) return "ltr"; }
  return "ltr";
}

/** Break text into lines no wider than `maxW`, using `measure` for width. */
export function wrapText(text: string, maxW: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    if (!para) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line && measure(next.trimEnd()) > maxW) { out.push(line.trimEnd()); line = word.trimStart(); }
      else line = next;
      while (measure(line.trimEnd()) > maxW && line.trimEnd().length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && measure(line.slice(0, cut)) > maxW) cut--;
        out.push(line.slice(0, cut)); line = line.slice(cut);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

// ---------- authors ----------

export interface AuthorStat extends Author { count: number }
export function authors(cv: Canvas): AuthorStat[] {
  const m = new Map<string, AuthorStat>();
  for (const e of Object.values(cv.els)) {
    const k = e.by.id || "?";
    const a = m.get(k) ?? { ...e.by, id: k, count: 0 };
    a.count++;
    m.set(k, a);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

// ---------- export ----------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The board as an SVG document (light paper). Text wraps by an estimated character width. */
export function toSVG(list: El[], b: Box, pad = 24, math?: (src: string, x: number, y: number, fs: number, color: string) => string): string {
  const W = Math.ceil(b.x1 - b.x0 + pad * 2), H = Math.ceil(b.y1 - b.y0 + pad * 2);
  const ox = pad - b.x0, oy = pad - b.y0;
  const ink = (c: number) => (c === ERASE ? PAPER.light : INK[c] ?? INK[0]);
  const parts: string[] = [`<rect width="${W}" height="${H}" fill="${PAPER.light}"/>`];
  const textLines = (e: El, x: number, y: number, maxW: number, color: string) => {
    const fs = e.fs ?? 20, dir = textDir(e.text ?? "");
    const lines = wrapText(e.text ?? "", maxW, (s) => s.length * fs * 0.55);
    const ax = dir === "rtl" ? x + maxW : x;
    return lines.map((l, i) => `<text x="${ax.toFixed(1)}" y="${(y + fs * (i + 1) * 1.25 - fs * 0.25).toFixed(1)}" font-family="system-ui, sans-serif" font-size="${fs}" fill="${color}" direction="${dir}" text-anchor="start" xml:space="preserve">${esc(l)}</text>`).join("");
  };
  for (const e of list) {
    const x = e.x + ox, y = e.y + oy, c = ink(e.c), sw = e.sw;
    const fill = e.fill ? `${c}26` : "none";
    switch (e.kind) {
      case "stroke": {
        const p = e.pts ?? [];
        const d = p.length === 2 ? `M${x + p[0]} ${y + p[1]}l0.1 0` : p.reduce((s, v, i) => (i % 2 ? s : `${s}${i ? "L" : "M"}${(x + v).toFixed(1)} ${(y + p[i + 1]).toFixed(1)}`), "");
        parts.push(`<path d="${d}" fill="none" stroke="${c}" stroke-width="${e.hl ? sw * 3 : sw}" stroke-linecap="round" stroke-linejoin="round"${e.hl ? ' stroke-opacity="0.35"' : ""}/>`);
        break;
      }
      case "rect": parts.push(`<rect x="${x}" y="${y}" width="${e.w}" height="${e.h}" rx="4" fill="${fill}" stroke="${c}" stroke-width="${sw}"/>`); break;
      case "frame":
        parts.push(`<rect x="${x}" y="${y}" width="${e.w}" height="${e.h}" rx="8" fill="${c}0d" stroke="${c}" stroke-width="${Math.max(1, sw / 2)}" stroke-dasharray="8 6"/>`);
        if (e.text) parts.push(`<text x="${x}" y="${y - 8}" font-family="system-ui, sans-serif" font-size="${e.fs ?? 16}" font-weight="600" fill="${c}">${esc(e.text)}</text>`);
        break;
      case "ellipse": parts.push(`<ellipse cx="${x + e.w / 2}" cy="${y + e.h / 2}" rx="${e.w / 2}" ry="${e.h / 2}" fill="${fill}" stroke="${c}" stroke-width="${sw}"/>`); break;
      case "diamond": parts.push(`<polygon points="${x + e.w / 2},${y} ${x + e.w},${y + e.h / 2} ${x + e.w / 2},${y + e.h} ${x},${y + e.h / 2}" fill="${fill}" stroke="${c}" stroke-width="${sw}" stroke-linejoin="round"/>`); break;
      case "line": case "arrow": {
        parts.push(`<line x1="${x}" y1="${y}" x2="${x + e.w}" y2="${y + e.h}" stroke="${c}" stroke-width="${sw}" stroke-linecap="round"/>`);
        if (e.kind === "arrow") {
          const a = Math.atan2(e.h, e.w), L = Math.max(10, sw * 4), ex = x + e.w, ey = y + e.h;
          parts.push(`<polyline points="${ex - L * Math.cos(a - 0.45)},${ey - L * Math.sin(a - 0.45)} ${ex},${ey} ${ex - L * Math.cos(a + 0.45)},${ey - L * Math.sin(a + 0.45)}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`);
        }
        break;
      }
      case "text": if (e.tex && math) { parts.push(math(e.text ?? "", x, y, e.fs ?? 20, c)); break; }
        parts.push(textLines(e, x, y, Math.max(40, e.w), c)); break;
      case "sticky":
        parts.push(`<rect x="${x}" y="${y}" width="${e.w}" height="${e.h}" rx="6" fill="${STICKY[e.c] ?? STICKY[0]}"/>`);
        parts.push(textLines(e, x + 12, y + 10, Math.max(20, e.w - 24), "#1f2937"));
        break;
      case "image": parts.push(`<image href="${e.src}" x="${x}" y="${y}" width="${e.w}" height="${e.h}" preserveAspectRatio="none"/>`); break;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

export function hhmm(ts: number, lang: string) {
  return new Date(ts).toLocaleTimeString(lang === "he" ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit" });
}
