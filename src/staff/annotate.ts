/**
 * Marks on a student's page: pen, highlighter, text comments and stamps.
 * Every position is a share of the page (0..1), so a mark stays on its spot at any zoom and in the exported PDF.
 * They live in memory only, together with the files (see submissionCache), and are gone when grading ends.
 */
import { useSyncExternalStore } from "react";

export const INKS = ["#DC2626", "#2563EB", "#16A34A", "#0F172A"] as const;
export const MARKERS = ["#FDE047", "#86EFAC", "#F9A8D4"] as const;
/** Line widths as a share of the page's width. */
export const PEN_W = [0.0026, 0.0048, 0.009] as const;
export const HL_W = 0.026;
export const STAMPS = ["✓", "✗", "?", "-2", "-5"] as const;
/** Text and stamp height as a share of the page's width. */
export const TEXT_H = 0.024;
export const STAMP_H = 0.045;

export interface Ink { id: string; k: "ink"; pts: number[]; c: string; w: number; hl?: boolean }
/** `ded`: the common deduction this comment stands for; the grade follows it (see useDedMarks). */
export interface Note { id: string; k: "text"; x: number; y: number; text: string; c: string; ded?: string }
export interface Stamp { id: string; k: "stamp"; x: number; y: number; s: string; c: string }
export type Mark = Ink | Note | Stamp;
export type Pages = Record<number, Mark[]>;
export interface Doc { pages: Pages; undo: Pages[]; redo: Pages[] }

export const markId = () => Math.random().toString(36).slice(2, 10);
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** A point inside the page's box on screen (after the reader turned it by `rot`), as a share of the upright page. */
export function toPage(px: number, py: number, w: number, h: number, rot = 0): [number, number] {
  const u = w ? px / w : 0, v = h ? py / h : 0;
  const [x, y] = rot === 90 ? [v, 1 - u] : rot === 180 ? [1 - u, 1 - v] : rot === 270 ? [1 - v, u] : [u, v];
  return [round(clamp(x)), round(clamp(y))];
}
/** The way back: where a page position is drawn. */
export function toBox(x: number, y: number, w: number, h: number, rot = 0): [number, number] {
  const [u, v] = rot === 90 ? [1 - y, x] : rot === 180 ? [1 - x, 1 - y] : rot === 270 ? [y, 1 - x] : [x, y];
  return [u * w, v * h];
}

export const isPoints = (s: string) => /^-\d+(?:\.\d+)?$/.test(s);
/** "-X" typed by hand: a minus and a number up to 100, or nothing. */
export function pointsStamp(raw: string): string | null {
  const m = raw.trim().replace(/[−–]/g, "-").match(/^-?\s*(\d{1,3}(?:[.,]\d{1,2})?)$/);
  const n = m ? Number(m[1].replace(",", ".")) : 0;
  return n > 0 && n <= 100 ? `-${n}` : null;
}
/** Points taken off with stamps in the whole file. */
export const stampedPoints = (p: Pages) => Math.round(Object.values(p).flat().reduce((s, m) => s + (m.k === "stamp" && isPoints(m.s) ? -Number(m.s) : 0), 0) * 100) / 100;

/** The rough box of a mark, in page shares. `ratio` is page width / height (heights are given in widths). */
export function markBox(m: Mark, ratio: number): [number, number, number, number] {
  if (m.k === "ink") {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (let i = 0; i < m.pts.length; i += 2) { x0 = Math.min(x0, m.pts[i]); x1 = Math.max(x1, m.pts[i]); y0 = Math.min(y0, m.pts[i + 1]); y1 = Math.max(y1, m.pts[i + 1]); }
    return [x0 - m.w / 2, y0 - (m.w / 2) * ratio, x1 + m.w / 2, y1 + (m.w / 2) * ratio];
  }
  if (m.k === "stamp") { const w = STAMP_H * (isPoints(m.s) ? 0.62 * m.s.length + 0.5 : 1) / 2, h = (STAMP_H / 2) * ratio; return [m.x - w, m.y - h, m.x + w, m.y + h]; }
  return [m.x, m.y, m.x + noteWidth(m.text), m.y + (m.text.split("\n").length * 1.3 + 0.5) * TEXT_H * ratio];
}

