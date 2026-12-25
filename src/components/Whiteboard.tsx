import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  authors, bottomZ, bounds, constrain, ERASE, fitCam, hhmm, INK, INK_DARK0, intersects, moved, normBox, PAPER, resized,
  sorted, STICKY, strokeFrom, textDir, thinPts, toScreen, topAt, topZ, toSVG, toWorld, union, viewBox, wrapText, zoomAt,
  type Box, type Cam, type El, type Kind,
} from "../social/canvas";
import { boxOf, followers, type Guide, holdAt, holdPoint, linesUp, lineUp, MAX_PAGES, PAGE_W, pageCount, pageOf, pageX, pulled, recognise, type Shape, template, TEMPLATES, type Template } from "../social/boardTools";
import { drawMath, mathSize, mathSvg } from "../social/mathBox";
import { PDF_PAGES, pdfLength, pdfPictures, squeeze } from "../social/boardPdf";
import type { StudyRoom } from "../social/rtc";
import { mathMeasure } from "./BoardMath";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";
import { Button } from "./ui";

const BoardMath = lazy(() => import("./BoardMath"));

type Tool = "select" | "hand" | "pen" | "hl" | "eraser" | "rect" | "ellipse" | "diamond" | "line" | "arrow" | "frame" | "text" | "sticky";
type Bg = "dots" | "grid" | "lines" | "blank";
type Change = { b: El | null; a: El | null };

const TOOLS: { id: Tool; icon: string; code: string; key: string }[] = [
  { id: "select", icon: "pointer", code: "KeyV", key: "V" },
  { id: "hand", icon: "hand", code: "KeyH", key: "H" },
  { id: "pen", icon: "pencil", code: "KeyP", key: "P" },
  { id: "hl", icon: "mark", code: "KeyM", key: "M" },
  { id: "eraser", icon: "eraser", code: "KeyE", key: "E" },
  { id: "rect", icon: "rect", code: "KeyR", key: "R" },
  { id: "ellipse", icon: "circle", code: "KeyO", key: "O" },
  { id: "diamond", icon: "diamond", code: "KeyD", key: "D" },
  { id: "line", icon: "line", code: "KeyL", key: "L" },
  { id: "arrow", icon: "arrow", code: "KeyA", key: "A" },
  { id: "frame", icon: "frame", code: "KeyF", key: "F" },
  { id: "text", icon: "text", code: "KeyT", key: "T" },
  { id: "sticky", icon: "sticky", code: "KeyS", key: "S" },
];
const SHAPES: Tool[] = ["rect", "ellipse", "diamond", "line", "arrow", "frame"];
/** Tools that wait behind the "shapes" button. */
const EXTRA: Tool[] = ["rect", "ellipse", "diamond", "line", "arrow", "frame", "sticky"];
const WIDTHS = [2, 4, 8, 16];
const BGS: Bg[] = ["dots", "grid", "lines", "blank"];
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const LH = 1.25;
const HANDLE = 10;
const BG_KEY = "havruta.board.bg";

