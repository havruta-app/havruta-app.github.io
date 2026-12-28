/** The studio's own choices on this device: pens, colours, where the tools stand, what the pen's button does. No file content. */
import { useSyncExternalStore } from "react";
import { GRAPHS, type Graph } from "./engine/graphs";
import type { InkLook } from "./engine/ink";
import type { ShapeKind } from "./engine/model";

export type Tool = "hand" | "pen" | "hl" | "eraser" | "white" | "shape" | "lasso" | "text" | "math" | "note" | "img" | "snip";
export type Dock = "top" | "start" | "end";
export const DOCKS: Dock[] = ["top", "start", "end"];
export type Pen = "fountain" | "calli" | "ball" | "pencil";
export const PENS: Pen[] = ["fountain", "calli", "ball", "pencil"];
export interface Fav { pen: Pen | "hl"; c: string; w: number; a?: number }
export type Line = "solid" | "dash" | "dot";
/** How the pages stand: one under the other, one at a time to the side, or two beside each other. */
export type Flow = "v" | "h" | "2";
export interface Prefs {
  pen: Pen; c: string; w: number; /** How solid a pencil and a marker are. */ pencilA: number; hlA: number; /** Colours picked by hand, the last one first. */ recent: string[];
  /** How much pressing changes the width of a fountain pen, 0–100. */ feel: number;
  hlC: string; hlW: number; /** The marker always draws a straight line. */ hlLine: boolean;
  eraser: "stroke" | "part"; eraserW: number; /** Only the marker is erased. */ hlOnly: boolean;
  white: "brush" | "rect"; whiteW: number; /** Take the page's own colour instead of white. */ whitePick: boolean;
  shape: ShapeKind | Graph; lw: number; line: Line; fill: boolean; snap: boolean;
  fs: number; textC: string; bold: boolean; italic: boolean; bg: boolean; border: boolean; noteC: string;
  favs: Fav[]; /** The pinned pens stand open at the edge. */ favOpen: boolean;
  pick: "free" | "rect"; /** What is only partly inside is chosen too. */ partly: boolean;
  /** The zoom stays as it is, and maybe the page does not move sideways either. */ lock: boolean; lockX: boolean; flow: Flow;
  /** The small pages fill the screen. */ sorter: boolean;
  penOnly: boolean; /** Fingers were already switched off once by a first touch of a pen. */ penAsked: boolean;
  barrel: "eraser" | "lasso"; dock: Dock; night: boolean;
}
export const INK = ["#0f172a", "#2563eb", "#dc2626", "#16a34a", "#7c3aed", "#ea580c", "#0891b2", "#db2777"];
export const MARKER = ["#fde047", "#86efac", "#7dd3fc", "#f9a8d4", "#fdba74", "#c4b5fd"];
export const PAPER = ["#fef08a", "#bbf7d0", "#bae6fd", "#fbcfe8"];
export const PEN_SIZES = [0.8, 1.2, 1.8, 2.8, 4.5], HL_SIZES = [6, 10, 14, 20, 28], RUB_SIZES = [6, 12, 22, 32, 44];
export const FAVS_MAX = 8;
export const DEFAULTS: Prefs = {
  pen: "ball", c: INK[0], w: 1.2, pencilA: 1, hlA: 0.85, recent: [], feel: 35, hlC: MARKER[0], hlW: 12, hlLine: false, eraser: "stroke", eraserW: 12, hlOnly: false, white: "brush", whiteW: 14, whitePick: false,
  shape: "rect", lw: 1.6, line: "solid", fill: false, snap: true, fs: 14, textC: INK[0], bold: false, italic: false, bg: false, border: false, noteC: PAPER[0],
  favs: [{ pen: "ball", c: INK[0], w: 0.8 }, { pen: "ball", c: INK[1], w: 1.8 }, { pen: "ball", c: INK[2], w: 0.8 }, { pen: "fountain", c: INK[0], w: 1.8 }, { pen: "hl", c: MARKER[0], w: 12 }],
  favOpen: true, pick: "free", partly: false, lock: false, lockX: false, flow: "v", sorter: false,
  penOnly: false, penAsked: false, barrel: "eraser", dock: "top", night: false,
};
export const KEY = "havruta.pdfstudio";
export const SHAPES: ShapeKind[] = ["line", "arrow", "double", "rect", "ellipse", "tri", "axes"];
const hex = (c: unknown) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
const choice = <T extends string>(list: readonly T[], v: unknown, d: T): T => (list.includes(v as T) ? (v as T) : d);
export function load(): Prefs {
  let raw: Partial<Prefs> = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* storage blocked or damaged: the defaults */ }
  const p = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS) as (keyof Prefs)[]) if (typeof raw[k] === typeof DEFAULTS[k]) (p as Record<string, unknown>)[k] = raw[k];
  p.dock = choice(DOCKS, p.dock, "top"); p.barrel = choice(["eraser", "lasso"] as const, p.barrel, "eraser");
  p.pen = choice(PENS, p.pen, "ball"); p.line = choice(["solid", "dash", "dot"] as const, raw.line, (raw as { dash?: boolean }).dash === true ? "dash" : "solid"); p.flow = choice(["v", "h", "2"] as const, p.flow, "v"); p.pick = choice(["free", "rect"] as const, p.pick, "free");
  p.shape = choice([...SHAPES, ...GRAPHS], p.shape, "rect"); p.eraser = choice(["stroke", "part"] as const, p.eraser, "stroke"); p.white = choice(["brush", "rect"] as const, p.white, "brush");
  for (const k of ["pencilA", "hlA"] as const) p[k] = Math.min(1, Math.max(0.15, p[k]));
  p.feel = Math.min(100, Math.max(0, p.feel)); p.recent = Array.isArray(raw.recent) ? raw.recent.filter(hex).slice(0, 5) : [];
  const good = (f: Fav) => !!f && [...PENS, "hl"].includes(f.pen) && hex(f.c) && typeof f.w === "number";
  p.favs = Array.isArray(raw.favs) && raw.favs.every(good) ? raw.favs.slice(0, FAVS_MAX) : DEFAULTS.favs;
  return p;
}
let now: Prefs | null = null;
const subs = new Set<() => void>();
export const prefs = () => (now ??= load());
export function setPrefs(patch: Partial<Prefs>) {
  now = { ...prefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* for this visit only */ }
  subs.forEach((f) => f());
}
/** Reads the saved choices again (tests). */
export const reload = () => { now = null; };
export const usePrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, prefs);