/** The top mark near a point; `tol` in page widths. */
export function hitMark(list: Mark[], x: number, y: number, ratio: number, tol = 0.01): Mark | undefined {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m.k === "ink") {
      const r = m.w / 2 + tol;
      for (let j = 0; j < m.pts.length; j += 2) {
        const ax = m.pts[Math.max(0, j - 2)], ay = m.pts[Math.max(1, j - 1)] / ratio, bx = m.pts[j], by = m.pts[j + 1] / ratio, py = y / ratio;
        const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy, k = len ? Math.min(1, Math.max(0, ((x - ax) * dx + (py - ay) * dy) / len)) : 0;
        if (Math.hypot(x - ax - k * dx, py - ay - k * dy) <= r) return m;
      }
    } else { const [x0, y0, x1, y1] = markBox(m, ratio); if (x >= x0 - tol && x <= x1 + tol && y >= y0 - tol * ratio && y <= y1 + tol * ratio) return m; }
  }
  return undefined;
}

/* ---------- editing, with undo ---------- */
const HISTORY = 100;
export const emptyDoc = (): Doc => ({ pages: {}, undo: [], redo: [] });
const step = (d: Doc, pages: Pages): Doc => ({ pages, undo: [...d.undo.slice(1 - HISTORY), d.pages], redo: [] });
const setPage = (p: Pages, n: number, list: Mark[]): Pages => { const next = { ...p }; if (list.length) next[n] = list; else delete next[n]; return next; };
/** Adds a mark, or replaces the one with the same id. */
export const putMark = (d: Doc, n: number, m: Mark): Doc => {
  const list = d.pages[n] ?? [], i = list.findIndex((x) => x.id === m.id);
  return step(d, setPage(d.pages, n, i < 0 ? [...list, m] : list.map((x) => (x.id === m.id ? m : x))));
};
export const dropMark = (d: Doc, n: number, id: string): Doc => (d.pages[n]?.some((m) => m.id === id) ? step(d, setPage(d.pages, n, d.pages[n].filter((m) => m.id !== id))) : d);
export const clearPage = (d: Doc, n: number): Doc => (d.pages[n]?.length ? step(d, setPage(d.pages, n, [])) : d);
export const undo = (d: Doc): Doc => (d.undo.length ? { pages: d.undo[d.undo.length - 1], undo: d.undo.slice(0, -1), redo: [...d.redo, d.pages] } : d);
export const redo = (d: Doc): Doc => (d.redo.length ? { pages: d.redo[d.redo.length - 1], undo: [...d.undo, d.pages], redo: d.redo.slice(0, -1) } : d);
export const countMarks = (p: Pages) => Object.values(p).reduce((n, l) => n + l.length, 0);

/** Drops points that add nothing, so a long line stays light. */
export function thin(pts: number[], min = 0.0012): number[] {
  const out = pts.slice(0, 2);
  for (let i = 2; i < pts.length; i += 2) if (i === pts.length - 2 || Math.hypot(pts[i] - out[out.length - 2], pts[i + 1] - out[out.length - 1]) >= min) out.push(pts[i], pts[i + 1]);
  return out;
}

/* ---------- memory store, one entry per (submission, file) ---------- */
const docs = new Map<string, Doc>();
const subs = new Set<() => void>();
const EMPTY = emptyDoc();
const tell = () => subs.forEach((f) => f());
export const docKey = (submission: string, file: string) => `${submission}|${file}`;
export const getDoc = (key: string) => docs.get(key) ?? EMPTY;
export function editDoc(key: string, fn: (d: Doc) => Doc) { const cur = getDoc(key), next = fn(cur); if (next !== cur) { docs.set(key, next); tell(); } }
/** Forget every mark: leaving the course, or logging out. */
export function clearMarks() { makers.clear(); if (docs.size) { docs.clear(); saved.clear(); tell(); } }
/** Remembers what was already downloaded, to warn before the tab closes with marks that were not. */
const saved = new Map<string, Pages>();
export const markSaved = (key: string) => void saved.set(key, getDoc(key).pages);
export const unsavedMarks = () => [...docs].some(([k, d]) => countMarks(d.pages) > 0 && saved.get(k) !== d.pages);
export const useDoc = (key: string) => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => getDoc(key));

