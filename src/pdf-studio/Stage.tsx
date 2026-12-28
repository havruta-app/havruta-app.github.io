/**
 * The pages on the screen and everything a hand does on them: pen, fingers, mouse and wheel.
 *
 * Fingers are followed by touch events (moving, pinching, taps with two and three fingers), the pen and the mouse by
 * pointer events. While a tool that draws is chosen the browser is told to leave the page alone; with the hand it scrolls
 * the page itself. What is being drawn lives over the page until the pen is lifted, and then becomes a mark.
 *
 * While a line is written nothing here asks the browser where things are, touches React or draws a piece twice
 * (engine/live.ts). Points are taken from `pointerrawupdate` where there is one, without waiting for the next frame.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Jump } from "./jump";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { PDF_TEXT_CSS } from "../study/pdfjs";
import { toast } from "../components/fx";
import { drawObj, light, onDark } from "./engine/draw";
import { BarrelSwitch, clampZoom, draws, penSeen, PX, realPressure, TapGesture, ZOOM_MIN } from "./engine/gestures";
import { nearLine, Stroke, straight, type InkLook, type Sample } from "./engine/ink";
import { expected, LiveInk, LiveLayer, onSpot, passed, spotOf, type Spot } from "./engine/live";
import { erase, lassoed, newId, setObjs, topAt, type Ink, type Move, type Obj, type Shape } from "./engine/model";
import { along, edgeAt, type Rule } from "./engine/ruler";
import { adjust, dragShape, snap } from "./engine/shapes";
import { Ic } from "./icons";
import { PageView, type PageApi } from "./PageView";
import { hlNow, isGraph, lookOf, penNow, prefs, setPrefs, type Flow, type Tool } from "./prefs";
import { needsPart, nightPage, type Win } from "./render";
import { Ruler, RULER } from "./Ruler";
import type { Session, View } from "./session";

export type Fit = "width" | "page" | null;
export interface Sel { page: string; ids: string[] }
export interface StageApi {
  go: (i: number, y?: number, smooth?: boolean) => void; zoom: (z: number) => void; fit: (f: Fit) => void;
  /** Where something new should go: the page in the middle of the screen and the point on it. */ middle: () => { page: string; x: number; y: number };
  /** Takes marks off the page while they are being moved: the page shows only `rest`. */ lift: (page: string, rest: Obj[]) => void;
  /** Draws them over it, moved. */ live: (page: string, objs: Obj[], m?: Move) => void; /** Everything back as it is in the file. */ drop: (page: string) => void;
  /** The picture of a page as the file shows it. */ base: (page: string) => HTMLCanvasElement | null;
}
const DRAWS: Tool[] = ["pen", "hl", "eraser", "white", "shape", "lasso", "snip"];
const GAP = 14, HOLD_MS = 380, /** Pulling this far past the last page adds one. */ PULL = 110, PULL_WHEEL = 700, END = 118;
interface Act { tool: Tool; page: PageApi; id: number; /** Measured when the pen came down. */ spot: Spot; ink?: LiveInk; /** The time of the last point that was read. */ last: number; ahead: PointerEvent[]; /** An edge of the ruler. */ edge?: NonNullable<ReturnType<typeof edgeAt>>; from?: { o: Shape; x: number; y: number }; x0: number; y0: number; x: number; y: number; stroke?: Stroke; c?: string; loop?: number[]; work?: Obj[]; snapped?: Shape; /** A marker that was held: from now on a straight line. */ level?: boolean; /** The part of the page on the screen. */ win?: Win; hold?: number; hx: number; hy: number; shift: boolean; touch: boolean }