export const isGraph = (s: Prefs["shape"]): s is Graph => (GRAPHS as string[]).includes(s);
/** How a line of the pen or the marker in use looks. Calligraphy is kept as a fountain pen with a flat nib. */
export const lookOf = (f: Fav): InkLook => ({ pen: f.pen === "calli" ? "fountain" : f.pen, c: f.c, w: f.w, ...(f.pen === "calli" ? { calli: true } : {}), ...((f.pen === "hl" || f.pen === "pencil") && f.a !== undefined && f.a !== (f.pen === "hl" ? 0.85 : 1) ? { a: f.a } : {}) });
export const penNow = (p: Prefs): Fav => ({ pen: p.pen, c: p.c, w: p.w, ...(p.pen === "pencil" ? { a: p.pencilA } : {}) });
export const hlNow = (p: Prefs): Fav => ({ pen: "hl", c: p.hlC, w: p.hlW, a: p.hlA });
/** Takes a pinned pen into the hand. */
export const takeFav = (f: Fav): Partial<Prefs> => (f.pen === "hl" ? { hlC: f.c, hlW: f.w, hlA: f.a ?? 0.85 } : { pen: f.pen, c: f.c, w: f.w, ...(f.pen === "pencil" ? { pencilA: f.a ?? 1 } : {}) });
export const sameFav = (a: Fav, b: Fav) => a.pen === b.pen && a.c === b.c && a.w === b.w && (a.a ?? 0) === (b.a ?? (b.pen === "hl" ? 0.85 : b.pen === "pencil" ? 1 : 0));
/** Remembers a colour that is not in the palette. */
export const recall = (list: string[], c: string, known: string[]) => (known.includes(c) ? list : [c, ...list.filter((x) => x !== c)].slice(0, 5));

/** Where the palette was let go: the nearest edge of the three it can stand on. */
export function dockAt(x: number, y: number, r: { left: number; top: number; width: number; height: number }, rtl: boolean): Dock {
  const l = (x - r.left) / r.width, t = (y - r.top) / r.height, side = Math.min(l, 1 - l);
  if (t < 0.18 && t < side) return "top";
  return (l < 0.5) !== rtl ? "start" : "end";
}