/** How to make the marked PDF of each file that was opened. It holds the file itself, so only the latest ones are kept. */
export type Make = (pages: Pages) => Promise<{ bytes: Uint8Array; redrawn: boolean }>;
export const makers = new Map<string, { name: string; make: Make }>();
const KEEP = 20;
export function canMake(key: string, name: string, make: Make) {
  makers.delete(key); makers.set(key, { name, make });
  for (const k of [...makers.keys()]) { if (makers.size <= KEEP) break; if (k !== key && !countMarks(getDoc(k).pages)) makers.delete(k); }
  while (makers.size > KEEP * 2) makers.delete(makers.keys().next().value!);
}
/** The files of this submission that have marks on them, one key in a line. */
const marked = (submission: string) => mineOf(submission).filter(([, d]) => countMarks(d.pages) > 0).map(([k]) => k).sort().join("\n");
export const useMarkedFiles = (submission: string) => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => marked(submission));

/* ---------- marks that stand for a deduction in the grade ---------- */
const mineOf = (submission: string) => [...docs].filter(([k]) => k.startsWith(`${submission}|`));
/** The deductions marked on this submission's pages, as one string; null when no marks are kept at all (nothing yet, or all forgotten). */
export const dedMarks = (submission: string) => (docs.size ? [...new Set(mineOf(submission).flatMap(([, d]) => Object.values(d.pages).flat().flatMap((m) => (m.k === "text" && m.ded ? [m.ded] : []))))].sort().join(" ") : null);
export const useDedMarks = (submission: string) => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => dedMarks(submission));
/** Takes a deduction's marks off the pages, when it is switched off in the grade. */
export function dropDed(submission: string, ded: string) {
  for (const [k, d] of mineOf(submission)) for (const [n, list] of Object.entries(d.pages)) for (const m of list) if (m.k === "text" && m.ded === ded) editDoc(k, (x) => dropMark(x, Number(n), m.id));
}

/* ---------- the chosen tool: kept while moving between students ---------- */
/** "place": the next press on the page puts `put` there, once. */
export type Tool = "select" | "pen" | "hl" | "text" | "stamp" | "eraser" | "place";
export interface ToolState { put?: { ded: string; text: string }; tool: Tool; ink: string; marker: string; width: number; stamp: string }
let tools: ToolState = { tool: "select", ink: INKS[0], marker: MARKERS[0], width: 1, stamp: "✓" };
const toolSubs = new Set<() => void>();
export function setTool(patch: Partial<ToolState>) { tools = { ...tools, ...patch }; toolSubs.forEach((f) => f()); }
export const useTool = () => useSyncExternalStore((f) => { toolSubs.add(f); return () => { toolSubs.delete(f); }; }, () => tools);
export const stampColor = (s: string) => (s === "✓" ? INKS[2] : s === "?" ? INKS[1] : INKS[0]);