const images = new Map<string, HTMLImageElement>();
function imageFor(e: El, onLoad: () => void) {
  let img = images.get(e.id);
  if (!img || img.src !== e.src) {
    img = new Image();
    img.onload = onLoad;
    img.src = e.src ?? "";
    images.set(e.id, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measurer(fs: number) {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  const ctx = measureCtx!;
  ctx.font = `${fs}px ${FONT}`;
  return (s: string) => ctx.measureText(s).width;
}
/** Text box height for its width. */
function textHeight(e: El) {
  const fs = e.fs ?? 20, pad = e.kind === "sticky" ? 12 : 0;
  const lines = wrapText(e.text ?? "", Math.max(20, e.w - pad * 2), measurer(fs));
  return Math.max(lines.length, 1) * fs * LH + pad * 2;
}

const inkOf = (c: number, dark: boolean) => (c === ERASE ? (dark ? PAPER.dark : PAPER.light) : c === 0 && dark ? INK_DARK0 : INK[c] ?? INK[0]);

function drawText(ctx: CanvasRenderingContext2D, e: El, x: number, y: number, maxW: number, color: string) {
  const fs = e.fs ?? 20, dir = textDir(e.text ?? "");
  ctx.font = `${fs}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textBaseline = "top";
  ctx.direction = dir;
  ctx.textAlign = dir === "rtl" ? "right" : "left";
  const lines = wrapText(e.text ?? "", maxW, (s) => ctx.measureText(s).width);
  lines.forEach((l, i) => ctx.fillText(l, dir === "rtl" ? x + maxW : x, y + i * fs * LH + (fs * (LH - 1)) / 2));
  ctx.direction = "inherit";
}

function drawEl(ctx: CanvasRenderingContext2D, e: El, dark: boolean, redraw: () => void) {
  const c = inkOf(e.c, dark);
  ctx.globalAlpha = 1;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.setLineDash([]);
  ctx.strokeStyle = c;
  ctx.lineWidth = e.sw;
  const fillShape = () => { if (e.fill) { ctx.save(); ctx.globalAlpha = 0.15; ctx.fillStyle = c; ctx.fill(); ctx.restore(); } };
  switch (e.kind) {
    case "stroke": {
      const p = e.pts ?? [];
      if (e.hl) { ctx.globalAlpha = 0.35; ctx.lineWidth = e.sw * 3; }
      ctx.beginPath();
      ctx.moveTo(e.x + p[0], e.y + p[1]);
      if (p.length === 2) ctx.lineTo(e.x + p[0] + 0.1, e.y + p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(e.x + p[i], e.y + p[i + 1]);
      ctx.stroke();
      break;
    }
    case "rect": ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 4); fillShape(); ctx.stroke(); break;
    case "ellipse": ctx.beginPath(); ctx.ellipse(e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2); fillShape(); ctx.stroke(); break;
    case "diamond":
      ctx.beginPath(); ctx.moveTo(e.x + e.w / 2, e.y); ctx.lineTo(e.x + e.w, e.y + e.h / 2); ctx.lineTo(e.x + e.w / 2, e.y + e.h); ctx.lineTo(e.x, e.y + e.h / 2); ctx.closePath();
      fillShape(); ctx.stroke(); break;
    case "line": case "arrow": {
      const ex = e.x + e.w, ey = e.y + e.h;
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(ex, ey); ctx.stroke();
      if (e.kind === "arrow" && (e.w || e.h)) {
        const a = Math.atan2(e.h, e.w), L = Math.max(10, e.sw * 4);
        ctx.beginPath(); ctx.moveTo(ex - L * Math.cos(a - 0.45), ey - L * Math.sin(a - 0.45)); ctx.lineTo(ex, ey); ctx.lineTo(ex - L * Math.cos(a + 0.45), ey - L * Math.sin(a + 0.45)); ctx.stroke();
      }
      break;
    }
    case "frame": {
      ctx.save(); ctx.globalAlpha = 0.05; ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 8); ctx.fill(); ctx.restore();
      ctx.setLineDash([8, 6]); ctx.lineWidth = Math.max(1, e.sw / 2); ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 8); ctx.stroke(); ctx.setLineDash([]);
      if (e.text) {
        const fs = e.fs ?? 16;
        ctx.font = `600 ${fs}px ${FONT}`; ctx.fillStyle = c; ctx.textBaseline = "bottom";
        const dir = textDir(e.text); ctx.direction = dir; ctx.textAlign = dir === "rtl" ? "right" : "left";
        ctx.fillText(e.text, dir === "rtl" ? e.x + e.w : e.x, e.y - 6);
        ctx.direction = "inherit";
      }
      break;
    }
    case "text": if (e.tex) drawMath(ctx, e.text ?? "", e.x, e.y, e.fs ?? 20, c, mathMeasure); else drawText(ctx, e, e.x, e.y, Math.max(20, e.w), c); break;
    case "sticky":
      ctx.save(); ctx.shadowColor = "rgba(15,23,42,0.18)"; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
      ctx.fillStyle = STICKY[e.c] ?? STICKY[0]; ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 6); ctx.fill(); ctx.restore();
      drawText(ctx, e, e.x + 12, e.y + 12, Math.max(20, e.w - 24), "#1f2937");
      break;
    case "image": {
      const img = imageFor(e, redraw);
      if (img) { ctx.drawImage(img, e.x, e.y, e.w, e.h); if (e.lock) { ctx.lineWidth = 1; ctx.strokeStyle = dark ? "#475569" : "#cbd5e1"; ctx.strokeRect(e.x, e.y, e.w, e.h); } }
      else { ctx.save(); ctx.fillStyle = dark ? "#2b3140" : "#f1f5f9"; ctx.fillRect(e.x, e.y, e.w, e.h); ctx.restore(); }
      break;
    }
  }
  ctx.globalAlpha = 1;
}

/** Corner handles (top-left, top-right, bottom-right, bottom-left) or line ends, in screen coordinates. */
function handlesOf(e: El, cam: Cam): [number, number][] {
  if (e.kind === "line" || e.kind === "arrow") return [toScreen(cam, e.x, e.y), toScreen(cam, e.x + e.w, e.y + e.h)];
  const b = bounds(e);
  return [toScreen(cam, b.x0, b.y0), toScreen(cam, b.x1, b.y0), toScreen(cam, b.x1, b.y1), toScreen(cam, b.x0, b.y1)];
}

async function shrinkImage(file: Blob): Promise<{ src: string; w: number; h: number } | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    return squeeze(img, img.naturalWidth, img.naturalHeight, [[1280, 0.82], [960, 0.75], [720, 0.7], [520, 0.65]]);
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

const download = (href: string, name: string) => { const a = document.createElement("a"); a.href = href; a.download = name; a.click(); };

type Gesture = {
  mode: null | "draw" | "shape" | "move" | "resize" | "marquee" | "pan" | "erase" | "pinch";
  pts: number[]; start: [number, number]; orig: El[]; handle: number; live: El | null; marquee: Box | null;
  preview: Map<string, El>; erased: Set<string>; pan: { sx: number; sy: number; cam: Cam } | null;
  pinch: { d: number; mx: number; my: number; cam: Cam } | null; moved: boolean;
  /** Lines to show while something lines up; items an arrow holds on to; the shape a held pen was turned into; the pen's hold timer. */
  guides: Guide[]; holds: string[]; fixed: Shape | null; timer: number; rest: [number, number];
};
const idle = (): Gesture => ({ mode: null, pts: [], start: [0, 0], orig: [], handle: -1, live: null, marquee: null, preview: new Map(), erased: new Set(), pan: null, pinch: null, moved: false, guides: [], holds: [], fixed: null, timer: 0, rest: [0, 0] });
/** A drawn path as the clean shape it was meant to be. */
const tidy = (s: Shape, like: El): El => {
  const { pts: _p, hl, ...b } = like;
  if (s.kind === "triangle") return strokeFrom(s.pts, like);
  return hl ? strokeFrom([s.x, s.y, s.x + s.w, s.y + s.h], like) : { ...b, kind: s.kind, x: s.x, y: s.y, w: s.w, h: s.h };
};
const HOLD_MS = 550;
const pic = (d: string) => <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const TEMPLATE_ICON: Record<Template, ReactNode> = {
  axes: pic("M12 21V3M9.5 5.5L12 3l2.5 2.5M3 14h18M18.500 11.500L21 14l-2.500 2.500"), tree: pic("M12 7l-5 7M12 7l5 7M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4M7 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4"),
  table: pic("M3 5h18v14H3zM3 10h18M9 5v14M15 5v14"), venn: pic("M9 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12M15 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12"),
};

/**
 * Shared infinite whiteboard for a study room. Every change goes to everyone in the room over the data
 * channels; late joiners get the board from someone already in the room.
 */
/** Whether a phone-sized screen: the board opens over the whole screen there, and the bar holds fewer buttons. */
const isPhone = () => typeof matchMedia === "function" && matchMedia("(max-width: 639px)").matches;

/**
 * The shared whiteboard. The drawing area takes everything it is given; one floating bar at the bottom holds the tools,
 * and what is used less waits behind "shapes", "style" and "⋯".
 */
export default function Whiteboard({ room, height, corner }: { room: StudyRoom; height?: number; corner?: ReactNode }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [tool, setToolState] = useState<Tool>("pen");
  const [color, setColor] = useState(0);
  const [width, setWidth] = useState(1);
  const [fill, setFill] = useState(false);
  const [bg, setBg] = useState<Bg>(() => { const v = localStorage.getItem(BG_KEY) as Bg; return BGS.includes(v) ? v : "dots"; });
  const [showAuthors, setShowAuthors] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [phone, setPhone] = useState(isPhone);
  const [full, setFull] = useState(phone);
  const [menu, setMenu] = useState<null | "shapes" | "style" | "more">(null);
  const [minimap, setMinimap] = useState(false);
  const [edit, setEdit] = useState<{ el: El; isNew: boolean; text: string } | null>(null);
  const [page, setPage] = useState(0);
  const [added, setAdded] = useState(1); // pages opened here that nobody has drawn on yet
  const [offer, setOffer] = useState<{ id: string; shape: Shape } | null>(null);
  const [math, setMath] = useState<{ el: El | null } | null>(null);
  const [pdf, setPdf] = useState<{ bytes: Uint8Array; n: number; from: number; to: number; busy: number } | null>(null);
  const [hover, setHover] = useState<{ id: string; sx: number; sy: number } | null>(null);
  const [cam, setCamState] = useState<Cam>({ x: 0, y: 0, z: 1 });
  const [, force] = useState(0);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const mini = useRef<HTMLCanvasElement | null>(null);
  const miniMap = useRef({ s: 1, ox: 0, oy: 0 });
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const camRef = useRef(cam);
  const size = useRef({ w: 0, h: 0 });
  const fitted = useRef(false);
  const g = useRef<Gesture>(idle());
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const space = useRef(false);
  const hist = useRef<{ undo: Change[][]; redo: Change[][] }>({ undo: [], redo: [] });
  const clip = useRef<El[]>([]);
  const pasteN = useRef(0);
  const lastCursor = useRef(0);
  const raf = useRef(0);
  const opts = useRef({ tool, color, width, fill, bg, showAuthors, filter, sel, edit, page });
  opts.current = { tool, color, width, fill, bg, showAuthors, filter, sel, edit, page };

  // The view stays inside the page it shows, so nothing drawn here lands on the next one.
  const setCam = useCallback((c: Cam) => {
    const w = size.current.w / c.z, room = Math.max(0, (PAGE_W - w) / 2 - 200), mid = c.x + w / 2, x0 = pageX(opts.current.page);
    const next = { ...c, x: Math.min(x0 + room, Math.max(x0 - room, mid)) - w / 2 };
    camRef.current = next; setCamState(next);
  }, []);
  const setTool = (x: Tool) => { setToolState(x); if (x !== "select") setSel([]); setMenu(null); };
  const isDark = () => document.documentElement.classList.contains("dark");
  const list = () => sorted(room.board).filter((e) => pageOf(e) === opts.current.page);
  const pageBox = (p = opts.current.page) => union(Object.values(room.board.els).filter((e) => pageOf(e) === p).map(bounds));

  // ---------- drawing ----------
  const drawRef = useRef<() => void>(() => {});
  const schedule = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; drawRef.current(); });
  }, []);
  drawRef.current = () => {
    const cv = canvas.current, ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const { w, h } = size.current, dpr = window.devicePixelRatio || 1, c = camRef.current, dark = isDark();
    const o = opts.current, st = g.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = dark ? PAPER.dark : PAPER.light;
    ctx.fillRect(0, 0, w, h);
    // Background pattern, in screen space.
    if (o.bg !== "blank") {
      let step = (o.bg === "lines" ? 32 : 24) * c.z;
      while (step < 12) step *= 4;
      const ws = step / c.z;
      ctx.fillStyle = ctx.strokeStyle = dark ? "#363d4d" : "#dcd8d0";
      ctx.lineWidth = 1;
      const x0 = Math.floor(c.x / ws) * ws, y0 = Math.floor(c.y / ws) * ws;
      if (o.bg === "dots") {
        for (let wx = x0; wx < c.x + w / c.z; wx += ws) for (let wy = y0; wy < c.y + h / c.z; wy += ws) {
          const [sx, sy] = toScreen(c, wx, wy); ctx.fillRect(sx - 0.75, sy - 0.75, 1.5, 1.5);
        }
      } else {
        ctx.beginPath();
        for (let wy = y0; wy < c.y + h / c.z; wy += ws) { const sy = Math.round(toScreen(c, 0, wy)[1]) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(w, sy); }
        if (o.bg === "grid") for (let wx = x0; wx < c.x + w / c.z; wx += ws) { const sx = Math.round(toScreen(c, wx, 0)[0]) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, h); }
        ctx.stroke();
      }
    }
    // Elements, in world space.
    const view = viewBox(c, w, h);
    // Drawn from the page's own zero: far-off numbers would lose precision on the canvas.
    const ox = pageX(o.page), near = (e: El) => (ox ? { ...e, x: e.x - ox } : e);
    ctx.setTransform(dpr * c.z, 0, 0, dpr * c.z, -(c.x - ox) * c.z * dpr, -c.y * c.z * dpr);
    const els = list().map((e) => st.preview.get(e.id) ?? e).filter((e) => !st.erased.has(e.id) && e.id !== o.edit?.el.id);
    const visible = els.filter((e) => intersects(bounds(e), view));
    for (const e of visible) {
      ctx.save();
      if (o.filter && (e.by.id || "?") !== o.filter) ctx.globalAlpha = 0.15;
      drawEl(ctx, near(e), dark, schedule);
      ctx.restore();
    }
    if (st.live) drawEl(ctx, near(st.live), dark, schedule);
    // Screen-space overlays.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (o.showAuthors) {
      ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
      for (const e of visible) {
        if (o.filter && (e.by.id || "?") !== o.filter) continue;
        const b = bounds(e), [sx0, sy0] = toScreen(c, b.x0, b.y0), [sx1, sy1] = toScreen(c, b.x1, b.y1);
        ctx.strokeStyle = e.by.color; ctx.strokeRect(sx0 - 3, sy0 - 3, sx1 - sx0 + 6, sy1 - sy0 + 6);
        ctx.fillStyle = e.by.color; ctx.beginPath(); ctx.arc(sx0 - 3, sy0 - 3, 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.setLineDash([]);
    }
    const brand = dark ? "#7f9ad6" : "#3e63ad";
    const chosen = els.filter((e) => o.sel.includes(e.id));
    ctx.strokeStyle = brand; ctx.lineWidth = 1.5;
    // Many things picked together: one frame around them all.
    for (const b of chosen.length > 1 ? [union(chosen.map(bounds))!] : chosen.map(bounds)) {
      const [sx0, sy0] = toScreen(c, b.x0, b.y0), [sx1, sy1] = toScreen(c, b.x1, b.y1);
      ctx.strokeRect(sx0 - 4, sy0 - 4, sx1 - sx0 + 8, sy1 - sy0 + 8);
    }
    // What an arrow holds on to, and what the moving item lines up with.
    ctx.fillStyle = brand;
    for (const id of st.holds) {
      const e = els.find((x) => x.id === id); if (!e) continue;
      for (const [u, v] of [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]) { const [hx, hy] = toScreen(c, ...holdPoint(e, [id, u, v])); ctx.beginPath(); ctx.arc(hx, hy, 4, 0, Math.PI * 2); ctx.fill(); }
    }
    if (st.guides.length) {
      ctx.save(); ctx.strokeStyle = "#db2777"; ctx.lineWidth = 1; ctx.beginPath();
      for (const q of st.guides) { const [ax, ay] = toScreen(c, q.v ? q.at : q.a, q.v ? q.a : q.at), [bx, by] = toScreen(c, q.v ? q.at : q.b, q.v ? q.b : q.at); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); }
      ctx.stroke(); ctx.restore();
    }
    if (chosen.length === 1 && !st.mode) {
      ctx.fillStyle = "#ffffff";
      for (const [hx, hy] of handlesOf(chosen[0], c)) { ctx.fillRect(hx - HANDLE / 2, hy - HANDLE / 2, HANDLE, HANDLE); ctx.strokeRect(hx - HANDLE / 2, hy - HANDLE / 2, HANDLE, HANDLE); }
    }
    if (st.marquee) {
      const [sx0, sy0] = toScreen(c, st.marquee.x0, st.marquee.y0), [sx1, sy1] = toScreen(c, st.marquee.x1, st.marquee.y1);
      ctx.fillStyle = `${brand}1a`; ctx.fillRect(sx0, sy0, sx1 - sx0, sy1 - sy0); ctx.strokeRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
    }
    // Minimap.
    const mcv = mini.current, m = mcv?.getContext("2d");
    if (mcv && m && mcv.clientWidth) {
      const MW = mcv.clientWidth, MH = mcv.clientHeight;
      if (mcv.width !== Math.round(MW * dpr)) { mcv.width = Math.round(MW * dpr); mcv.height = Math.round(MH * dpr); }
      m.setTransform(dpr, 0, 0, dpr, 0, 0);
      m.fillStyle = dark ? "#262b37" : "#ffffff"; m.fillRect(0, 0, MW, MH);
      const all = union([...els.map(bounds), view])!;
      const s = Math.min(MW / (all.x1 - all.x0 || 1), MH / (all.y1 - all.y0 || 1)) * 0.9;
      const ox = (MW - (all.x1 - all.x0) * s) / 2 - all.x0 * s, oy = (MH - (all.y1 - all.y0) * s) / 2 - all.y0 * s;
      miniMap.current = { s, ox, oy };
      for (const e of els) {
        const b = bounds(e);
        m.fillStyle = e.kind === "sticky" ? STICKY[e.c] ?? STICKY[0] : `${inkOf(e.c, dark)}99`;
        m.fillRect(b.x0 * s + ox, b.y0 * s + oy, Math.max(1.5, (b.x1 - b.x0) * s), Math.max(1.5, (b.y1 - b.y0) * s));
      }
      m.strokeStyle = brand; m.lineWidth = 1.5;
      m.strokeRect(view.x0 * s + ox, view.y0 * s + oy, (view.x1 - view.x0) * s, (view.y1 - view.y0) * s);
    }
  };
  useEffect(() => { schedule(); });
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => room.subscribeBoard(() => {
    // Someone else deleted what I had selected.
    if (opts.current.sel.some((id) => !room.board.els[id])) setSel((s) => s.filter((id) => room.board.els[id]));
    force((n) => n + 1);
  }), [room]);
  useEffect(() => { localStorage.setItem(BG_KEY, bg); }, [bg]);
  useEffect(() => { const m = matchMedia("(max-width: 639px)"), h = () => setPhone(m.matches); m.addEventListener("change", h); return () => m.removeEventListener("change", h); }, []);
  useEffect(() => {
    const mo = new MutationObserver(schedule);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    // Pointers of people who left fade out.
    const tick = setInterval(() => { if (room.cursors.size) force((n) => n + 1); }, 3000);
    return () => { mo.disconnect(); clearInterval(tick); };
  }, [schedule, room]);

  // Size, wheel and first camera, whenever the board's box is (re)created.
  useEffect(() => {
    if (!host) return;
    const cv = canvas.current!;
    const ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, was = size.current;
      size.current = { w: r.width, h: r.height };
      cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
      if (!fitted.current && r.width > 0) {
        fitted.current = true;
        const b = pageBox();
        setCam(b ? fitCam(b, r.width, r.height) : { x: 0, y: 0, z: 1 });
      } else if (r.width > 0 && was.w > 0 && (was.w !== r.width || was.h !== r.height)) {
        // Full screen on or off, a turned phone: what was in the middle stays in the middle.
        const c = camRef.current;
        setCam({ ...c, x: c.x + (was.w - r.width) / 2 / c.z, y: c.y + (was.h - r.height) / 2 / c.z });
      }
      drawRef.current();
    });
    ro.observe(host);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), c = camRef.current;
      if (e.ctrlKey || e.metaKey) {
        // Trackpad pinch sends small steps with ctrlKey; a mouse wheel sends big ones.
        const step = e.deltaMode ? e.deltaY * 0.05 : e.deltaY * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.0025);
        setCam(zoomAt(c, Math.exp(-step), e.clientX - r.left, e.clientY - r.top));
      } else {
        const k = e.deltaMode ? 16 : 1;
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        setCam({ ...c, x: c.x + (dx * k) / c.z, y: c.y + (dy * k) / c.z });
      }
    };
    cv.addEventListener("wheel", wheel, { passive: false });
    return () => { ro.disconnect(); cv.removeEventListener("wheel", wheel); };
  }, [host, room, setCam]);

  // ---------- history ----------
  const apply = (changes: Change[], forward: boolean) => {
    const ups: El[] = [], dels: string[] = [];
    for (const ch of changes) {
      const target = forward ? ch.a : ch.b, other = forward ? ch.b : ch.a;
      if (target) ups.push(target); else if (other) dels.push(other.id);
    }
    if (dels.length) room.boardDelete(dels);
    if (ups.length) room.boardUpsert(ups);
  };
  const commit = (changes: Change[]) => {
    if (!changes.length) return;
    apply(changes, true);
    hist.current.undo.push(changes);
    if (hist.current.undo.length > 200) hist.current.undo.shift();
    hist.current.redo = [];
    force((n) => n + 1);
  };
  /** What was undone may be on another page: go there, so the change is seen. */
  const showChange = (ch: Change[]) => { const e = ch[0]?.a ?? ch[0]?.b; if (e && pageOf(e) !== opts.current.page) goPage(pageOf(e)); setOffer(null); };
  const undo = () => { const ch = hist.current.undo.pop(); if (!ch) return; apply(ch, false); hist.current.redo.push(ch); setSel([]); showChange(ch); force((n) => n + 1); };
  const redo = () => { const ch = hist.current.redo.pop(); if (!ch) return; apply(ch, true); hist.current.undo.push(ch); showChange(ch); force((n) => n + 1); };
  /** Items in their new place or size, with the lines that hold on to them. */
  const withLines = (now: Map<string, El>) => { for (const e of followers(Object.values(room.board.els), now)) now.set(e.id, e); return now; };
  const commitMap = (now: Map<string, El>) => commit([...withLines(now)].map(([id, a]) => ({ b: room.board.els[id] ?? null, a })));

  // ---------- pages ----------
  const pages = Math.min(MAX_PAGES, Math.max(pageCount(room.board), added, page + 1));
  const goPage = (p: number) => {
    if (p < 0 || p >= MAX_PAGES || p === opts.current.page) return;
    finishEdit(); setPage(p); setAdded((n) => Math.max(n, p + 1)); setSel([]); setOffer(null); opts.current.page = p; opts.current.sel = [];
    const b = pageBox(p), { w, h } = size.current;
    setCam(b ? fitCam(b, w, h) : { x: pageX(p) - w / 2, y: -h / 2, z: 1 });
  };

  const base = (kind: Kind): Omit<El, "x" | "y" | "w" | "h"> => {
    const now = Date.now();
    const o = opts.current;
    return { id: crypto.randomUUID(), kind, c: o.color, sw: WIDTHS[o.width], z: topZ(room.board) + 1, by: room.author, at: now, up: now, ...(o.fill && SHAPES.includes(kind as Tool) ? { fill: true } : {}) };
  };
  const newText = (wx: number, wy: number): El => ({ ...base("text"), x: wx, y: wy - 12, w: 320, h: 30, text: "", fs: 20 });

  // ---------- pointer ----------
  const local = (e: { clientX: number; clientY: number }) => { const r = canvas.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as [number, number]; };
  const tol = () => 6 / camRef.current.z;

  const handleAt = (sx: number, sy: number) => {
    const s = opts.current.sel;
    if (s.length !== 1) return -1;
    const e = room.board.els[s[0]];
    if (!e) return -1;
    const i = handlesOf(e, camRef.current).findIndex(([hx, hy]) => Math.abs(hx - sx) <= HANDLE && Math.abs(hy - sy) <= HANDLE);
    return i < 0 ? -1 : e.kind === "line" || e.kind === "arrow" ? 4 + i : i;
  };

  const startEdit = (el: El, isNew: boolean) => { if (el.tex) { setMath({ el }); setSel([]); return; } setEdit({ el, isNew, text: el.text ?? "" }); setSel([]); setHover(null); };

  const eraseAt = (wx: number, wy: number) => {
    const st = g.current;
    const target = topAt(list().filter((x) => !st.erased.has(x.id)), wx, wy, tol() * 1.5);
    if (target) { st.erased.add(target.id); schedule(); }
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (opts.current.edit) { finishEdit(); return; }
    host?.focus({ preventScroll: true });
    setMenu(null); setOffer(null);
    const [sx, sy] = local(e);
    pointers.current.set(e.pointerId, { x: sx, y: sy });
    canvas.current!.setPointerCapture(e.pointerId);
    const st = g.current, c = camRef.current;
    if (pointers.current.size === 2) {
      // Second finger: pan and pinch-zoom, and drop whatever the first finger started.
      const [a, b] = [...pointers.current.values()];
      g.current = { ...idle(), mode: "pinch", pinch: { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, cam: c } };
      schedule();
      return;
    }
    if (pointers.current.size > 2) return;
    const [wx, wy] = toWorld(c, sx, sy);
    st.start = [wx, wy]; st.moved = false;
    const o = opts.current;
    if (e.button === 1 || space.current || o.tool === "hand") { st.mode = "pan"; st.pan = { sx, sy, cam: c }; return; }
    if (e.button === 2) return;
    if (o.tool === "pen" || o.tool === "hl") { st.mode = "draw"; st.pts = [wx, wy]; st.live = strokeFrom(st.pts, { ...base("stroke"), ...(o.tool === "hl" ? { hl: true } : {}) }); st.rest = [sx, sy]; schedule(); return; }
    if (o.tool === "eraser") { st.mode = "erase"; st.erased = new Set(); eraseAt(wx, wy); return; }
    if (SHAPES.includes(o.tool)) {
      st.mode = "shape";
      st.live = { ...base(o.tool as Kind), x: wx, y: wy, w: 0, h: 0, ...(o.tool === "frame" ? { text: "", fs: 16 } : {}) };
      if (o.tool === "line" || o.tool === "arrow") { const h = holdAt(list(), wx, wy, tol() * 1.5); if (h) { st.live.from = h; st.holds = [h[0]]; } }
      return;
    }
    if (o.tool === "text") {
      const target = topAt(list(), wx, wy, tol());
      if (target && (target.kind === "text" || target.kind === "sticky")) startEdit(target, false);
      else startEdit(newText(wx, wy), true);
      return;
    }
    if (o.tool === "sticky") { startEdit({ ...base("sticky"), x: wx - 100, y: wy - 100, w: 200, h: 200, text: "", fs: 20 }, true); return; }
    // Select tool.
    const hIdx = handleAt(sx, sy);
    if (hIdx >= 0) { st.mode = "resize"; st.handle = hIdx; st.orig = [room.board.els[o.sel[0]]]; return; }
    const target = topAt(list(), wx, wy, tol());
    if (target) {
      let next = o.sel;
      if (e.shiftKey) next = o.sel.includes(target.id) ? o.sel.filter((x) => x !== target.id) : [...o.sel, target.id];
      else if (!o.sel.includes(target.id)) next = [target.id];
      setSel(next);
      opts.current.sel = next;
      st.mode = "move";
      st.orig = next.map((id) => room.board.els[id]).filter(Boolean);
      return;
    }
    if (!e.shiftKey) { setSel([]); opts.current.sel = []; }
    st.mode = "marquee"; st.marquee = normBox(wx, wy, wx, wy);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const [sx, sy] = local(e), c = camRef.current, st = g.current;
    const [wx, wy] = toWorld(c, sx, sy);
    const now = performance.now();
    if (now - lastCursor.current > 60 && room.peers.size) { lastCursor.current = now; room.sendCursor(wx, wy); }
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: sx, y: sy });
    if (!st.mode) {
      const o = opts.current;
      if (e.pointerType === "mouse" && (o.tool === "select" || o.showAuthors)) {
        const h = topAt(list(), wx, wy, tol());
        if (h?.id !== hover?.id || (h && (Math.abs(sx - (hover?.sx ?? 0)) > 30 || Math.abs(sy - (hover?.sy ?? 0)) > 30))) setHover(h ? { id: h.id, sx, sy } : null);
      }
      if (canvas.current) {
        canvas.current.style.cursor = space.current || o.tool === "hand" ? "grab"
          : o.tool === "select" ? (handleAt(sx, sy) >= 0 ? "nwse-resize" : topAt(list(), wx, wy, tol()) ? "move" : "default")
          : o.tool === "text" ? "text" : "crosshair";
      }
      return;
    }
    if (hover) setHover(null);
    const [x0, y0] = st.start;
    switch (st.mode) {
      case "pinch": {
        if (pointers.current.size < 2 || !st.pinch) return;
        const [a, b] = [...pointers.current.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const p = st.pinch, z = Math.min(5, Math.max(0.1, p.cam.z * (d / p.d)));
        const [wx0, wy0] = toWorld(p.cam, p.mx, p.my);
        setCam({ z, x: wx0 - mx / z, y: wy0 - my / z });
        return;
      }
      case "pan": { const p = st.pan!; setCam({ ...p.cam, x: p.cam.x - (sx - p.sx) / p.cam.z, y: p.cam.y - (sy - p.sy) / p.cam.z }); return; }
      case "draw": {
        if (st.fixed) return;
        // The pen rests at the end of a shape: it becomes the clean shape at once.
        if (Math.hypot(sx - st.rest[0], sy - st.rest[1]) > 4) {
          st.rest = [sx, sy]; clearTimeout(st.timer);
          st.timer = window.setTimeout(() => {
            const s = g.current === st && st.mode === "draw" ? recognise(st.pts) : null;
            if (!s || !st.live || (st.live.hl && s.kind !== "line")) return;
            st.fixed = s; st.live = tidy(s, st.live); navigator.vibrate?.(12); schedule();
          }, HOLD_MS);
        }
        const evs = e.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const ce of evs.length ? evs : [e.nativeEvent]) { const [px, py] = toWorld(c, ...local(ce)); st.pts.push(px, py); }
        st.live = strokeFrom(st.pts, st.live!);
        break;
      }
      case "erase": eraseAt(wx, wy); break;
      case "shape": {
        let dx = wx - x0, dy = wy - y0;
        const k = st.live!.kind;
        if (e.shiftKey) [dx, dy] = constrain(k, dx, dy);
        if (k === "line" || k === "arrow") {
          const h = e.shiftKey ? null : holdAt(list(), wx, wy, tol() * 1.5, st.live!.from?.[0]);
          st.holds = [st.live!.from?.[0], h?.[0]].filter((x): x is string => !!x);
          st.live = pulled({ ...st.live!, x: x0, y: y0, w: dx, h: dy, to: h ?? undefined }, (id) => room.board.els[id]);
          break;
        }
        st.live = { ...st.live!, x: Math.min(x0, x0 + dx), y: Math.min(y0, y0 + dy), w: Math.abs(dx), h: Math.abs(dy) };
        break;
      }
      case "move": {
        let dx = wx - x0, dy = wy - y0;
        if (!st.moved && Math.hypot(dx, dy) * c.z < 3) return;
        st.moved = true;
        const mine = new Set(st.orig.map((x) => x.id)), solid = st.orig.filter(linesUp);
        st.guides = [];
        if (solid.length && !e.altKey) {
          const b = union(solid.map(boxOf))!, view = viewBox(c, size.current.w, size.current.h);
          const others = list().filter((x) => !mine.has(x.id) && !x.lock && linesUp(x)).map(boxOf).filter((x) => intersects(x, view)).slice(-200);
          const s = lineUp({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy }, others, 6 / c.z);
          dx += s.dx; dy += s.dy; st.guides = s.guides;
        }
        // An arrow dragged away from what it held lets go of it.
        const free = (h?: El["from"]) => (h && mine.has(h[0]) ? h : undefined);
        st.preview = withLines(new Map(st.orig.map((el) => [el.id, { ...moved(el, dx, dy), ...(el.from || el.to ? { from: free(el.from), to: free(el.to) } : {}) }])));
        break;
      }
      case "resize": {
        const el = st.orig[0];
        st.moved = true;
        if (st.handle >= 4) {
          const ex = el.x + el.w, ey = el.y + el.h;
          let next: El;
          if (st.handle === 4) { let [dx, dy] = [ex - wx, ey - wy]; if (e.shiftKey) [dx, dy] = constrain(el.kind, dx, dy); next = { ...el, x: ex - dx, y: ey - dy, w: dx, h: dy }; }
          else { let [dx, dy] = [wx - el.x, wy - el.y]; if (e.shiftKey) [dx, dy] = constrain(el.kind, dx, dy); next = { ...el, w: dx, h: dy }; }
          const end = st.handle === 4 ? "from" : "to", hold = e.shiftKey ? null : holdAt(list(), wx, wy, tol() * 1.5, (end === "from" ? el.to : el.from)?.[0]);
          next = pulled({ ...next, [end]: hold ?? undefined }, (id) => room.board.els[id]);
          st.holds = hold ? [hold[0]] : [];
          st.preview = new Map([[el.id, next]]);
          break;
        }
        const b = bounds(el);
        const fx = st.handle === 0 || st.handle === 3 ? b.x1 : b.x0, fy = st.handle === 0 || st.handle === 1 ? b.y1 : b.y0;
        let dx = wx - fx, dy = wy - fy;
        if (e.shiftKey || el.kind === "image" || el.tex) {
          const r = (b.x1 - b.x0) / Math.max(1, b.y1 - b.y0);
          if (Math.abs(dx) / r > Math.abs(dy)) dy = (Math.sign(dy || 1) * Math.abs(dx)) / r; else dx = Math.sign(dx || 1) * Math.abs(dy) * r;
        }
        let next = resized(el, normBox(fx, fy, fx + dx, fy + dy));
        if (el.tex) { const fs = Math.min(200, Math.max(8, ((el.fs ?? 28) * Math.abs(dx)) / Math.max(1, el.w))), s = mathSize(el.text ?? "", fs, mathMeasure); next = { ...el, fs, ...s, x: dx < 0 ? fx - s.w : fx, y: dy < 0 ? fy - s.h : fy }; }
        else if (next.kind === "text") next = { ...next, h: textHeight(next) };
        st.preview = withLines(new Map([[el.id, next]]));
        break;
      }
      case "marquee": st.marquee = normBox(x0, y0, wx, wy); break;
    }
    schedule();
  };

  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    const st = g.current;
    if (st.mode === "pinch") {
      if (pointers.current.size === 0) st.mode = null;
      else { const p = [...pointers.current.values()][0]; st.mode = "pan"; st.pan = { sx: p.x, sy: p.y, cam: camRef.current }; }
      return;
    }
    const mode = st.mode;
    clearTimeout(st.timer);
    if (mode === "draw" && st.live && st.pts.length) {
      const { kind: _k, x: _x, y: _y, w: _w, h: _h, pts: _p, ...look } = st.live, raw = strokeFrom(thinPts(st.pts, 1.5 / camRef.current.z), look);
      commit([{ b: null, a: raw }]);
      if (st.fixed) replaceBy(raw.id, st.fixed); // two steps, so one undo gives back what was drawn
      else if (!raw.hl) { const s = recognise(st.pts); if (s && s.kind !== "line" && Math.min(raw.w, raw.h) * camRef.current.z > 56) setOffer({ id: raw.id, shape: s }); }
    } else if (mode === "shape" && st.live) {
      let el = st.live;
      const line = el.kind === "line" || el.kind === "arrow";
      if (Math.abs(el.w) * camRef.current.z < 4 && Math.abs(el.h) * camRef.current.z < 4) {
        // A click with a shape tool drops a shape of a usual size.
        const [x, y] = st.start, [w, h] = el.kind === "frame" ? [480, 320] : line ? [160, 0] : [140, 100];
        el = line ? { ...el, x, y, w, h, from: undefined, to: undefined } : { ...el, x: x - w / 2, y: y - h / 2, w, h };
      }
      if (el.kind === "frame") el = { ...el, text: t("board.frameName") };
      commit([{ b: null, a: el }]);
      if (el.kind === "frame") { setToolState("select"); setSel([el.id]); }
    } else if ((mode === "move" || mode === "resize") && st.moved && st.preview.size) {
      commitMap(st.preview);
    } else if (mode === "marquee" && st.marquee) {
      const m = st.marquee;
      const inside = list().filter((x) => { if (x.lock) return false; const b = bounds(x); return b.x0 >= m.x0 && b.x1 <= m.x1 && b.y0 >= m.y0 && b.y1 <= m.y1; }).map((x) => x.id);
      if (inside.length) setSel((s) => (e.shiftKey ? [...new Set([...s, ...inside])] : inside));
    } else if (mode === "erase" && st.erased.size) {
      commit([...st.erased].map((id) => room.board.els[id]).filter(Boolean).map((b) => ({ b, a: null })));
    }
    g.current = idle();
    schedule();
  };

  const dbl = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const [wx, wy] = toWorld(camRef.current, ...local(e));
    const target = topAt(list(), wx, wy, tol());
    if (target && (target.kind === "text" || target.kind === "sticky" || target.kind === "frame")) startEdit(target, false);
    else if (!target && opts.current.tool === "select") startEdit(newText(wx, wy), true);
  };

  // ---------- text editing ----------
  const finishEdit = () => {
    const ed = opts.current.edit;
    if (!ed) return;
    opts.current.edit = null;
    setEdit(null);
    const text = (textRef.current?.value ?? ed.text).replace(/\s+$/, "").slice(0, 4000);
    if (!text && ed.el.kind !== "frame") {
      if (!ed.isNew) commit([{ b: ed.el, a: null }]);
      return;
    }
    if (!ed.isNew && text === (ed.el.text ?? "")) return;
    const el: El = { ...ed.el, text };
    if (el.kind === "text") {
      // Short text gets a box that fits it; long text wraps at the box width.
      if (ed.isNew) { const m = measurer(el.fs ?? 20); el.w = Math.min(480, Math.max(40, ...text.split("\n").map((l) => m(l) + 4))); }
      el.h = textHeight(el);
    } else if (el.kind === "sticky") el.h = Math.max(el.h, textHeight(el));
    if (ed.isNew) commit([{ b: null, a: el }]); else commitMap(new Map([[el.id, el]]));
    if (opts.current.tool === "text" || opts.current.tool === "sticky") setToolState("select");
  };
  useEffect(() => { if (edit) setTimeout(() => textRef.current?.focus(), 0); }, [edit?.el.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- selection actions ----------
  const selected = () => opts.current.sel.map((id) => room.board.els[id]).filter(Boolean);
  const del = () => { const s = selected(); if (!s.length) return; commit(s.map((b) => ({ b, a: null }))); setSel([]); };
  const duplicate = (from = selected(), dx = 24) => {
    if (!from.length) return;
    let z = topZ(room.board);
    const now = Date.now();
    const ids = new Map(from.map((x) => [x.id, crypto.randomUUID() as string])), px = pageX(opts.current.page) - pageX(pageOf(from[0])); // pasted on the page that is open
    const hold = (h?: El["from"]): El["from"] => (h && ids.has(h[0]) ? [ids.get(h[0])!, h[1], h[2]] : undefined);
    const copies = from.map(({ ed: _ed, ...x }) => ({ ...moved(x, dx + px, dx), ...(x.from || x.to ? { from: hold(x.from), to: hold(x.to) } : {}), id: ids.get(x.id)!, z: ++z, by: room.author, at: now, up: now }));
    commit(copies.map((a) => ({ b: null, a })));
    setToolState("select");
    setSel(copies.map((x) => x.id));
  };
  const reorder = (front: boolean) => {
    const s = selected().sort((a, b) => a.z - b.z);
    if (!s.length) return;
    let z = front ? topZ(room.board) : bottomZ(room.board) - s.length - 1;
    commit(s.map((b) => ({ b, a: { ...b, z: ++z } })));
  };
  const recolor = (i: number) => {
    setColor(i);
    const s = selected().filter((x) => x.kind !== "image");
    if (s.length) commit(s.map((b) => ({ b, a: { ...b, c: i } })));
  };
  const rewidth = (i: number) => {
    setWidth(i);
    const s = selected().filter((x) => !["text", "sticky", "image"].includes(x.kind));
    if (s.length) commit(s.map((b) => ({ b, a: { ...b, sw: WIDTHS[i] } })));
  };

  /** The drawn path gives way to the clean shape. */
  const replaceBy = (id: string, s: Shape) => {
    const b = room.board.els[id]; if (!b) return;
    const now = Date.now();
    commit([{ b, a: null }, { b: null, a: { ...tidy(s, b), id: crypto.randomUUID(), at: now, up: now, ed: undefined } }]);
    setOffer(null);
  };
  const lockSel = () => { const s = selected(); commit(s.map((b) => ({ b, a: { ...b, lock: true } }))); setSel([]); toast(t("board.locked")); };
  const lockedHere = () => list().filter((e) => e.lock);
  const unlock = () => { const s = lockedHere(); setMenu(null); commit(s.map((b) => ({ b, a: { ...b, lock: undefined } }))); setToolState("select"); setSel(s.map((e) => e.id)); };
  /** The middle of the view, or right under what is drawn there: a new item never lands on top of others. Locked pages are for writing on. */
  const spot = (w: number, h: number): [number, number] => {
    const [x, y] = toWorld(camRef.current, size.current.w / 2, size.current.h / 2), taken = list().filter((e) => !e.lock).map(bounds);
    const at = (cy: number): Box => ({ x0: x - w / 2, y0: cy - h / 2, x1: x + w / 2, y1: cy + h / 2 });
    let cy = y;
    for (let i = 0; i < 200; i++) { const hit = taken.filter((b) => intersects(b, at(cy))); if (!hit.length) break; cy = Math.max(...hit.map((b) => b.y1)) + h / 2 + 24; }
    return [x, cy];
  };
  /** Moves the view only when the new items are not all in it. */
  const reveal = (els: El[]) => {
    const { w, h } = size.current, v = viewBox(camRef.current, w, h), b = union(els.map(bounds))!, m = 56 / camRef.current.z;
    if (b.x0 >= v.x0 && b.x1 <= v.x1 && b.y0 >= v.y0 + m && b.y1 <= v.y1 - m * 2.6) return;
    setCam(b.x1 - b.x0 > v.x1 - v.x0 || b.y1 - b.y0 > v.y1 - v.y0 - m * 3 ? fitCam(b, w, h, 70) : { ...camRef.current, x: (b.x0 + b.x1) / 2 - w / 2 / camRef.current.z, y: (b.y0 + b.y1) / 2 - h / 2 / camRef.current.z });
  };
  const putTemplate = (k: Template) => {
    setMenu(null);
    let z = topZ(room.board);
    const b0 = union(template(k, 0, 0, () => "x").map((p) => boxOf({ ...p, sw: 2 } as El)))!, [cx, cy] = spot(b0.x1 - b0.x0, b0.y1 - b0.y0);
    const els = template(k, cx - (b0.x0 + b0.x1) / 2, cy - (b0.y0 + b0.y1) / 2, () => crypto.randomUUID()).map((p): El => {
      const { fill: _f, ...b } = base(p.kind), el: El = { ...b, sw: 2, ...p, z: ++z };
      return el.tex ? { ...el, ...mathSize(el.text ?? "", el.fs ?? 20, mathMeasure) } : el;
    });
    commit(els.map((a) => ({ b: null, a })));
    setToolState("select"); setSel(els.map((e) => e.id));
    reveal(els);
  };
  const putMath = (src: string) => {
    const old = math?.el, fs = old?.fs ?? 28, s = mathSize(src, fs, mathMeasure);
    setMath(null);
    if (old) { const el = { ...(room.board.els[old.id] ?? old), text: src, ...s }; commitMap(new Map([[el.id, el]])); return; }
    const [cx, cy] = spot(s.w, s.h), { fill: _f, ...b } = base("text"), el: El = { ...b, x: cx - s.w / 2, y: cy - s.h / 2, ...s, text: src, fs, tex: true };
    commit([{ b: null, a: el }]); setToolState("select"); setSel([el.id]); reveal([el]);
  };

  // ---------- PDF ----------
  const addPdf = async (file: Blob) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer()), n = await pdfLength(bytes), p = { bytes, n, from: 1, to: Math.min(n, PDF_PAGES), busy: 0 };
      if (n > PDF_PAGES) setPdf(p); else await putPdf(p);
    } catch { setPdf(null); toast(t("board.pdfFailed")); }
  };
  const putPdf = async (p: NonNullable<typeof pdf>) => {
    setPdf({ ...p, busy: 1 });
    if (list().length) goPage(pageCount(room.board)); // the exam gets a page of its own
    const x = pageX(opts.current.page) - 400, done: Change[] = [];
    let y = 0, z = bottomZ(room.board) - PDF_PAGES - 1;
    try {
      await pdfPictures(p.bytes, p.from, p.to, (img) => {
        const { fill: _f, ...b } = base("image"), h = (800 * img.h) / img.w, ch = { b: null, a: { ...b, x, y, w: 800, h, src: img.src, z: ++z, lock: true } as El };
        apply([ch], true); done.push(ch); y += h + 24;
        if (done.length === 1) { const { w } = size.current, zoom = Math.min(1, (w - 24) / 800); setCam({ z: zoom, x: x + 400 - w / 2 / zoom, y: -56 / zoom }); }
        setPdf({ ...p, busy: done.length + 1 });
      });
    } finally { if (done.length) { hist.current.undo.push(done); hist.current.redo = []; } setPdf(null); }
    setToolState("pen"); toast(t("board.pdfAdded", { count: done.length }), 5000);
  };
  const addFile = (f: File, at?: [number, number]) => void (f.type === "application/pdf" || /\.pdf$/i.test(f.name) ? addPdf(f) : addImage(f, at));

  // ---------- images and paste ----------
  const addImage = async (file: Blob, at?: [number, number]) => {
    const img = await shrinkImage(file);
    if (!img) { toast(t("board.imageTooBig")); return; }
    const { w: vw, h: vh } = size.current, c = camRef.current;
    const [cx, cy] = at ?? toWorld(c, vw / 2, vh / 2);
    const s = Math.min(1, 480 / Math.max(img.w, img.h)) / c.z;
    const w = img.w * s, h = img.h * s;
    const el: El = { ...base("image"), x: cx - w / 2, y: cy - h / 2, w, h, src: img.src };
    commit([{ b: null, a: el }]);
    setToolState("select"); setSel([el.id]);
  };
  const pasteRef = useRef<(e: ClipboardEvent) => void>(() => {});
  pasteRef.current = (e: ClipboardEvent) => {
    if (!host || !host.contains(document.activeElement) || opts.current.edit) return;
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/") || f.type === "application/pdf");
    if (file) { e.preventDefault(); addFile(file); return; }
    if (clip.current.length) { e.preventDefault(); pasteN.current++; duplicate(clip.current, 24 * pasteN.current); return; }
    const text = e.clipboardData?.getData("text/plain")?.trim();
    if (text) {
      e.preventDefault();
      const { w: vw, h: vh } = size.current, [cx, cy] = toWorld(camRef.current, vw / 2, vh / 2);
      const el: El = { ...newText(cx - 160, cy), text: text.slice(0, 4000) };
      commit([{ b: null, a: { ...el, h: textHeight(el) } }]);
    }
  };
  useEffect(() => {
    const paste = (e: ClipboardEvent) => pasteRef.current(e);
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);

  // ---------- camera ----------
  const zoomBy = (f: number) => { const { w, h } = size.current; setCam(zoomAt(camRef.current, f, w / 2, h / 2)); };
  const reset100 = () => { const { w, h } = size.current, c = camRef.current; setCam(zoomAt(c, 1 / c.z, w / 2, h / 2)); };
  const fit = () => { const { w, h } = size.current; const b = pageBox(); setCam(b ? fitCam(b, w, h) : { x: pageX(opts.current.page) - w / 2, y: -h / 2, z: 1 }); };
  const miniDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const el = mini.current!;
    const go = (ev: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect(), m = miniMap.current, c = camRef.current, { w, h } = size.current;
      const wx = (ev.clientX - r.left - m.ox) / m.s, wy = (ev.clientY - r.top - m.oy) / m.s;
      setCam({ ...c, x: wx - w / 2 / c.z, y: wy - h / 2 / c.z });
    };
    e.stopPropagation();
    el.setPointerCapture(e.pointerId);
    go(e);
    const mv = (ev: PointerEvent) => go(ev);
    const end = () => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end); };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  // ---------- keyboard ----------
  const key = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("textarea, input, select, button, [role=menu]")) { if (e.key === "Escape") setMenu(null); return; }
    const mod = e.ctrlKey || e.metaKey;
    if (e.code === "Space") { e.preventDefault(); space.current = true; if (canvas.current) canvas.current.style.cursor = "grab"; return; }
    if (mod && e.code === "KeyZ") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.code === "KeyY") { e.preventDefault(); redo(); return; }
    if (mod && e.code === "KeyD") { e.preventDefault(); duplicate(); return; }
    if (mod && e.code === "KeyC") { const s = selected(); if (s.length) { clip.current = s; pasteN.current = 0; } return; }
    if (mod && e.code === "KeyX") { const s = selected(); if (s.length) { clip.current = s; pasteN.current = 0; del(); } return; }
    if (mod && e.code === "KeyA") { e.preventDefault(); setToolState("select"); setSel(list().filter((x) => !x.lock).map((x) => x.id)); return; }
    if (e.key === "PageDown" || e.key === "PageUp") { e.preventDefault(); const p = opts.current.page + (e.key === "PageDown" ? 1 : -1); if (p < pages) goPage(p); return; }
    if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoomBy(1.2); return; }
    if (mod && e.key === "-") { e.preventDefault(); zoomBy(1 / 1.2); return; }
    if (mod && e.key === "0") { e.preventDefault(); reset100(); return; }
    if (mod || e.altKey) return;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); del(); return; }
    if (e.key === "Escape") { if (menu) setMenu(null); else if (opts.current.sel.length) setSel([]); else if (full) setFull(false); return; }
    if (e.key === "]") { reorder(true); return; }
    if (e.key === "[") { reorder(false); return; }
    if (e.shiftKey && e.code === "Digit1") { fit(); return; }
    if (e.key === "+" || e.key === "=") { zoomBy(1.2); return; }
    if (e.key === "-") { zoomBy(1 / 1.2); return; }
    if (e.key === "Enter" && opts.current.sel.length === 1) {
      const el = room.board.els[opts.current.sel[0]];
      if (el && (el.kind === "text" || el.kind === "sticky" || el.kind === "frame")) { e.preventDefault(); startEdit(el, false); }
      return;
    }
    const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (arrow && opts.current.sel.length) {
      e.preventDefault();
      const step = (e.shiftKey ? 20 : 2) / camRef.current.z;
      commitMap(new Map(selected().map((b) => [b.id, moved(b, arrow[0] * step, arrow[1] * step)])));
      return;
    }
    const tl = TOOLS.find((x) => x.code === e.code);
    if (tl) { e.preventDefault(); setTool(tl.id); }
  };
  const keyUp = (e: React.KeyboardEvent) => { if (e.code === "Space") { space.current = false; if (canvas.current) canvas.current.style.cursor = ""; } };

  // ---------- export ----------
  const exportBox = () => pageBox() ?? viewBox(camRef.current, size.current.w, size.current.h);
  const renderPng = async () => {
    const els = list(), b = exportBox(), pad = 32;
    await Promise.all(els.filter((x) => x.kind === "image").map((x) => new Promise<void>((ok) => { if (imageFor(x, () => ok())) ok(); else setTimeout(ok, 1500); })));
    const W = b.x1 - b.x0 + pad * 2, H = b.y1 - b.y0 + pad * 2;
    const s = Math.min(2, 8000 / W, 8000 / H);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(W * s)); out.height = Math.max(1, Math.round(H * s));
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = PAPER.light; ctx.fillRect(0, 0, out.width, out.height);
    ctx.setTransform(s, 0, 0, s, (pad - b.x0) * s, (pad - b.y0) * s);
    for (const e of els) drawEl(ctx, e, false, () => {});
    return out.toDataURL("image/png");
  };
  const exportPng = async () => { setMenu(null); download(await renderPng(), "havruta-board.png"); };
  const exportSvg = () => {
    setMenu(null);
    const url = URL.createObjectURL(new Blob([toSVG(list(), exportBox(), 24, (s, x, y, fs, c) => mathSvg(s, x, y, fs, c, mathMeasure))], { type: "image/svg+xml" }));
    download(url, "havruta-board.svg");
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const exportPdf = async () => {
    setMenu(null);
    // Open the window first, while the click still counts, then fill it.
    const w = window.open("", "_blank");
    if (!w) { toast(t("board.popupBlocked")); return; }
    const src = await renderPng();
    w.document.title = t("board.title");
    const style = w.document.createElement("style");
    style.textContent = "@page{margin:10mm}html,body{margin:0;background:#fff}img{display:block;max-width:100%;max-height:96vh;margin:auto}";
    w.document.head.appendChild(style);
    const img = w.document.createElement("img");
    img.alt = t("board.title");
    img.onload = () => setTimeout(() => w.print(), 150);
    img.src = src;
    w.document.body.appendChild(img);
  };

  // ---------- render ----------
  const count = list().length;
  const stats = useMemo(() => authors(room.board), [room.board]);
  const nameOf = (id: string, name: string) => (id && id === room.author.id ? t("board.me") : name || t("board.someone"));
  const hovered = hover ? room.board.els[hover.id] : undefined;
  const one = sel.length === 1 ? room.board.els[sel[0]] : undefined;
  const cursors = [...room.cursors.entries()].filter(([, c]) => Date.now() - c.at < 8000 && pageOf({ x: c.x, w: 0 }) === page);
  const dark = isDark();
  const btn = "flex h-10 w-9 min-w-0 items-center justify-center rounded-xl text-base transition-colors duration-150 disabled:opacity-40 sm:w-10 sm:shrink-0";
  const on = "bg-brand-700 text-white shadow-sm";
  const off = "text-slate-700 hover:bg-slate-100";
  const pill = "card rounded-2xl bg-white/95 p-1 shadow-lg backdrop-blur-sm";
  const tagFor = (el: El) => {
    const who = t("board.writtenBy", { name: nameOf(el.by.id, el.by.name), time: hhmm(el.at, lang) });
    return el.ed && el.ed !== el.by.name ? `${who} · ${t("board.editedBy", { name: el.ed })}` : who;
  };
  const edStyle = (() => {
    if (!edit) return null;
    const el = edit.el, fs = (el.fs ?? 20) * cam.z;
    if (el.kind === "frame") {
      const [sx, sy] = toScreen(cam, el.x, el.y - (el.fs ?? 16) * 1.7);
      return { left: sx, top: sy, width: Math.max(160, el.w * cam.z), fontSize: fs, fontWeight: 600, height: fs * 1.6, color: inkOf(el.c, dark) } as React.CSSProperties;
    }
    const [sx, sy] = toScreen(cam, el.x, el.y);
    const sticky = el.kind === "sticky";
    return {
      left: sx, top: sy, width: el.w * cam.z, minHeight: sticky ? el.h * cam.z : fs * LH + 4, fontSize: fs, padding: sticky ? 12 * cam.z : 0, lineHeight: LH,
      background: sticky ? STICKY[el.c] ?? STICKY[0] : "transparent", color: sticky ? "#1f2937" : inkOf(el.c, dark), borderRadius: 6,
    } as React.CSSProperties;
  })();
  const menuItem = "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-sm text-slate-700 hover:bg-slate-50";

  const toolBtn = (id: Tool, cls = "") => {
    const x = TOOLS.find((q) => q.id === id)!;
    return <button key={id} type="button" className={`${btn} ${tool === id ? on : off} ${cls}`} aria-pressed={tool === id} title={`${t(`board.tool.${id}`)} (${x.key})`} aria-label={t(`board.tool.${id}`)} onClick={() => setTool(id)}><AppIcon n={x.icon} /></button>;
  };
  const act = (icon: string, label: string, run: () => void, extra: { cls?: string; disabled?: boolean; hint?: string; pressed?: boolean } = {}) => (
    <button type="button" className={`${btn} ${extra.pressed ? on : off} ${extra.cls ?? ""}`} onClick={run} disabled={extra.disabled} aria-pressed={extra.pressed} title={extra.hint ? `${label} (${extra.hint})` : label} aria-label={label}><AppIcon n={icon} /></button>
  );
  const shape = TOOLS.find((x) => x.id === tool && EXTRA.includes(x.id));
  const toggle = (m: "shapes" | "style" | "more") => setMenu(menu === m ? null : m);
  const ink = (i: number) => (tool === "sticky" || one?.kind === "sticky" ? STICKY[i] : inkOf(i, dark));
  const swatch = (i: number, cls = "h-9 w-9") => (
    <button key={i} type="button" aria-label={t("board.color", { n: i + 1 })} aria-pressed={color === i} onClick={() => recolor(i)}
      className={`flex shrink-0 items-center justify-center rounded-full transition ${cls} ${color === i ? "ring-2 ring-brand-600" : "hover:bg-slate-100"}`}>
      <span className="h-5 w-5 rounded-full ring-1 ring-black/10" style={{ background: ink(i) }} />
    </button>
  );
  const sep = <span className="mx-0.5 hidden h-6 w-px shrink-0 bg-slate-200 sm:block" aria-hidden />;
  const redoBtn = act("redo", t("board.redo"), redo, { disabled: !hist.current.redo.length, hint: "Ctrl+Shift+Z" });

  const board = (
    <div className={full ? "fixed inset-0 z-[70] bg-slate-50" : ""} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? t("board.title") : undefined}>
      <div ref={setHost} data-board tabIndex={0} onKeyDown={key} onKeyUp={keyUp} style={full ? undefined : { height: height ?? 560 }}
        onDragOver={(e) => { if ([...e.dataTransfer.items].some((x) => x.type.startsWith("image/") || x.type === "application/pdf")) e.preventDefault(); }}
        onDrop={(e) => { const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/") || x.type === "application/pdf"); if (!f) return; e.preventDefault(); addFile(f, toWorld(camRef.current, ...local(e))); }}
        className={`relative overflow-hidden outline-none ${full ? "h-full" : "rounded-2xl border border-slate-200 shadow-sm"}`}>
        <canvas ref={canvas} role="img" aria-label={t("board.aria", { n: count })} className="absolute inset-0 block h-full w-full touch-none select-none"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={dbl} onContextMenu={(e) => e.preventDefault()}
          onPointerLeave={() => { setHover(null); if (room.peers.size) room.sendCursor(null); }} />
        {count === 0 && !edit && <p className="pointer-events-none absolute inset-x-0 top-1/3 px-6 text-center text-sm text-slate-500">{t("board.emptyHint")}</p>}
        {/* Other people's pointers */}
        {cursors.map(([id, c]) => {
          const [sx, sy] = toScreen(cam, c.x, c.y);
          if (sx < -20 || sy < -20 || sx > size.current.w + 20 || sy > size.current.h + 20) return null;
          return (
            <div key={id} className="pointer-events-none absolute top-0 z-10 transition-transform duration-75 ease-linear" style={{ left: 0, transform: `translate(${sx}px, ${sy}px)` }} aria-hidden>
              <svg width="16" height="18" viewBox="0 0 16 18"><path d="M1 1l5.5 15 2.2-6.3L15 7.5z" fill={c.color} stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" /></svg>
              <span className="absolute top-4 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium text-white shadow-sm" style={{ left: 12, background: c.color }}>{c.name || t("board.someone")}</span>
            </div>
          );
        })}
        {/* Who wrote it */}
        {hovered && hover && !edit && (
          <div className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-xs text-white shadow" style={{ left: Math.max(4, Math.min(hover.sx + 14, size.current.w - 240)), top: Math.max(4, hover.sy - 30) }}>
            <span className="me-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: hovered.by.color }} />{tagFor(hovered)}
          </div>
        )}
        {one && !hover && !g.current.mode && !edit && (() => {
          const b = bounds(one), [sx, sy] = toScreen(cam, b.x0, b.y0);
          if (sy < 34 || sy > size.current.h) return null;
          return (
            <div className="pointer-events-none absolute z-10 max-w-[80%] truncate rounded-md bg-white/95 px-1.5 py-0.5 text-[11px] text-slate-600 shadow-sm ring-1 ring-slate-200" style={{ left: Math.max(4, Math.min(sx, size.current.w - 220)), top: sy - 32 }}>
              <span className="me-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: one.by.color }} />{tagFor(one)}
            </div>
          );
        })()}
        {/* Text editor */}
        {edit && edStyle && (
          <textarea ref={textRef} dir="auto" defaultValue={edit.text} rows={1}
            placeholder={edit.el.kind === "frame" ? t("board.frameName") : t("board.textPlaceholder")} aria-label={t("board.textPlaceholder")}
            className="absolute z-20 resize-none overflow-hidden border-0 bg-transparent p-0 ring-2 ring-brand-300 outline-none placeholder:text-slate-400"
            style={{ ...edStyle, fontFamily: FONT }}
            onInput={(e) => { const ta = e.currentTarget; ta.style.height = "auto"; ta.style.height = `${ta.scrollHeight}px`; }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey || edit.el.kind === "frame"))) { e.preventDefault(); finishEdit(); host?.focus(); }
            }}
            onBlur={finishEdit} />
        )}
        {/* Corners: view on one side, people and full screen on the other */}
        <div className="absolute start-2 top-2 z-10 flex items-center gap-2">
          <div role="group" aria-label={t("board.pages")} data-board-pages className={`flex items-center ${pill}`}>
            {page > 0 && act("prev", t("board.prevPage"), () => goPage(page - 1), { hint: "Page Up" })}
            {pages > 1 && <span className="whitespace-nowrap px-1 text-xs tabular-nums text-slate-700" aria-live="polite"><span className="max-sm:sr-only">{t("board.pageOf", { n: page + 1, all: pages })}</span><span aria-hidden dir="ltr" className="sm:hidden">{page + 1}/{pages}</span></span>}
            {page < pages - 1 ? act("next", t("board.nextPage"), () => goPage(page + 1), { hint: "Page Down" }) : <button type="button" disabled={page + 1 >= MAX_PAGES} onClick={() => goPage(page + 1)} title={t("board.newPage")} aria-label={t("board.newPage")} className={`flex h-10 items-center gap-1 rounded-xl px-2 text-xs disabled:opacity-40 ${off}`}><AppIcon n="plus" />{pages === 1 && t("board.page")}</button>}
          </div>
          <div className={`!hidden items-center lg:!flex ${pill}`}>
            {act("minus", t("board.zoomOut"), () => zoomBy(1 / 1.2))}
            <button type="button" className={`${btn} ${off} !w-10 text-xs tabular-nums`} onClick={reset100} title={t("board.reset100")} aria-label={t("board.reset100")}>{Math.round(cam.z * 100)}%</button>
            {act("plus", t("board.zoomIn"), () => zoomBy(1.2))}
            {act("fit", t("board.fit"), fit, { hint: "Shift+1" })}
          </div>
        </div>
        <div className="absolute end-2 top-2 z-20 flex items-center gap-2">
          {corner}
          <div className={`flex ${pill}`}>{act(full ? "shrink" : "expand", t(full ? "board.exitFull" : "board.full"), () => setFull(!full))}</div>
        </div>
        {minimap && <canvas ref={mini} className="absolute bottom-16 end-2 z-10 h-[96px] w-[150px] cursor-pointer touch-none rounded-lg border border-slate-200 shadow-sm lg:bottom-2" aria-label={t("board.minimap")} onPointerDown={miniDown} />}
        {pdf && !pdf.busy && (
          <form className={`absolute inset-x-0 top-16 z-30 mx-auto w-72 max-w-[calc(100%-1rem)] animate-pop space-y-2 !p-3 text-sm ${pill}`} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") setPdf(null); }}
            onSubmit={(e) => { e.preventDefault(); void putPdf(pdf).catch(() => { setPdf(null); toast(t("board.pdfFailed")); }); }}>
            <p className="font-medium text-slate-900">{t("board.pdfWhich", { n: pdf.n, max: PDF_PAGES })}</p>
            <div className="flex items-center gap-2">
              {(["from", "to"] as const).map((k) => <label key={k} className="flex flex-1 items-center gap-1.5 text-slate-600">{t(`board.pdf_${k}`)}
                <input type="number" inputMode="numeric" min={k === "to" ? pdf.from : 1} max={k === "to" ? Math.min(pdf.n, pdf.from + PDF_PAGES - 1) : pdf.n} required value={pdf[k] || ""} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-base"
                  onChange={(e) => { const v = Number(e.target.value); setPdf(k === "from" ? { ...pdf, from: v, to: Math.min(pdf.n, Math.max(1, v) + PDF_PAGES - 1) } : { ...pdf, to: v }); }} /></label>)}
            </div>
            <div className="flex justify-end gap-2"><Button type="button" variant="subtle" onClick={() => setPdf(null)}>{t("common.cancel")}</Button><Button type="submit">{t("board.pdfAdd")}</Button></div>
          </form>
        )}
        {pdf && pdf.busy > 0 && <p role="status" className={`absolute inset-x-0 top-16 z-30 mx-auto w-fit !px-4 !py-2 text-sm text-slate-700 ${pill}`}>{t("board.pdfBusy", { n: pdf.busy })}</p>}
        {/* The bar */}
        <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex flex-col items-center gap-2 pb-[env(safe-area-inset-bottom)] [&>*]:pointer-events-auto">
          {math && <Suspense fallback={null}><BoardMath text={math.el?.text ?? ""} color={inkOf(math.el?.c ?? color, dark)} onDone={putMath} onClose={() => { setMath(null); host?.focus(); }} /></Suspense>}
          {offer && !menu && !sel.length && room.board.els[offer.id] && (
            <button type="button" data-board-offer onClick={() => replaceBy(offer.id, offer.shape)} className={`flex min-h-10 animate-pop items-center gap-2 !px-4 text-sm font-medium text-brand-800 ${pill}`}><AppIcon n="sparkles" /> {t("board.tidy", { shape: t(`board.shape.${offer.shape.kind}`) })}</button>
          )}
          {menu === "shapes" && (
            <div role="menu" aria-label={t("board.shapes")} className={`grid animate-pop grid-cols-4 gap-0.5 ${pill}`}>
              {EXTRA.map((id) => { const x = TOOLS.find((q) => q.id === id)!; return (
                <button key={id} type="button" role="menuitemradio" aria-checked={tool === id} onClick={() => setTool(id)} title={x.key}
                  className={`flex min-h-12 w-20 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] ${tool === id ? on : off}`}><span className="text-lg"><AppIcon n={x.icon} /></span>{t(`board.tool.${id}`)}</button>
              ); })}
              <p className="col-span-4 px-2 pt-1.5 text-[11px] font-medium text-slate-500">{t("board.insert")}</p>
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setSel([]); setMath({ el: null }); }} className={`flex min-h-12 w-20 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] ${off}`}><span className="font-serif text-lg italic leading-none">ƒ</span>{t("board.math")}</button>
              <button type="button" role="menuitem" onClick={() => { setMenu(null); fileRef.current?.click(); }} className={`col-span-2 flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] ${off}`}><span className="text-lg"><AppIcon n="image" /></span>{t("board.pictureOrPdf")}</button>
              {TEMPLATES.map((k) => <button key={k} type="button" role="menuitem" onClick={() => putTemplate(k)} className={`flex min-h-12 w-20 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] ${off}`}><span className="text-lg">{TEMPLATE_ICON[k]}</span>{t(`board.template.${k}`)}</button>)}
            </div>
          )}
          {menu === "style" && (
            <div role="group" aria-label={t("board.style")} className={`animate-pop space-y-2 !p-3 ${pill}`}>
              <div className="grid grid-cols-4 gap-1.5 sm:flex">{INK.map((_, i) => swatch(i))}</div>
              <div className="flex items-center gap-1 border-t border-slate-100 pt-2">
                {WIDTHS.map((w, i) => (
                  <button key={w} type="button" aria-label={t("board.width", { n: i + 1 })} aria-pressed={width === i} onClick={() => rewidth(i)} className={`flex h-9 flex-1 items-center justify-center rounded-lg ${width === i ? "bg-brand-100" : "hover:bg-slate-100"}`}>
                    <span className="rounded-full bg-slate-700" style={{ width: 4 + i * 4, height: 4 + i * 4 }} />
                  </button>
                ))}
                <button type="button" className={`flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs ${fill ? "bg-brand-100 text-brand-800" : "text-slate-600 hover:bg-slate-100"}`} aria-pressed={fill} onClick={() => setFill(!fill)}><AppIcon n="half" /> {t("board.fill")}</button>
              </div>
            </div>
          )}
          {menu === "more" && (
            <div role="menu" aria-label={t("common.more")} className={`max-h-[75dvh] w-64 animate-pop overflow-y-auto ${pill}`}>
              {phone && <>
                <button type="button" role="menuitem" className={menuItem} disabled={!hist.current.redo.length} onClick={redo}><AppIcon n="redo" /> {t("board.redo")}</button>
                <button type="button" role="menuitem" className={menuItem} onClick={() => setTool("hand")}><AppIcon n="hand" /> {t("board.tool.hand")}</button>
                <button type="button" role="menuitem" className={menuItem} onClick={() => { fit(); setMenu(null); }}><AppIcon n="fit" /> {t("board.fit")}</button>
              </>}
              <button type="button" role="menuitem" className={menuItem} onClick={() => void exportPng()}><AppIcon n="image" /> {t("board.savePng")}</button>
              <button type="button" role="menuitem" className={menuItem} onClick={exportSvg}><AppIcon n="download" /> {t("board.saveSvg")}</button>
              <button type="button" role="menuitem" className={menuItem} onClick={() => void exportPdf()}><AppIcon n="printer" /> {t("board.pdf")}</button>
              <button type="button" role="menuitemcheckbox" aria-checked={showAuthors} className={menuItem} onClick={() => { setShowAuthors(!showAuthors); setFilter(null); setMenu(null); }}><AppIcon n="users" /> <span className="flex-1">{t("board.authors")}</span>{showAuthors && <AppIcon n="check" />}</button>
              {!phone && <button type="button" role="menuitemcheckbox" aria-checked={minimap} className={menuItem} onClick={() => { setMinimap(!minimap); setMenu(null); }}><AppIcon n="map" /> <span className="flex-1">{t("board.minimap")}</span>{minimap && <AppIcon n="check" />}</button>}
              <div role="group" aria-label={t("board.bg")} className="my-1 flex gap-1 border-y border-slate-100 py-1.5">
                {BGS.map((x) => <button key={x} type="button" role="menuitemradio" aria-checked={bg === x} className={`min-h-9 flex-1 rounded-lg px-1 text-xs ${bg === x ? "bg-brand-100 font-medium text-brand-800" : "text-slate-600 hover:bg-slate-50"}`} onClick={() => setBg(x)}>{t(`board.bg_${x}`)}</button>)}
              </div>
              {lockedHere().length > 0 && <button type="button" role="menuitem" className={menuItem} onClick={unlock}><AppIcon n="unlock" /> {t("board.unlock", { n: lockedHere().length })}</button>}
              {pages > 1 && <button type="button" role="menuitem" className={menuItem} disabled={!count} onClick={() => { setMenu(null); commit(list().map((b) => ({ b, a: null }))); setSel([]); }}><AppIcon n="eraser" /> {t("board.clearPage")}</button>}
              <button type="button" role="menuitem" className={`${menuItem} !text-red-700 hover:!bg-red-50`} disabled={!Object.keys(room.board.els).length} onClick={() => { setMenu(null); if (confirm(t("board.clearConfirm"))) { room.clearDrawing(); hist.current = { undo: [], redo: [] }; setSel([]); } }}><AppIcon n="trash" /> {t("board.clear")}</button>
              <p className="px-2.5 pb-2 pt-1 text-[11px] leading-snug text-slate-500">{t("board.note")}</p>
            </div>
          )}
          {sel.length > 0 && !menu && (
            <div role="toolbar" aria-label={t("board.selected", { n: sel.length })} className={`flex animate-pop items-center ${pill}`}>
              <span className="whitespace-nowrap px-2 text-xs text-slate-600">{t("board.selected", { n: sel.length })}</span>
              {one && !one.tex && (one.kind === "text" || one.kind === "sticky" || one.kind === "frame") && act("pencil", t("board.editText"), () => startEdit(one, false))}
              {one?.tex && act("pencil", t("board.editText"), () => startEdit(one, false))}
              {act("copy", t("board.duplicate"), () => duplicate(), { hint: "Ctrl+D" })}
              {act("front", t("board.front"), () => reorder(true), { hint: "]" })}
              {act("back", t("board.back"), () => reorder(false), { hint: "[" })}
              {act("lock", t("board.lock"), lockSel)}
              {act("trash", t("board.delete"), del, { cls: "!text-red-700", hint: "Delete" })}
            </div>
          )}
          <div role="toolbar" aria-label={t("board.tools")} className={`flex max-w-full items-center gap-0.5 ${pill}`}>
            {toolBtn("select")}{toolBtn("hand", "hidden sm:flex")}{toolBtn("pen")}{toolBtn("hl")}{toolBtn("eraser")}{toolBtn("text")}
            <button type="button" className={`${btn} ${shape ? on : off}`} aria-haspopup="menu" aria-expanded={menu === "shapes"} title={t("board.shapes")} aria-label={t("board.shapes")} onClick={() => toggle("shapes")}><AppIcon n={shape?.icon ?? "shapes"} /></button>
            {sep}
            <span className="hidden items-center lg:flex">{[0, 1, 2, 3, 4].map((i) => swatch(i, "h-8 w-8"))}</span>
            <button type="button" className={`${btn} ${menu === "style" ? "bg-slate-100" : off}`} aria-expanded={menu === "style"} title={t("board.style")} aria-label={t("board.style")} onClick={() => toggle("style")}>
              <span className="flex h-6 w-6 items-center justify-center rounded-full ring-1 ring-slate-300"><span className="rounded-full" style={{ width: 8 + width * 3, height: 8 + width * 3, background: ink(color) }} /></span>
            </button>
            {sep}
            {act("undo", t("board.undo"), undo, { disabled: !hist.current.undo.length, hint: "Ctrl+Z" })}
            <span className="hidden sm:block">{redoBtn}</span>
            <button type="button" className={`${btn} ${menu === "more" ? "bg-slate-100" : off}`} aria-haspopup="menu" aria-expanded={menu === "more"} title={t("common.more")} aria-label={t("common.more")} onClick={() => toggle("more")}><AppIcon n="dots" /></button>
          </div>
        </div>
        <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) addFile(f); e.target.value = ""; }} />
        {/* Authors legend */}
        {showAuthors && stats.length > 0 && (
          <div className="absolute end-2 top-16 z-10 max-h-[45%] w-48 overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-2 text-xs shadow-sm">
            <p className="mb-1 font-medium text-slate-700">{t("board.legend")}</p>
            <button type="button" className={`mb-0.5 flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-start ${!filter ? "bg-brand-50 font-medium" : "hover:bg-slate-50"}`} onClick={() => setFilter(null)}>{t("board.allAuthors")}</button>
            {stats.map((a) => (
              <button key={a.id} type="button" aria-pressed={filter === a.id} className={`flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-start ${filter === a.id ? "bg-brand-50 font-medium" : "hover:bg-slate-50"}`} onClick={() => setFilter(filter === a.id ? null : a.id)}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: a.color }} />
                <span className="min-w-0 flex-1 truncate">{nameOf(a.id === "?" ? "" : a.id, a.name)}</span>
                <span className="tabular-nums text-slate-500">{a.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return full ? createPortal(board, document.body) : board;
}