export function Stage({ s, view, tool, sel, setSel, hide, onPage, onZoom, onTap, onSnip, onEdit, children, api, reading, over, night, flow, rtl, ruler, onRuler, onTouch, onMore }: {
  s: Session; view: View; tool: Tool; sel: Sel | null; setSel: (s: Sel | null) => void; hide?: string; reading: boolean; night: boolean;
  onPage: (i: number) => void; onZoom: (z: number, fit: Fit) => void; /** A tap with a tool that puts something down (or the hand). */ onTap: (page: string, x: number, y: number) => void;
  onSnip: (page: string, r: [number, number, number, number]) => void; onEdit: (page: string, o: Obj) => void;
  /** What lies over a page: the selection, an open editor, search results. */ children: (page: string, px: number) => ReactNode; over?: ReactNode; api: Ref<StageApi>;
  flow: Flow; /** Pages beside each other start on the right. */ rtl: boolean; ruler: boolean; onRuler: () => void; /** Something came down on the pages: open windows close. */ onTouch: () => void; /** The last page was pulled up: one more like it. */ onMore: () => void;
}) {
  const more = !reading;
  const { t } = useTranslation(), doc = view.history.doc, pages = doc.pages;
  const box = useRef<HTMLDivElement>(null), live = useRef<LiveLayer | null>(null), tip = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]), [zoom, setZoom] = useState(1), [fit, setFit] = useState<Fit>("width"), [range, setRange] = useState<[number, number]>([0, 1]);
  const pad = size[0] < 640 ? 8 : 20, wide = useMemo(() => Math.max(1, ...pages.map((g) => g.w)), [pages]), px = zoom * PX;

  /* ---------- where every page is ---------- */
  const lay = useMemo(() => {
    const at: { top: number; left: number; /** The start of its own screen, when pages turn to the side. */ cell?: number }[] = [];
    if (flow === "h") { // every page in the middle of a screen of its own
      const cells = pages.map((g) => Math.max(size[0], g.w * px + 2 * pad)), H = Math.max(size[1], ...pages.map((g) => g.h * px + 2 * pad)), W = cells.reduce((a, b) => a + b, 0); let x = 0;
      pages.forEach((g, i) => { const cell = rtl ? W - x - cells[i] : x; at.push({ top: Math.max(pad, (Math.max(size[1], g.h * px + 2 * pad) - g.h * px) / 2), left: cell + (cells[i] - g.w * px) / 2, cell }); x += cells[i]; });
      return { W: Math.max(W, size[0]), H, at };
    }
    let y = pad;
    if (flow === "2") {
      const row = 2 * wide * px + GAP, W = Math.max(size[0], row + 2 * pad), mid = W / 2;
      for (let i = 0; i < pages.length; i += 2) { const two = pages.slice(i, i + 2); two.forEach((g, j) => at.push({ top: y, left: (j === 1) !== rtl ? mid + GAP / 2 : mid - GAP / 2 - g.w * px })); y += Math.max(...two.map((g) => g.h)) * px + GAP; }
      return { W, H: y + (more ? END : 72), at };
    }
    const W = Math.max(size[0], wide * px + 2 * pad);
    for (const g of pages) { at.push({ top: y, left: (W - g.w * px) / 2 }); y += g.h * px + GAP; }
    return { W, H: y + (more ? END : 72), at };
  }, [pages, px, size, wide, pad, flow, rtl, more]);
  const L = useRef(lay); L.current = lay;
  const st = useRef({ px, zoom, pages, tool, sel, view, flow }); st.current = { px, zoom, pages, tool, sel, view, flow };
  const minZoom = Math.min(ZOOM_MIN, size[0] ? (size[0] - 2 * pad) / (wide * PX) : 1);
  const fitted = useCallback((f: Fit) => {
    if (!size[0] || !f) return null;
    const w = (size[0] - 2 * pad - (flow === "2" ? GAP : 0)) / (wide * PX) / (flow === "2" ? 2 : 1); if (f === "width") return Math.min(3, size[0] < 640 ? w : Math.min(w, 1.6));
    const g = pages[Math.min(pages.length - 1, cur.current)]; return Math.min(3, w, (size[1] - 2 * pad) / (g.h * PX));
  }, [size, wide, pad, pages, flow]);
  const cur = useRef(0);
  useLayoutEffect(() => { const el = box.current!; const ro = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight])); ro.observe(el); setSize([el.clientWidth, el.clientHeight]); return () => ro.disconnect(); }, []);

  /** The point that must stay under the fingers or the cursor when the zoom changes. */
  const anchor = useRef<{ i: number; x: number; y: number; cx: number; cy: number } | null>(null);
  const hold = useCallback((cx: number, cy: number) => {
    const el = box.current!, { at } = L.current, y = el.scrollTop + cy, x = el.scrollLeft + cx, k = st.current.px; let i = 0, best = Infinity;
    at.forEach((a, j) => { const g = st.current.pages[j], d = Math.max(a.top - y, 0, y - a.top - g.h * k) + Math.max(a.left - x, 0, x - a.left - g.w * k); if (d < best) { best = d; i = j; } });
    anchor.current = { i, x: (x - at[i].left) / k, y: (y - at[i].top) / k, cx, cy };
  }, []);
  const zoomAt = useCallback((z: number, cx?: number, cy?: number, f: Fit = null) => {
    const el = box.current!; hold(cx ?? el.clientWidth / 2, cy ?? el.clientHeight / 2);
    setFit(f); setZoom(f ? z : Math.max(minZoom, clampZoom(Math.max(z, ZOOM_MIN))));
  }, [hold, minZoom]);
  useLayoutEffect(() => { const z = fitted(fit); if (z && Math.abs(z - st.current.zoom) > 0.001) zoomAt(z, undefined, cur.current ? undefined : 0, fit); }, [size, fitted, fit, zoomAt]);
  useLayoutEffect(() => { const a = anchor.current, el = box.current!; if (a && lay.at[a.i]) { el.scrollTop = lay.at[a.i].top + a.y * px - a.cy; el.scrollLeft = lay.at[a.i].left + a.x * px - a.cx; } else if (flow === "h" && !act.current) { const g = lay.at[Math.min(cur.current, lay.at.length - 1)]; if (g) el.scrollLeft = g.cell!; } anchor.current = null; if (act.current) act.current.spot = spotOf(act.current.page.el.getBoundingClientRect(), act.current.page.page.w); look.current(); }, [px, lay, flow]);
  // Another way to stand: the page that was read stays, and fits.
  const flowed = useRef(flow); useLayoutEffect(() => { if (flowed.current === flow) return; flowed.current = flow; const i = cur.current; setFit(flow === "v" ? "width" : "page"); requestAnimationFrame(() => requestAnimationFrame(() => goTo(i, 0, false))); }, [flow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onZoom(zoom, fit), [zoom, fit, onZoom]);

  const look = useRef(() => {});
  look.current = () => {
    const el = box.current; if (!el) return;
    const top = el.scrollTop, left = el.scrollLeft, h = el.clientHeight, w = el.clientWidth, side = flow === "h", more = zoom > 1.5 ? h * 0.4 : h, { at } = L.current, n = at.length; let a = -1, b = 0, c = 0, best = Infinity;
    for (let i = 0; i < n; i++) {
      const g = at[i], gh = (pages[i]?.h ?? 0) * px, gw = (pages[i]?.w ?? 0) * px;
      if (side ? g.left < left + w * 1.6 && g.left + gw > left - w * 0.6 : g.top < top + h + more && g.top + gh > top - more) { if (a < 0) a = i; b = i; }
      const far = side ? Math.abs(g.left + gw / 2 - left - w / 2) : Math.max(g.top - top - h / 2, 0, top + h / 2 - g.top - gh); if (far < best - 0.5) { best = far; c = i; }
    }
    if (a < 0) a = b = c;
    if (range[0] !== a || range[1] !== b) setRange([a, b]);
    if (c !== cur.current) { cur.current = c; onPage(c); }
  };
  useEffect(() => { look.current(); }, [size, pages.length, flow]);
  /** The part of page `i` that is on the screen, with a little around it. */
  const seen = (i: number): Win | undefined => {
    const el = box.current!, a = L.current.at[i], g = st.current.pages[i], k = st.current.px, m = 48; if (!a || !g || !needsPart(g, k)) return undefined;
    const x = Math.max(0, (el.scrollLeft - a.left - m) / k), y = Math.max(0, (el.scrollTop - a.top - m) / k), r = Math.min(g.w, (el.scrollLeft + el.clientWidth - a.left + m) / k), b = Math.min(g.h, (el.scrollTop + el.clientHeight - a.top + m) / k);
    return r - x > 1 && b - y > 1 ? { x, y, w: r - x, h: b - y } : undefined;
  };
  // Zoomed in far: what is on the screen is drawn sharp once the page stands still.
  const [parts, setParts] = useState<Record<string, Win>>({}), still = useRef(0), sharpen = (ms: number) => { clearTimeout(still.current); still.current = window.setTimeout(() => { if (act.current) return sharpen(200); const n: Record<string, Win> = {}; st.current.pages.forEach((g, i) => { const v = seen(i); if (v) n[g.id] = v; }); setParts((was) => (JSON.stringify(was) === JSON.stringify(n) ? was : Object.fromEntries(Object.entries(n).map(([id, v]) => [id, JSON.stringify(was[id]) === JSON.stringify(v) ? was[id] : v])))); }, ms); };
  useEffect(() => { sharpen(170); return () => clearTimeout(still.current); }, [px, lay, size]); // eslint-disable-line react-hooks/exhaustive-deps
  const jump = useRef(new Jump()), readyNow = () => ({ h: box.current?.clientHeight ?? 0, pages: L.current.at.length, zoom, fits: fitted(fit) || null });
  const readyRef = useRef(readyNow); readyRef.current = readyNow;
  // Asked to go to a page before the window was measured or the page was fitted to it (a file that was just brought): now it has a place.
  useLayoutEffect(() => { const w = jump.current.due(readyRef.current()); if (w) goTo(w.i, w.y); }); // eslint-disable-line react-hooks/exhaustive-deps
  const goTo = (i: number, y = 0, smooth = false) => { if (!jump.current.ask(i, y, readyRef.current())) return; const el = box.current!, a = L.current.at[Math.max(0, Math.min(L.current.at.length - 1, i))]; if (a) el.scrollTo({ top: a.top + y * st.current.px - (y ? el.clientHeight / 3 : st.current.flow === "h" ? a.top : 8), ...(a.cell !== undefined ? { left: a.cell } : {}), behavior: smooth ? "smooth" : "auto" }); if (!smooth) look.current(); /* the pages there are drawn now, also if the browser sends no scroll event */ };
  /** Pages that turn to the side come to rest on one page, as long as it is not larger than the screen. */
  const rest = useRef(0), calm = (dir = 0) => { const el = box.current; if (!el || st.current.flow !== "h" || fg.current.mode || act.current) return; const { at } = L.current, i = Math.max(0, Math.min(at.length - 1, cur.current + dir)), a = at[i]; if (st.current.pages[i].w * st.current.px > el.clientWidth) return; if (Math.abs(el.scrollLeft - a.cell!) > 1) el.scrollTo({ left: a.cell, behavior: "smooth" }); };
  const scrolled = () => { look.current(); sharpen(140); if (act.current) act.current.spot = spotOf(act.current.page.el.getBoundingClientRect(), act.current.page.page.w); clearTimeout(rest.current); if (flow === "h") rest.current = window.setTimeout(() => calm(), 140); };

  const apis = useRef(new Map<string, PageApi>()), reg = useCallback((id: string, a: PageApi | null) => { if (a) apis.current.set(id, a); else apis.current.delete(id); }, []);

  /* ---------- the canvas over the page in use ---------- */
  const on = useCallback((a: PageApi, v = seen(st.current.pages.findIndex((g) => g.id === a.page.id))) => {
    const k = Math.min(window.devicePixelRatio || 1, 2, ...(v ? [] : [4096 / Math.max(a.page.w, a.page.h) / st.current.px])) * st.current.px;
    return (live.current ??= new LiveLayer()).open(a.el, a.page.w, a.page.h, k, v);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const off = useCallback(() => live.current?.close(), []);
  const pics = useCallback((a: string) => s.pics.get(a), [s]);

  useImperativeHandle(api, () => ({
    go: (i, y = 0, smooth) => goTo(i, y, smooth), base: (id) => apis.current.get(id)?.base() ?? null,
    zoom: (z) => zoomAt(z), fit: (f) => { setFit(f); },
    middle: () => { const el = box.current!, g = st.current.pages[cur.current], a = L.current.at[cur.current], k = st.current.px, c = (v: number, m: number) => Math.min(m - 20, Math.max(20, v)); return { page: g.id, x: c((el.scrollLeft + el.clientWidth / 2 - a.left) / k, g.w), y: c((el.scrollTop + el.clientHeight / 2 - a.top) / k, g.h) }; },
    lift: (id, rest) => apis.current.get(id)?.paint(rest),
    drop: (id) => { apis.current.get(id)?.paint(); off(); },
    live: (id, objs, m) => {
      const a = apis.current.get(id); if (!a) return; const [cx] = on(a), night = nightPage(a.page);
      if (m && (m.s !== undefined || m.deg || m.dx || m.dy)) { const x = m.cx ?? 0, y = m.cy ?? 0; cx.translate(x + (m.dx ?? 0), y + (m.dy ?? 0)); cx.rotate(((m.deg ?? 0) * Math.PI) / 180); cx.scale(m.s ?? 1, m.s ?? 1); cx.translate(-x, -y); }
      for (const o of objs) drawObj(cx, night ? onDark(o) : o, pics);
    },
  }), [zoomAt, on, off, pics]);

  /* ---------- drawing ---------- */
  const act = useRef<Act | null>(null), frame = useRef(0), barrel = useRef(new BarrelSwitch<Tool>(() => prefs().barrel)), penDown = useRef(false), space = useRef(false);
  const pt = (a: PageApi, e: { clientX: number; clientY: number }): [number, number] => onSpot(spotOf(a.el.getBoundingClientRect(), a.page.w), e);
  const rule = useRef<Rule>({ x: 0, y: 0, deg: 0, half: RULER }); if (ruler && !rule.current.x && size[0]) rule.current = { x: size[0] / 2, y: size[1] * 0.45, deg: 0, half: RULER };
  const lookNow = (a: Act): InkLook => { const q = prefs(); return a.tool === "hl" ? lookOf(hlNow(q)) : a.tool === "white" ? { pen: "white", c: a.c!, w: q.whiteW } : lookOf(penNow(q)); };
  const inkNow = (a: Act, pts: number[]): Ink => { const l = lookNow(a), sh = l.pen === "pencil" ? a.stroke!.shade : 0; return { id: "live", k: "ink", ...l, ...(sh ? { sh } : {}), pts }; };
  const shapeNow = (a: Act): Shape => { const q = prefs(), white = a.tool === "white", g = !white && isGraph(q.shape) ? q.shape : null, s: Shape["s"] = white ? "rect" : g ? "axes" : (q.shape as Shape["s"]); return { id: "live", k: "shape", s, ...(g ? { g } : {}), ...dragShape(s, a.x0, a.y0, a.x, a.y, a.shift), rot: 0, c: white ? a.c! : q.c, lw: white ? 0 : q.lw, ...(white ? { white: true } : { ...(q.line === "solid" ? {} : q.line === "dot" ? { dash: true, dot: true } : { dash: true }), ...(q.fill && !["line", "arrow", "double", "axes", "q4", "d3", "sin", "cos", "parab", "elbow"].includes(q.shape) ? { fill: q.c } : {}) }) }; };
  const lineOnly = (a: Act) => !!a.edge || (a.tool === "hl" && (prefs().hlLine || a.shift || !!a.level));
  const ptsOf = (a: Act) => (a.edge ? [a.x0, a.y0, 0.5, a.x, a.y, 0.5] : lineOnly(a) ? straight(a.x0, a.y0, a.x, a.y) : a.stroke!.pts);
  /** The pen's line up to where it is now, at once: not on the next frame. */
  const ink = (a: Act) => { if (lineOnly(a)) a.ink!.line(ptsOf(a)); else { const at = a.last; a.ink!.draw(a.ahead.filter((e) => e.timeStamp > at).map((e) => { const [x, y] = onSpot(a.spot, e); return { x, y }; })); } };
  const draw = () => {
    frame.current = 0; const a = act.current; if (!a) return;
    if (a.work) { a.page.paint(a.work); return; }
    const [cx] = on(a.page, a.win), night = nightPage(a.page.page); live.current!.soft(null);
    if (a.snapped) drawObj(cx, night ? onDark(a.snapped) : a.snapped, pics);
    else if (a.loop) { cx.strokeStyle = "#4f6bed"; cx.fillStyle = "rgba(79,107,237,.08)"; cx.lineWidth = 1.4 / st.current.px; cx.setLineDash([5 / st.current.px, 4 / st.current.px]); cx.beginPath(); for (let i = 0; i < a.loop.length; i += 2) cx.lineTo(a.loop[i], a.loop[i + 1]); cx.fill(); cx.stroke(); cx.setLineDash([]); }
    else if (a.tool === "snip") { const [x, y, w, h] = [Math.min(a.x0, a.x), Math.min(a.y0, a.y), Math.abs(a.x - a.x0), Math.abs(a.y - a.y0)]; cx.fillStyle = "rgba(15,23,42,.35)"; cx.fillRect(0, 0, a.page.page.w, a.page.page.h); cx.clearRect(x, y, w, h); cx.strokeStyle = "#4f6bed"; cx.lineWidth = 1.5 / st.current.px; cx.strokeRect(x, y, w, h); }
    else { const o = shapeNow(a); drawObj(cx, night ? onDark(o) : o, pics); }
  };
  const soon = () => { frame.current ||= requestAnimationFrame(draw); };
  /** The colour most of the paper has around a point, for covering old ink on a page that is not white. */
  const paperAt = (a: PageApi, x: number, y: number) => {
    const b = a.base(); if (!b) return "#ffffff"; const k = b.width / a.page.w, r = Math.round(14 * k), d = b.getContext("2d")!.getImageData(Math.max(0, Math.round(x * k) - r), Math.max(0, Math.round(y * k) - r), 2 * r, 2 * r).data, n = new Map<string, number>();
    for (let i = 0; i < d.length; i += 16) if (d[i + 3]) { const h = "#" + [d[i], d[i + 1], d[i + 2]].map((v) => (v & 0xfc).toString(16).padStart(2, "0")).join(""); n.set(h, (n.get(h) ?? 0) + 1); }
    const best = [...n].sort((p, q) => q[1] - p[1])[0]?.[0] ?? "#ffffff"; return best === "#fcfcfc" ? "#ffffff" : best;
  };
  const rub = (a: Act, x: number, y: number) => {
    const q = prefs(), r = q.eraser === "part" ? q.eraserW / 2 / Math.max(1, st.current.zoom) : 5 / st.current.px * PX, next = erase(a.work!, x, y, r, { part: q.eraser === "part", hlOnly: q.hlOnly });
    if (next !== a.work) { a.work = next; soon(); }
  };
  const pulse = (a: Act) => { const i = document.createElement("i"), g = a.page.el.getBoundingClientRect(), k = g.width / a.page.page.w; i.className = "ps-pulse"; i.style.transform = `translate(${a.x * k}px, ${a.y * k}px)`; a.page.el.append(i); setTimeout(() => i.remove(), 500); };
  const wait = (a: Act) => {
    clearTimeout(a.hold); if (!["pen", "hl"].includes(a.tool) || !prefs().snap || a.snapped || a.edge) return;
    if (a.tool === "hl") { if (!lineOnly(a)) a.hold = window.setTimeout(() => { if (act.current !== a || !nearLine(a.stroke!.pts, prefs().hlW)) return; a.level = true; on(a.page, a.win); ink(a); pulse(a); navigator.vibrate?.(8); }, HOLD_MS); return; }
    a.hold = window.setTimeout(() => { if (act.current !== a || a.stroke!.pts.length < 12) return; const q = prefs(), f = snap(a.stroke!.pts, q.c, Math.max(0.8, q.w)); if (f) { a.snapped = f; a.from = { o: f, x: a.x, y: a.y }; pulse(a); navigator.vibrate?.(8); soon(); } }, HOLD_MS);
  };
  const start = (e: PointerEvent, a: PageApi, tl: Tool) => {
    const r = a.el.getBoundingClientRect(), spot = spotOf(r, a.page.w); let [x, y] = onSpot(spot, e), edge: Act["edge"];
    if (ruler && ["pen", "hl"].includes(tl)) { const b = box.current!.getBoundingClientRect(), k = spot.k, q = rule.current; edge = edgeAt({ x: (q.x + b.left - spot.left) / k, y: (q.y + b.top - spot.top) / k, deg: q.deg, half: q.half / k }, x, y, 16 / k) ?? undefined; if (edge) [x, y] = along(edge, x, y); }
    const n: Act = { tool: tl, page: a, id: e.pointerId, spot, edge, last: e.timeStamp, ahead: [], x0: x, y0: y, x, y, hx: e.clientX, hy: e.clientY, win: seen(st.current.pages.findIndex((g) => g.id === a.page.id)), shift: e.shiftKey, touch: e.pointerType === "touch" };
    if (sel) setSel(null);
    if (tl === "pen" || tl === "hl" || (tl === "white" && prefs().white === "brush")) { n.stroke = new Stroke(tl === "pen" ? prefs().pen : tl, 0.55 / st.current.px * PX, prefs().feel / 50); n.stroke.add({ x, y, t: e.timeStamp, p: realPressure(e), tiltX: e.tiltX, tiltY: e.tiltY }); }
    if (tl === "white") n.c = prefs().whitePick ? paperAt(a, x, y) : "#ffffff";
    if (tl === "lasso") n.loop = [x, y];
    act.current = n; box.current!.parentElement!.toggleAttribute("data-inking", true);
    if (n.stroke) { const l = lookNow(n), dark = nightPage(a.page), q = dark && l.pen !== "white" ? { ...l, c: light(l.c), dark } : l, [body, end] = on(a, n.win); live.current!.soft(q, night); n.ink = new LiveInk(body, end, n.stroke, q); ink(n); box.current!.addEventListener("pointerrawupdate", raw.current as EventListener); }
    else if (tl === "eraser") { n.work = a.page.objs; rub(n, x, y); } else soon();
    wait(n);
  };
  const move = (e: PointerEvent) => {
    const a = act.current; if (!a || e.pointerId !== a.id) return; a.shift = e.shiftKey;
    for (const q of passed(e, a.stroke ? a.last : -1)) {
      let [x, y] = onSpot(a.spot, q); if (a.edge) [x, y] = along(a.edge, x, y); a.x = x; a.y = y;
      if (a.snapped) continue;
      a.stroke?.add({ x, y, t: q.timeStamp, p: realPressure(q), tiltX: q.tiltX, tiltY: q.tiltY } as Sample);
      if (a.loop) { if (prefs().pick === "rect") a.loop = [a.x0, a.y0, x, a.y0, x, y, a.x0, y]; else a.loop.push(x, y); }
      if (a.tool === "eraser") rub(a, x, y);
    }
    a.last = e.timeStamp; if (e.type === "pointermove") a.ahead = expected(e);
    // The shape was made straight and the pen is still down: it can be stretched, turned, or its end moved.
    if (a.snapped && a.from && (Math.hypot(e.clientX - a.hx, e.clientY - a.hy) > 8 || a.snapped !== a.from.o)) a.snapped = adjust(a.from.o, [a.from.x, a.from.y], [a.x, a.y]);
    if (a.ink && !a.snapped) ink(a);
    if (Math.hypot(e.clientX - a.hx, e.clientY - a.hy) > 4 && !a.snapped) { a.hx = e.clientX; a.hy = e.clientY; wait(a); }
    if (a.tool !== "eraser" && (!a.ink || a.snapped)) soon();
  };
  const mv = useRef(move); mv.current = move; const raw = useRef((e: Event) => mv.current(e as PointerEvent));
  const quiet = () => { box.current?.removeEventListener("pointerrawupdate", raw.current); box.current?.parentElement?.removeAttribute("data-inking"); };
  const drop = () => { const a = act.current; if (!a) return; clearTimeout(a.hold); cancelAnimationFrame(frame.current); frame.current = 0; act.current = null; quiet(); if (a.work) a.page.paint(); off(); };
  const end = (e: PointerEvent) => {
    const a = act.current; if (!a || e.pointerId !== a.id) return;
    const id = a.page.page.id, add = (o: Obj) => flushSync(() => s.edit(setObjs(s.doc, id, (l) => [...l, { ...o, id: newId() }])));
    clearTimeout(a.hold); cancelAnimationFrame(frame.current); frame.current = 0; act.current = null; quiet();
    const [x, y] = onSpot(a.spot, e), far = Math.hypot(a.x - a.x0, a.y - a.y0) * st.current.px;
    if (a.work) { const w = a.work; if (w !== a.page.page.objs) flushSync(() => s.edit(setObjs(s.doc, id, () => w))); }
    else if (a.snapped) add(a.snapped);
    else if (a.stroke) add(inkNow(a, lineOnly(a) ? ptsOf(a) : a.stroke.end(x, y)));
    else if (a.loop) {
      const got = far < 6 && a.loop.length < 24 ? [topAt(a.page.page.objs, a.x0, a.y0, 6 / st.current.px)].flatMap((o) => (o ? [o] : [])) : lassoed(a.page.page.objs, a.loop, prefs().partly);
      setSel(got.length ? { page: id, ids: got.map((o) => o.id) } : null);
    } else if (a.tool === "snip") { const r = [Math.min(a.x0, a.x), Math.min(a.y0, a.y), Math.abs(a.x - a.x0), Math.abs(a.y - a.y0)] as [number, number, number, number]; if (r[2] * st.current.px > 12 && r[3] * st.current.px > 12) onSnip(id, r); }
    else if (far > 5) add(shapeNow(a));
    off();
  };

  /* ---------- pointer, wheel, fingers ---------- */
  const mine = (e: Event) => !(e.target as Element | null)?.closest?.("[data-ui]");
  const pageAt = (x: number, y: number) => { for (const a of apis.current.values()) { const r = a.el.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return a; } return null; };
  const h = useRef({ down: (_: PointerEvent) => {}, move: (_: PointerEvent) => {}, up: (_: PointerEvent) => {}, ts: (_: TouchEvent) => {}, tm: (_: TouchEvent) => {}, te: (_: TouchEvent) => {}, wheel: (_: WheelEvent) => {} });
  const pan = useRef<{ x: number; y: number; id: number } | null>(null);
  const origin = useRef({ left: 0, top: 0 }), measure = () => { origin.current = box.current!.getBoundingClientRect(); };
  const hover = (e: PointerEvent) => {
    const el = tip.current!; if (act.current?.stroke) { if (!el.hidden) el.hidden = true; return; } // the line itself shows where the pen is
    const q = prefs(), tl = e.pointerType === "pen" ? barrel.current.tool(e, tool) : tool;
    if (e.pointerType === "touch" || (e.buttons !== 0 && !act.current) || space.current || !["pen", "hl", "eraser", "white"].includes(tl) || !mine(e) || !(act.current || (e.target as Element).closest?.(".ps-page"))) { el.hidden = true; return; }
    const w = tl === "pen" ? Math.max(3, q.w * px) : tl === "hl" ? q.hlW * px : tl === "white" ? (q.white === "rect" ? 4 : q.whiteW * px) : q.eraser === "part" ? (q.eraserW / Math.max(1, zoom)) * px : 12, r = origin.current;
    const lean = Math.min(1, Math.hypot(e.tiltX || 0, e.tiltY || 0) / 60), flat = tl === "pen" && q.pen === "calli" ? 0.3 : tl === "pen" && q.pen === "fountain" ? 1 - lean * 0.55 : 1;
    el.hidden = false; el.dataset.rub = tl === "eraser" || tl === "white" ? "1" : ""; el.style.setProperty("--c", tl === "hl" ? q.hlC : tl === "pen" ? q.c : "transparent");
    el.style.width = el.style.height = `${w}px`; el.style.transform = `translate(${e.clientX - r.left - w / 2}px, ${e.clientY - r.top - w / 2}px) rotate(${tl === "pen" && q.pen === "calli" ? Math.PI / 4 : Math.atan2(e.tiltY || 0, e.tiltX || 0)}rad) scaleX(${flat})`;
  };
  h.current.down = (e) => {
    if (!mine(e)) return; onTouch(); measure();
    const seen = !reading && penSeen(prefs(), e); if (seen) { const was = prefs().penOnly; setPrefs(seen); if (!was) toast(t("pdfst.penOnlyOn"), 7000, { label: t("pdfst.undoIt"), run: () => setPrefs({ penOnly: false }) }); }
    if (e.pointerType === "pen") penDown.current = true;
    const tl = barrel.current.tool(e, tool), pen = e.pointerType === "pen";
    if (e.pointerType === "mouse" && (e.button === 1 || (e.button === 0 && (space.current || (tl === "hand" && !(e.target as Element).closest(".pdfText span")))))) { pan.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; if (e.button === 1 || space.current) e.preventDefault(); return; }
    if (!DRAWS.includes(tl) || (e.pointerType === "mouse" && e.button !== 0) || !draws(e, prefs().penOnly) || (e.pointerType === "touch" && !e.isPrimary) || act.current) return;
    const a = pageAt(e.clientX, e.clientY); if (!a) { if (sel) setSel(null); return; }
    if (pen || e.pointerType === "mouse") e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.(); // an open text box is done
    try { box.current!.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    start(e, a, tl);
  };
  h.current.move = (e) => {
    const q = pan.current; if (q && q.id === e.pointerId) { const el = box.current!; el.scrollLeft -= e.clientX - q.x; el.scrollTop -= e.clientY - q.y; q.x = e.clientX; q.y = e.clientY; return; }
    hover(e);
    const seen = e.pointerType === "pen" && !reading && penSeen(prefs(), e); if (seen && !act.current) { setPrefs(seen); toast(t("pdfst.penOnlyOn"), 7000, { label: t("pdfst.undoIt"), run: () => setPrefs({ penOnly: false }) }); }
    // The side button pressed or let go in the middle of a line: the line ends and the other tool goes on.
    if (e.pointerType === "pen" && barrel.current.read(e) && act.current && e.pointerId === act.current.id) { const a = act.current; end(e); const tl = barrel.current.tool(e, tool); if (e.buttons & 1 && DRAWS.includes(tl)) start(e, a.page, tl); return; }
    if (act.current?.id === e.pointerId) { if (e.pointerType === "pen") e.preventDefault(); move(e); }
  };
  h.current.up = (e) => {
    if (pan.current?.id === e.pointerId) pan.current = null;
    if (e.type === "pointercancel") { if (act.current?.id === e.pointerId) drop(); } else end(e);
    if (e.pointerType === "pen") { penDown.current = false; barrel.current.reset(); }
  };
  h.current.wheel = (e) => { if (!e.ctrlKey && !e.metaKey) { wheelPull(e); const el = box.current!; if (flow === "h" && !e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollHeight <= el.clientHeight + 1) { e.preventDefault(); el.scrollLeft += e.deltaY * (rtl ? -1 : 1); } return; } e.preventDefault(); if (prefs().lock) return; const r = box.current!.getBoundingClientRect(); zoomAt(st.current.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (Math.abs(e.deltaY) < 20 ? 0.012 : 0.004)), e.clientX - r.left, e.clientY - r.top); };

  /* ---------- one more page: the last one is pulled further ---------- */
  const pulled = useRef({ by: 0, need: PULL, at: 0, open: false, done: false }), pullEl = useRef<HTMLDivElement>(null);
  const showPull = () => { const p = pulled.current, el = pullEl.current; if (!el) return; const k = Math.min(1, p.by / p.need); el.hidden = k < 0.08; el.style.setProperty("--k", String(k)); el.toggleAttribute("data-ready", k >= 1); };
  const atEnd = () => { const el = box.current!; return more && (flow !== "h" ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : rtl ? el.scrollLeft <= 2 : el.scrollLeft + el.clientWidth >= el.scrollWidth - 2); };
  /** `by`: how far the hand went on, in the direction of the next page. */
  const pull = (by: number, need = PULL) => { const p = pulled.current; if (!p.by && by <= 0) return; p.need = need; p.by = atEnd() ? Math.max(0, p.by + by) : 0; showPull(); };
  const letGo = (add: boolean) => { const p = pulled.current, yes = add && p.by >= p.need; p.by = 0; showPull(); if (yes) onMore(); return yes; };
  const wheelPull = (e: WheelEvent) => { // only a new turn of the wheel counts, not the end of the one that got here
    const p = pulled.current, by = flow === "h" ? (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX * (rtl ? -1 : 1) : e.deltaY) : e.deltaY, quiet = e.timeStamp - p.at > 260; p.at = e.timeStamp;
    if (quiet) { p.open = atEnd(); p.done = false; p.by = 0; } if (!p.open || p.done) return; pull(e.deltaMode ? by * 30 : by, PULL_WHEEL); clearTimeout(rested.current);
    if (p.by >= p.need) { p.done = true; letGo(true); } else rested.current = window.setTimeout(() => letGo(false), 700);
  }, rested = useRef(0);

  const taps = useRef(new TapGesture()), fg = useRef<{ mode: "" | "pan" | "pinch" | "done"; x: number; y: number; vx: number; vy: number; t: number; d: number; z: number; raf: number; /** Where the middle of the fingers was. */ px: number; py: number }>({ mode: "", px: 0, py: 0, x: 0, y: 0, vx: 0, vy: 0, t: 0, d: 1, z: 1, raf: 0 });
  const fingers = (l: TouchList) => [...l].filter((f) => (f as Touch & { touchType?: string }).touchType !== "stylus");
  h.current.ts = (e) => {
    const g = fg.current, draw = DRAWS.includes(tool); cancelAnimationFrame(g.raf);
    if (!mine(e)) return;
    if (penDown.current) { if (draw) e.preventDefault(); if (g.mode) g.mode = "done"; return; } // the hand that holds the pen rests on the glass
    const f = fingers(e.touches); if (!f.length) { if (draw) e.preventDefault(); return; }
    if (draw || f.length > 1) e.preventDefault();
    if (!reading) for (const c of fingers(e.changedTouches)) taps.current.down(c.identifier, c.clientX, c.clientY, e.timeStamp);
    if (f.length === 1) { g.mode = draw && prefs().penOnly ? "pan" : ""; g.x = f[0].clientX; g.y = f[0].clientY; g.vx = g.vy = 0; g.t = e.timeStamp; }
    else if (f.length === 2) { if (act.current?.touch) drop(); g.mode = "pinch"; g.d = Math.hypot(f[0].clientX - f[1].clientX, f[0].clientY - f[1].clientY) || 1; g.z = st.current.zoom; g.x = (f[0].clientX + f[1].clientX) / 2; g.y = (f[0].clientY + f[1].clientY) / 2; }
    else g.mode = "done";
    pulled.current.by = 0; showPull(); g.px = f.reduce((a, c) => a + c.clientX, 0) / f.length; g.py = f.reduce((a, c) => a + c.clientY, 0) / f.length;
  };
  h.current.tm = (e) => {
    const g = fg.current, f = fingers(e.touches), el = box.current!; for (const c of f) taps.current.move(c.identifier, c.clientX, c.clientY);
    if (!mine(e)) return; if (e.cancelable && (g.mode || DRAWS.includes(tool))) e.preventDefault();
    if (penDown.current) return;
    if (f.length && g.mode !== "done" && !act.current) { const mx = f.reduce((a, c) => a + c.clientX, 0) / f.length, my = f.reduce((a, c) => a + c.clientY, 0) / f.length; pull(flow === "h" ? (mx - g.px) * (rtl ? 1 : -1) : g.py - my); g.px = mx; g.py = my; }
    if (g.mode === "pan" && f.length === 1) {
      const dx = prefs().lockX && prefs().lock && flow !== "h" ? 0 : f[0].clientX - g.x, dy = f[0].clientY - g.y, dt = Math.max(1, e.timeStamp - g.t); el.scrollLeft -= dx; el.scrollTop -= dy;
      g.vx = g.vx * 0.6 + (dx / dt) * 0.4; g.vy = g.vy * 0.6 + (dy / dt) * 0.4; g.x = f[0].clientX; g.y = f[0].clientY; g.t = e.timeStamp;
    } else if (g.mode === "pinch" && f.length === 2 && !taps.current.maybe) {
      const r = el.getBoundingClientRect(), x = (f[0].clientX + f[1].clientX) / 2, y = (f[0].clientY + f[1].clientY) / 2, z = (g.z * Math.hypot(f[0].clientX - f[1].clientX, f[0].clientY - f[1].clientY)) / g.d;
      const { lock, lockX } = prefs(); if (!lock || !lockX) el.scrollLeft -= x - g.x; el.scrollTop -= y - g.y; g.x = x; g.y = y;
      if (!lock && Math.abs(z / st.current.zoom - 1) > 0.004 && (Math.abs(z / g.z - 1) > 0.04 || st.current.zoom !== g.z)) zoomAt(z, x - r.left, y - r.top);
    }
  };
  h.current.te = (e) => {
    const g = fg.current, left = fingers(e.touches);
    for (const c of fingers(e.changedTouches)) { const did = e.type === "touchcancel" ? null : taps.current.up(c.identifier, e.timeStamp); if (e.type === "touchcancel") taps.current.cancel(); if (did === "undo") s.undo(); else if (did === "redo") s.redo(); }
    if (letGo(e.type === "touchend" && !left.length)) { g.mode = ""; return; }
    if (flow === "h" && g.mode === "pan" && !left.length) { g.mode = ""; const flick = e.timeStamp - g.t < 60 && Math.abs(g.vx) > 0.35 && Math.abs(g.vx) > Math.abs(g.vy), el = box.current!, off = el.scrollLeft - (L.current.at[cur.current].cell ?? 0); calm(flick && Math.abs(off) < el.clientWidth / 2 && (off > 0) === (g.vx < 0) ? (g.vx < 0) !== rtl ? 1 : -1 : 0); return; }
    if (g.mode === "pan" && !left.length && e.timeStamp - g.t < 60) { // the page goes on a little after a flick
      const el = box.current!; let { vx, vy } = g, at = performance.now();
      const step = (now: number) => { const dt = Math.min(40, now - at); at = now; el.scrollLeft -= vx * dt; el.scrollTop -= vy * dt; const k = 0.996 ** dt; vx *= k; vy *= k; if (Math.hypot(vx, vy) > 0.03) g.raf = requestAnimationFrame(step); };
      g.raf = requestAnimationFrame(step);
    }
    g.mode = left.length ? "done" : "";
  };
  useEffect(() => {
    const el = box.current!, down = (e: PointerEvent) => h.current.down(e), mv = (e: PointerEvent) => h.current.move(e), up = (e: PointerEvent) => h.current.up(e), ts = (e: TouchEvent) => h.current.ts(e), tm = (e: TouchEvent) => h.current.tm(e), te = (e: TouchEvent) => h.current.te(e), wh = (e: WheelEvent) => h.current.wheel(e), no = { passive: false };
    const out = () => { if (tip.current) tip.current.hidden = true; }, enter = () => { if (!act.current) measure(); }; el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up); el.addEventListener("pointerleave", out);
    el.addEventListener("touchstart", ts, no); el.addEventListener("touchmove", tm, no); el.addEventListener("touchend", te); el.addEventListener("touchcancel", te); el.addEventListener("wheel", wh, no);
    // A mouse that pans may leave the stage.
    const far = (e: PointerEvent) => { if (pan.current?.id === e.pointerId && !el.contains(e.target as Node)) h.current.move(e); }; addEventListener("pointermove", far);
    const key = (e: KeyboardEvent) => { if (e.code !== "Space") return; const typing = (e.target as Element | null)?.closest?.("input,textarea,select,button,a,[contenteditable=true],[role=dialog]"); if (e.type === "keydown" && typing) return; space.current = e.type === "keydown"; el.toggleAttribute("data-grab", space.current); if (space.current) { e.preventDefault(); out(); } }, blur = () => { space.current = false; el.removeAttribute("data-grab"); };
    addEventListener("keydown", key); addEventListener("keyup", key); addEventListener("blur", blur);
    return () => { el.removeEventListener("pointerenter", enter); live.current?.free(); el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); el.removeEventListener("pointerleave", out); el.removeEventListener("touchstart", ts); el.removeEventListener("touchmove", tm); el.removeEventListener("touchend", te); el.removeEventListener("touchcancel", te); el.removeEventListener("wheel", wh); removeEventListener("pointermove", far); removeEventListener("keydown", key); removeEventListener("keyup", key); removeEventListener("blur", blur); cancelAnimationFrame(fg.current.raf); drop(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { drop(); tip.current!.hidden = true; }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = useRef<[number, number]>([0, 0]), textOn = tool === "hand";
  return (
    <div className="ps-stage" data-night={night || undefined} data-flow={flow}>
      <style>{PDF_TEXT_CSS}</style>
      <div ref={box} dir="ltr" className="ps-scroll" data-tool={tool} data-draws={DRAWS.includes(tool) || undefined} tabIndex={0} role="region" aria-label={t("pdfst.pages")} data-testid="ps-scroll"
        onScroll={scrolled} onContextMenu={(e) => { if (DRAWS.includes(tool)) e.preventDefault(); }} onPointerDownCapture={(e) => { press.current = [e.clientX, e.clientY]; }}
        onClick={(e) => { if (DRAWS.includes(tool) || !mine(e.nativeEvent) || Math.hypot(e.clientX - press.current[0], e.clientY - press.current[1]) > 6 || !getSelection()?.isCollapsed) return; const a = pageAt(e.clientX, e.clientY); if (!a) { if (sel) setSel(null); return; } const [x, y] = pt(a, e); onTap(a.page.id, x, y); }}
        onDoubleClick={(e) => { if (reading || !mine(e.nativeEvent)) return; const a = pageAt(e.clientX, e.clientY); if (!a) return; const [x, y] = pt(a, e), o = topAt(a.page.objs, x, y, 4 / px); if (o && (o.k === "text" || o.k === "math" || o.k === "note")) { getSelection()?.removeAllRanges(); onEdit(a.page.id, o); } }}>
        <div className="ps-sheet" style={{ width: lay.W, height: lay.H }}>
          {pages.map((g, i) => i >= range[0] && i <= range[1] && (
            <div key={g.id} className="ps-slot" style={{ top: lay.at[i].top, left: lay.at[i].left }}>
              <PageView s={s} page={g} n={i + 1} px={px} part={parts[g.id]} tick={view.tick} text={textOn} hide={hide} reg={reg}>{children(g.id, px)}</PageView>
            </div>))}
          {more && flow !== "h" && <button type="button" data-ui className="ps-more" style={{ top: lay.H - END + 14 }} onClick={onMore}><Ic n="plus" /> {t("pdfst.more1")}</button>}
        </div>
      </div>
      <div ref={tip} hidden className="ps-tip" aria-hidden />
      <div ref={pullEl} hidden className="ps-pull" data-side={flow === "h" ? (rtl ? "left" : "right") : undefined} data-testid="ps-pull" aria-hidden><i><Ic n="plus" /></i><span>{t("pdfst.pullMore")}</span><b>{t("pdfst.pullDrop")}</b></div>
      {ruler && !reading && <Ruler at={rule} onClose={onRuler} />}
      {over}
    </div>
  );
}