/** Long comments break into lines, the same on screen and in the PDF. */
export function wrapNote(text: string, max = 44): string {
  return text.replace(/\r/g, "").split("\n").flatMap((l) => {
    const out: string[] = []; let cur = "";
    for (const w of l.split(" ")) { if (cur && cur.length + w.length + 1 > max) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
    return [...out, cur];
  }).join("\n").trim();
}
let ruler: CanvasRenderingContext2D | null | undefined;
/** A comment's width as a share of the page's width. */
export function noteWidth(text: string): number {
  if (ruler === undefined) { ruler = typeof document === "undefined" ? null : document.createElement("canvas").getContext?.("2d") ?? null; if (ruler) ruler.font = "500 100px Rubik, Arial, sans-serif"; }
  const px = Math.max(...text.split("\n").map((l) => (ruler ? ruler.measureText(l).width / 100 : l.length * 0.56)));
  return (px + 1) * TEXT_H;
}
/** Keeps a comment inside the page. */
export const fitNote = (m: Note, ratio: number): Note => {
  const h = (m.text.split("\n").length * 1.3 + 0.5) * TEXT_H * ratio;
  return { ...m, x: round(Math.max(0, Math.min(m.x, 1 - noteWidth(m.text)))), y: round(Math.max(0, Math.min(m.y, 1 - h))) };
};
/** A nearly level highlighter stroke becomes a straight one, like a ruler on a line of text. */
export function level(pts: number[]): number[] {
  const ys = pts.filter((_, i) => i % 2), lo = Math.min(...ys), hi = Math.max(...ys), x0 = pts[0], x1 = pts[pts.length - 2];
  return pts.length > 4 && hi - lo < 0.012 && Math.abs(x1 - x0) > 0.03 ? [x0, round((lo + hi) / 2), x1, round((lo + hi) / 2)] : pts;
}

/* ---------- drawing on a canvas (export) ---------- */
/** Draws a page's marks on a canvas of w × h pixels. The screen draws the same shapes as SVG (Marks.tsx). */
export function drawMarks(cx: CanvasRenderingContext2D, list: Mark[], w: number, h: number) {
  for (const m of list) {
    cx.save();
    if (m.k === "ink") {
      cx.strokeStyle = m.c; cx.lineWidth = m.w * w; cx.lineCap = m.hl ? "butt" : "round"; cx.lineJoin = "round";
      if (m.hl) cx.globalAlpha = 0.42;
      cx.beginPath(); cx.moveTo(m.pts[0] * w, m.pts[1] * h);
      if (m.pts.length === 2) cx.lineTo(m.pts[0] * w + 0.01, m.pts[1] * h);
      for (let i = 2; i < m.pts.length; i += 2) cx.lineTo(m.pts[i] * w, m.pts[i + 1] * h);
      cx.stroke();
    } else if (m.k === "stamp") {
      const [x0, y0, x1, y1] = markBox(m, w / h), px = m.x * w, py = m.y * h, s = STAMP_H * w;
      if (isPoints(m.s)) {
        const bw = (x1 - x0) * w, bh = (y1 - y0) * h * 0.86;
        cx.beginPath(); cx.roundRect(px - bw / 2, py - bh / 2, bw, bh, bh / 2);
        cx.fillStyle = "rgba(255,255,255,0.92)"; cx.fill(); cx.strokeStyle = m.c; cx.lineWidth = s * 0.06; cx.stroke();
        cx.fillStyle = m.c; cx.font = `700 ${s * 0.58}px Rubik, Arial, sans-serif`; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.direction = "ltr"; cx.fillText(m.s.replace("-", "−"), px, py + s * 0.02);
      } else drawSign(cx, m.s, px, py, s, m.c);
    } else {
      const s = TEXT_H * w, x = m.x * w, y = m.y * h, lines = m.text.split("\n");
      cx.font = `500 ${s}px Rubik, Arial, sans-serif`;
      const rtl = isRtl(m.text), bw = Math.max(...lines.map((l) => cx.measureText(l).width)) + s, bh = (lines.length * 1.3 + 0.5) * s;
      cx.beginPath(); cx.roundRect(x, y, bw, bh, s * 0.35); cx.fillStyle = "rgba(255,255,255,0.94)"; cx.fill(); cx.strokeStyle = m.c; cx.lineWidth = s * 0.07; cx.stroke();
      cx.fillStyle = m.c; cx.textBaseline = "middle"; cx.direction = rtl ? "rtl" : "ltr"; cx.textAlign = rtl ? "right" : "left";
      lines.forEach((l, i) => cx.fillText(l, rtl ? x + bw - s / 2 : x + s / 2, y + (0.25 + 1.3 * i + 0.68) * s));
    }
    cx.restore();
  }
}
/** The sign's outline in a 24-unit square around its middle; shared by the canvas and the SVG. */
export const SIGNS: Record<string, string> = { "✓": "M-9 1 L-3 7.5 L9 -7.5", "✗": "M-7.5 -7.5 L7.5 7.5 M7.5 -7.5 L-7.5 7.5", "?": "M-5 -5.5 C-5 -10.5 5.5 -10.5 5.5 -4.5 C5.5 -0.5 0 -0.5 0 3.5 M0 8.6 L0 8.9" };
function drawSign(cx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, c: string) {
  cx.translate(x, y); cx.scale(size / 24, size / 24);
  cx.strokeStyle = c; cx.lineWidth = 3.2; cx.lineCap = "round"; cx.lineJoin = "round"; cx.stroke(new Path2D(SIGNS[s] ?? SIGNS["?"]));
}
export const isRtl = (s: string) => /^[^\p{L}]*[\u0590-\u08FF]/u.test(s);
