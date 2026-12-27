/**
 * The pages on the screen and everything a hand does on them: pen, fingers, mouse and wheel.
 *
 * Fingers are followed by touch events (moving, pinching, taps with two and three fingers), the pen and the mouse by
 * pointer events. While a tool that draws is chosen the browser is told to leave the page alone; with the hand it scrolls
 * the page itself. What is being drawn lives on one canvas over the page until the pen is lifted, and then becomes a mark.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { PDF_TEXT_CSS } from "../study/pdfjs";
import { toast } from "../components/fx";
import { drawObj } from "./engine/draw";
import { BarrelSwitch, clampZoom, draws, penSeen, PX, realPressure, TapGesture, ZOOM_MIN } from "./engine/gestures";
import { Stroke, straight } from "./engine/ink";
import { hits, lassoed, newId, round, rubInk, setObjs, topAt, type Ink, type Move, type Obj, type Shape } from "./engine/model";
import { dragShape, snap } from "./engine/shapes";
import { PageView, type PageApi } from "./PageView";
import { prefs, setPrefs, type Tool } from "./prefs";
import type { Session, View } from "./session";

export type Fit = "width" | "page" | null;
export interface Sel { page: string; ids: string[] }
export interface StageApi {
  go: (i: number, y?: number) => void; zoom: (z: number) => void; fit: (f: Fit) => void;
  /** Where something new should go: the page in the middle of the screen and the point on it. */ middle: () => { page: string; x: number; y: number };
  /** Takes marks off the page while they are being moved: the page shows only `rest`. */ lift: (page: string, rest: Obj[]) => void;
  /** Draws them over it, moved. */ live: (page: string, objs: Obj[], m?: Move) => void; /** Everything back as it is in the file. */ drop: (page: string) => void;
}
const DRAWS: Tool[] = ["pen", "hl", "eraser", "white", "shape", "lasso", "snip"];
const GAP = 14, HOLD_MS = 400;
interface Act { tool: Tool; page: PageApi; id: number; x0: number; y0: number; x: number; y: number; stroke?: Stroke; c?: string; loop?: number[]; work?: Obj[]; snapped?: Shape; hold?: number; hx: number; hy: number; shift: boolean; touch: boolean }

export function Stage({ s, view, tool, sel, setSel, hide, onPage, onZoom, onTap, onSnip, onEdit, children, api, reading, over, night }: {
  s: Session; view: View; tool: Tool; sel: Sel | null; setSel: (s: Sel | null) => void; hide?: string; reading: boolean; night: boolean;
  onPage: (i: number) => void; onZoom: (z: number, fit: Fit) => void; /** A tap with a tool that puts something down (or the hand). */ onTap: (page: string, x: number, y: number) => void;
  onSnip: (page: string, r: [number, number, number, number]) => void; onEdit: (page: string, o: Obj) => void;
  /** What lies over a page: the selection, an open editor, search results. */ children: (page: string, px: number) => ReactNode; over?: ReactNode; api: Ref<StageApi>;
}) {
  const { t } = useTranslation(), doc = view.history.doc, pages = doc.pages;
  const box = useRef<HTMLDivElement>(null), live = useRef<HTMLCanvasElement | null>(null), tip = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]), [zoom, setZoom] = useState(1), [fit, setFit] = useState<Fit>("width"), [range, setRange] = useState<[number, number]>([0, 1]);
  const pad = size[0] < 640 ? 8 : 20, wide = useMemo(() => Math.max(1, ...pages.map((g) => g.w)), [pages]), px = zoom * PX;

  /* ---------- where every page is ---------- */
  const lay = useMemo(() => {
    const W = Math.max(size[0], wide * px + 2 * pad), at: { top: number; left: number }[] = []; let y = pad;
    for (const g of pages) { at.push({ top: y, left: (W - g.w * px) / 2 }); y += g.h * px + GAP; }
    return { W, H: y + 72, at };
  }, [pages, px, size, wide, pad]);
  const L = useRef(lay); L.current = lay;
  const st = useRef({ px, zoom, pages, tool, sel, view }); st.current = { px, zoom, pages, tool, sel, view };
  const minZoom = Math.min(ZOOM_MIN, size[0] ? (size[0] - 2 * pad) / (wide * PX) : 1);
  const fitted = useCallback((f: Fit) => {
    if (!size[0] || !f) return null;
    const w = (size[0] - 2 * pad) / (wide * PX); if (f === "width") return Math.min(3, size[0] < 640 ? w : Math.min(w, 1.6));
    const g = pages[Math.min(pages.length - 1, cur.current)]; return Math.min(3, w, (size[1] - 2 * pad) / (g.h * PX));
  }, [size, wide, pad, pages]);
  const cur = useRef(0);
  useLayoutEffect(() => { const el = box.current!; const ro = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight])); ro.observe(el); setSize([el.clientWidth, el.clientHeight]); return () => ro.disconnect(); }, []);

  /** The point that must stay under the fingers or the cursor when the zoom changes. */
  const anchor = useRef<{ i: number; x: number; y: number; cx: number; cy: number } | null>(null);
  const hold = useCallback((cx: number, cy: number) => {
    const el = box.current!, { at } = L.current, y = el.scrollTop + cy, x = el.scrollLeft + cx, k = st.current.px;
    let i = at.findIndex((a, j) => y < a.top + st.current.pages[j].h * k + GAP); if (i < 0) i = at.length - 1;
    anchor.current = { i, x: (x - at[i].left) / k, y: (y - at[i].top) / k, cx, cy };
  }, []);
  const zoomAt = useCallback((z: number, cx?: number, cy?: number, f: Fit = null) => {
    const el = box.current!; hold(cx ?? el.clientWidth / 2, cy ?? el.clientHeight / 2);
    setFit(f); setZoom(f ? z : Math.max(minZoom, clampZoom(Math.max(z, ZOOM_MIN))));
  }, [hold, minZoom]);
  useLayoutEffect(() => { const z = fitted(fit); if (z && Math.abs(z - st.current.zoom) > 0.001) zoomAt(z, undefined, cur.current ? undefined : 0, fit); }, [size, fitted, fit, zoomAt]);
  useLayoutEffect(() => { const a = anchor.current, el = box.current!; if (a && lay.at[a.i]) { el.scrollTop = lay.at[a.i].top + a.y * px - a.cy; el.scrollLeft = lay.at[a.i].left + a.x * px - a.cx; } anchor.current = null; look.current(); }, [px, lay]);
  useEffect(() => onZoom(zoom, fit), [zoom, fit, onZoom]);

  const look = useRef(() => {});
  look.current = () => {
    const el = box.current; if (!el) return;
    const top = el.scrollTop, h = el.clientHeight, more = zoom > 1.5 ? h * 0.4 : h, { at } = L.current, mid = top + h / 2;
    let a = 0; while (a < at.length - 1 && at[a + 1].top < top - more) a++;
    let b = a; while (b < at.length - 1 && at[b + 1].top < top + h + more) b++;
    let c = a; while (c < at.length - 1 && at[c + 1].top <= mid) c++;
    if (range[0] !== a || range[1] !== b) setRange([a, b]);
    if (c !== cur.current) { cur.current = c; onPage(c); }
  };
  useEffect(() => { look.current(); }, [size, pages.length]);

  const apis = useRef(new Map<string, PageApi>()), reg = useCallback((id: string, a: PageApi | null) => { if (a) apis.current.set(id, a); else apis.current.delete(id); }, []);

  /* ---------- the canvas over the page in use ---------- */
  const on = useCallback((a: PageApi) => {
    if (!live.current) { live.current = document.createElement("canvas"); live.current.className = "ps-canvas ps-live"; live.current.setAttribute("aria-hidden", "true"); }
    const c = live.current, k = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(a.page.w, a.page.h) / st.current.px), W = Math.round(a.page.w * st.current.px * k), H = Math.round(a.page.h * st.current.px * k);
    if (c.parentElement !== a.el) a.el.append(c);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } else { const x = c.getContext("2d")!; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); }
    c.hidden = false; const cx = c.getContext("2d")!; cx.setTransform(W / a.page.w, 0, 0, W / a.page.w, 0, 0); return cx;
  }, []);
  const off = useCallback(() => { const c = live.current; if (c) { c.hidden = true; c.style.mixBlendMode = ""; c.getContext("2d")!.setTransform(1, 0, 0, 1, 0, 0); c.getContext("2d")!.clearRect(0, 0, c.width, c.height); } }, []);
  const pics = useCallback((a: string) => s.pics.get(a), [s]);

  useImperativeHandle(api, () => ({
    go: (i, y = 0) => { const el = box.current!, a = L.current.at[Math.max(0, Math.min(L.current.at.length - 1, i))]; if (a) el.scrollTo({ top: a.top + y * st.current.px - (y ? el.clientHeight / 3 : 8) }); },
    zoom: (z) => zoomAt(z), fit: (f) => { setFit(f); },
    middle: () => { const el = box.current!, g = st.current.pages[cur.current], a = L.current.at[cur.current], k = st.current.px, c = (v: number, m: number) => Math.min(m - 20, Math.max(20, v)); return { page: g.id, x: c((el.scrollLeft + el.clientWidth / 2 - a.left) / k, g.w), y: c((el.scrollTop + el.clientHeight / 2 - a.top) / k, g.h) }; },
    lift: (id, rest) => apis.current.get(id)?.paint(rest),
    drop: (id) => { apis.current.get(id)?.paint(); off(); },
    live: (id, objs, m) => {
      const a = apis.current.get(id); if (!a) return; const cx = on(a);
      if (m && (m.s !== undefined || m.deg || m.dx || m.dy)) { const x = m.cx ?? 0, y = m.cy ?? 0; cx.translate(x + (m.dx ?? 0), y + (m.dy ?? 0)); cx.rotate(((m.deg ?? 0) * Math.PI) / 180); cx.scale(m.s ?? 1, m.s ?? 1); cx.translate(-x, -y); }
      for (const o of objs) drawObj(cx, o, pics);
    },
  }), [zoomAt, on, off, pics]);

  /* ---------- drawing ---------- */
  const act = useRef<Act | null>(null), frame = useRef(0), barrel = useRef(new BarrelSwitch<Tool>(() => prefs().barrel)), penDown = useRef(false), space = useRef(false);
  const pt = (a: PageApi, e: { clientX: number; clientY: number }): [number, number] => { const r = a.el.getBoundingClientRect(), k = r.width / a.page.w; return [(e.clientX - r.left) / k, (e.clientY - r.top) / k]; };
  const inkNow = (a: Act, pts: number[]): Ink => { const q = prefs(); return a.tool === "hl" ? { id: "live", k: "ink", pen: "hl", pts, c: q.hlC, w: q.hlW } : a.tool === "white" ? { id: "live", k: "ink", pen: "white", pts, c: a.c!, w: q.whiteW } : { id: "live", k: "ink", pen: q.pen, pts, c: q.c, w: q.w }; };
  const shapeNow = (a: Act): Shape => { const q = prefs(), white = a.tool === "white"; return { id: "live", k: "shape", s: white ? "rect" : q.shape, ...dragShape(white ? "rect" : q.shape, a.x0, a.y0, a.x, a.y, a.shift), rot: 0, c: white ? a.c! : q.c, lw: white ? 0 : q.lw, ...(white ? { white: true } : { ...(q.dash ? { dash: true } : {}), ...(q.fill && !["line", "arrow", "double", "axes"].includes(q.shape) ? { fill: q.c } : {}) }) }; };
  const lineOnly = (a: Act) => a.tool === "hl" && (prefs().hlLine || a.shift);
  const ptsOf = (a: Act) => (lineOnly(a) ? straight(a.x0, a.y0, a.x, a.y) : a.stroke!.pts);
  const draw = () => {
    frame.current = 0; const a = act.current; if (!a) return;
    if (a.work) { a.page.paint(a.work); return; }
    const cx = on(a.page); live.current!.style.mixBlendMode = a.tool === "hl" ? "multiply" : "";
    if (a.snapped) drawObj(cx, a.snapped, pics);
    else if (a.stroke) drawObj(cx, inkNow(a, ptsOf(a)), pics);
    else if (a.loop) { cx.strokeStyle = "#4f6bed"; cx.fillStyle = "rgba(79,107,237,.08)"; cx.lineWidth = 1.4 / st.current.px; cx.setLineDash([5 / st.current.px, 4 / st.current.px]); cx.beginPath(); for (let i = 0; i < a.loop.length; i += 2) cx.lineTo(a.loop[i], a.loop[i + 1]); cx.fill(); cx.stroke(); cx.setLineDash([]); }
    else if (a.tool === "snip") { const [x, y, w, h] = [Math.min(a.x0, a.x), Math.min(a.y0, a.y), Math.abs(a.x - a.x0), Math.abs(a.y - a.y0)]; cx.fillStyle = "rgba(15,23,42,.35)"; cx.fillRect(0, 0, a.page.page.w, a.page.page.h); cx.clearRect(x, y, w, h); cx.strokeStyle = "#4f6bed"; cx.lineWidth = 1.5 / st.current.px; cx.strokeRect(x, y, w, h); }
    else drawObj(cx, shapeNow(a), pics);
  };
  const soon = () => { frame.current ||= requestAnimationFrame(draw); };
  /** The colour most of the paper has around a point, for covering old ink on a page that is not white. */
  const paperAt = (a: PageApi, x: number, y: number) => {
    const b = a.base(); if (!b) return "#ffffff"; const k = b.width / a.page.w, r = Math.round(14 * k), d = b.getContext("2d")!.getImageData(Math.max(0, Math.round(x * k) - r), Math.max(0, Math.round(y * k) - r), 2 * r, 2 * r).data, n = new Map<string, number>();
    for (let i = 0; i < d.length; i += 16) if (d[i + 3]) { const h = "#" + [d[i], d[i + 1], d[i + 2]].map((v) => (v & 0xfc).toString(16).padStart(2, "0")).join(""); n.set(h, (n.get(h) ?? 0) + 1); }
    const best = [...n].sort((p, q) => q[1] - p[1])[0]?.[0] ?? "#ffffff"; return best === "#fcfcfc" ? "#ffffff" : best;
  };
  const rub = (a: Act, x: number, y: number) => {
    const q = prefs(), r = q.eraser === "part" ? q.eraserW / 2 / Math.max(1, st.current.zoom) : 5 / st.current.px * PX, list = a.work!, next: Obj[] = [];
    let changed = false;
    for (const o of list) {
      if (o.k === "ink" && q.eraser === "part") { const parts = rubInk(o, x, y, r); if (parts.length !== 1 || parts[0] !== o) changed = true; next.push(...parts); }
      else if ((o.k === "ink" || o.k === "shape") && hits(o, x, y, r)) changed = true; else next.push(o);
    }
    if (changed) { a.work = next; soon(); }
  };
  const pulse = (a: Act) => { const i = document.createElement("i"), g = a.page.el.getBoundingClientRect(), k = g.width / a.page.page.w; i.className = "ps-pulse"; i.style.transform = `translate(${a.x * k}px, ${a.y * k}px)`; a.page.el.append(i); setTimeout(() => i.remove(), 500); };
  const wait = (a: Act) => {
    clearTimeout(a.hold); if (a.tool !== "pen" || !prefs().snap || a.snapped) return;
    a.hold = window.setTimeout(() => { if (act.current !== a || a.stroke!.pts.length < 12) return; const q = prefs(), f = snap(a.stroke!.pts, q.c, Math.max(0.8, q.w)); if (f) { a.snapped = f; pulse(a); navigator.vibrate?.(8); soon(); } }, HOLD_MS);
  };
  const start = (e: PointerEvent, a: PageApi, tl: Tool) => {
    const [x, y] = pt(a, e), n: Act = { tool: tl, page: a, id: e.pointerId, x0: x, y0: y, x, y, hx: e.clientX, hy: e.clientY, shift: e.shiftKey, touch: e.pointerType === "touch" };
    if (sel) setSel(null);
    if (tl === "pen" || tl === "hl" || (tl === "white" && prefs().white === "brush")) { n.stroke = new Stroke(tl === "pen" ? prefs().pen : tl, 0.55 / st.current.px * PX); n.stroke.add({ x, y, t: e.timeStamp, p: realPressure(e), tiltX: e.tiltX, tiltY: e.tiltY }); }
    if (tl === "white") n.c = prefs().whitePick ? paperAt(a, x, y) : "#ffffff";
    if (tl === "lasso") n.loop = [x, y];
    act.current = n;
    if (tl === "eraser") { n.work = a.page.objs; rub(n, x, y); } else soon();
    wait(n);
  };
  const move = (e: PointerEvent) => {
    const a = act.current; if (!a || e.pointerId !== a.id) return;
    const list = e.getCoalescedEvents?.() ?? [], all = list.length ? list : [e]; a.shift = e.shiftKey;
    for (const q of all) {
      const [x, y] = pt(a.page, q); a.x = x; a.y = y;
      if (a.snapped) continue;
      a.stroke?.add({ x, y, t: q.timeStamp, p: realPressure(q), tiltX: q.tiltX, tiltY: q.tiltY });
      if (a.loop) a.loop.push(x, y);
      if (a.tool === "eraser") rub(a, x, y);
    }
    if (a.snapped && (a.snapped.s === "line" || a.snapped.s === "arrow") && Math.hypot(e.clientX - a.hx, e.clientY - a.hy) > 8) a.snapped = { ...a.snapped, w: round(a.x - a.snapped.x), h: round(a.y - a.snapped.y) }; // the end still follows the pen
    if (Math.hypot(e.clientX - a.hx, e.clientY - a.hy) > 4 && !a.snapped) { a.hx = e.clientX; a.hy = e.clientY; wait(a); }
    if (a.tool !== "eraser") soon();
  };
  const drop = () => { const a = act.current; if (!a) return; clearTimeout(a.hold); cancelAnimationFrame(frame.current); frame.current = 0; act.current = null; if (a.work) a.page.paint(); off(); };
  const end = (e: PointerEvent) => {
    const a = act.current; if (!a || e.pointerId !== a.id) return;
    const id = a.page.page.id, add = (o: Obj) => flushSync(() => s.edit(setObjs(s.doc, id, (l) => [...l, { ...o, id: newId() }])));
    clearTimeout(a.hold); cancelAnimationFrame(frame.current); frame.current = 0; act.current = null;
    const [x, y] = pt(a.page, e), far = Math.hypot(a.x - a.x0, a.y - a.y0) * st.current.px;
    if (a.work) { const w = a.work; if (w !== a.page.page.objs) flushSync(() => s.edit(setObjs(s.doc, id, () => w))); }
    else if (a.snapped) add(a.snapped);
    else if (a.stroke) add(inkNow(a, lineOnly(a) ? ptsOf(a) : a.stroke.end(x, y)));
    else if (a.loop) {
      const got = far < 6 && a.loop.length < 24 ? [topAt(a.page.page.objs, a.x0, a.y0, 6 / st.current.px)].flatMap((o) => (o ? [o] : [])) : lassoed(a.page.page.objs, a.loop);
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
  const hover = (e: PointerEvent) => {
    const el = tip.current!, q = prefs(), tl = e.pointerType === "pen" ? barrel.current.tool(e, tool) : tool;
    if (e.pointerType === "touch" || (e.buttons !== 0 && !act.current) || space.current || !["pen", "hl", "eraser", "white"].includes(tl) || !mine(e) || !pageAt(e.clientX, e.clientY)) { el.hidden = true; return; }
    const w = tl === "pen" ? Math.max(3, q.w * px) : tl === "hl" ? q.hlW * px : tl === "white" ? (q.white === "rect" ? 4 : q.whiteW * px) : q.eraser === "part" ? (q.eraserW / Math.max(1, zoom)) * px : 12, r = box.current!.getBoundingClientRect();
    const lean = Math.min(1, Math.hypot(e.tiltX || 0, e.tiltY || 0) / 60), flat = tl === "pen" && q.pen === "fountain" ? 1 - lean * 0.55 : 1;
    el.hidden = false; el.dataset.rub = tl === "eraser" || tl === "white" ? "1" : ""; el.style.setProperty("--c", tl === "hl" ? q.hlC : tl === "pen" ? q.c : "transparent");
    el.style.width = el.style.height = `${w}px`; el.style.transform = `translate(${e.clientX - r.left - w / 2}px, ${e.clientY - r.top - w / 2}px) rotate(${Math.atan2(e.tiltY || 0, e.tiltX || 0)}rad) scaleX(${flat})`;
  };
  h.current.down = (e) => {
    if (!mine(e)) return;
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
  h.current.wheel = (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = box.current!.getBoundingClientRect(); zoomAt(st.current.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (Math.abs(e.deltaY) < 20 ? 0.012 : 0.004)), e.clientX - r.left, e.clientY - r.top); };

  const taps = useRef(new TapGesture()), fg = useRef<{ mode: "" | "pan" | "pinch" | "done"; x: number; y: number; vx: number; vy: number; t: number; d: number; z: number; raf: number }>({ mode: "", x: 0, y: 0, vx: 0, vy: 0, t: 0, d: 1, z: 1, raf: 0 });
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
  };
  h.current.tm = (e) => {
    const g = fg.current, f = fingers(e.touches), el = box.current!; for (const c of f) taps.current.move(c.identifier, c.clientX, c.clientY);
    if (!mine(e)) return; if (e.cancelable && (g.mode || DRAWS.includes(tool))) e.preventDefault();
    if (penDown.current) return;
    if (g.mode === "pan" && f.length === 1) {
      const dx = f[0].clientX - g.x, dy = f[0].clientY - g.y, dt = Math.max(1, e.timeStamp - g.t); el.scrollLeft -= dx; el.scrollTop -= dy;
      g.vx = g.vx * 0.6 + (dx / dt) * 0.4; g.vy = g.vy * 0.6 + (dy / dt) * 0.4; g.x = f[0].clientX; g.y = f[0].clientY; g.t = e.timeStamp;
    } else if (g.mode === "pinch" && f.length === 2 && !taps.current.maybe) {
      const r = el.getBoundingClientRect(), x = (f[0].clientX + f[1].clientX) / 2, y = (f[0].clientY + f[1].clientY) / 2, z = (g.z * Math.hypot(f[0].clientX - f[1].clientX, f[0].clientY - f[1].clientY)) / g.d;
      el.scrollLeft -= x - g.x; el.scrollTop -= y - g.y; g.x = x; g.y = y;
      if (Math.abs(z / st.current.zoom - 1) > 0.004 && (Math.abs(z / g.z - 1) > 0.04 || st.current.zoom !== g.z)) zoomAt(z, x - r.left, y - r.top);
    }
  };
  h.current.te = (e) => {
    const g = fg.current, left = fingers(e.touches);
    for (const c of fingers(e.changedTouches)) { const did = e.type === "touchcancel" ? null : taps.current.up(c.identifier, e.timeStamp); if (e.type === "touchcancel") taps.current.cancel(); if (did === "undo") s.undo(); else if (did === "redo") s.redo(); }
    if (g.mode === "pan" && !left.length && e.timeStamp - g.t < 60) { // the page goes on a little after a flick
      const el = box.current!; let { vx, vy } = g, at = performance.now();
      const step = (now: number) => { const dt = Math.min(40, now - at); at = now; el.scrollLeft -= vx * dt; el.scrollTop -= vy * dt; const k = 0.996 ** dt; vx *= k; vy *= k; if (Math.hypot(vx, vy) > 0.03) g.raf = requestAnimationFrame(step); };
      g.raf = requestAnimationFrame(step);
    }
    g.mode = left.length ? "done" : "";
  };
  useEffect(() => {
    const el = box.current!, down = (e: PointerEvent) => h.current.down(e), mv = (e: PointerEvent) => h.current.move(e), up = (e: PointerEvent) => h.current.up(e), ts = (e: TouchEvent) => h.current.ts(e), tm = (e: TouchEvent) => h.current.tm(e), te = (e: TouchEvent) => h.current.te(e), wh = (e: WheelEvent) => h.current.wheel(e), no = { passive: false };
    const out = () => { if (tip.current) tip.current.hidden = true; };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up); el.addEventListener("pointerleave", out);
    el.addEventListener("touchstart", ts, no); el.addEventListener("touchmove", tm, no); el.addEventListener("touchend", te); el.addEventListener("touchcancel", te); el.addEventListener("wheel", wh, no);
    // A mouse that pans may leave the stage.
    const far = (e: PointerEvent) => { if (pan.current?.id === e.pointerId && !el.contains(e.target as Node)) h.current.move(e); }; addEventListener("pointermove", far);
    const key = (e: KeyboardEvent) => { if (e.code !== "Space") return; const typing = (e.target as Element | null)?.closest?.("input,textarea,select,button,a,[contenteditable=true],[role=dialog]"); if (e.type === "keydown" && typing) return; space.current = e.type === "keydown"; el.toggleAttribute("data-grab", space.current); if (space.current) { e.preventDefault(); out(); } }, blur = () => { space.current = false; el.removeAttribute("data-grab"); };
    addEventListener("keydown", key); addEventListener("keyup", key); addEventListener("blur", blur);
    return () => { el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); el.removeEventListener("pointerleave", out); el.removeEventListener("touchstart", ts); el.removeEventListener("touchmove", tm); el.removeEventListener("touchend", te); el.removeEventListener("touchcancel", te); el.removeEventListener("wheel", wh); removeEventListener("pointermove", far); removeEventListener("keydown", key); removeEventListener("keyup", key); removeEventListener("blur", blur); cancelAnimationFrame(fg.current.raf); drop(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { drop(); tip.current!.hidden = true; }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = useRef<[number, number]>([0, 0]), textOn = tool === "hand";
  return (
    <div className="ps-stage" data-night={night || undefined}>
      <style>{PDF_TEXT_CSS}</style>
      <div ref={box} dir="ltr" className="ps-scroll" data-tool={tool} data-draws={DRAWS.includes(tool) || undefined} tabIndex={0} role="region" aria-label={t("pdfst.pages")} data-testid="ps-scroll"
        onScroll={() => look.current()} onContextMenu={(e) => { if (DRAWS.includes(tool)) e.preventDefault(); }} onPointerDownCapture={(e) => { press.current = [e.clientX, e.clientY]; }}
        onClick={(e) => { if (DRAWS.includes(tool) || !mine(e.nativeEvent) || Math.hypot(e.clientX - press.current[0], e.clientY - press.current[1]) > 6 || !getSelection()?.isCollapsed) return; const a = pageAt(e.clientX, e.clientY); if (!a) { if (sel) setSel(null); return; } const [x, y] = pt(a, e); onTap(a.page.id, x, y); }}
        onDoubleClick={(e) => { if (reading || !mine(e.nativeEvent)) return; const a = pageAt(e.clientX, e.clientY); if (!a) return; const [x, y] = pt(a, e), o = topAt(a.page.objs, x, y, 4 / px); if (o && (o.k === "text" || o.k === "math" || o.k === "note")) { getSelection()?.removeAllRanges(); onEdit(a.page.id, o); } }}>
        <div className="ps-sheet" style={{ width: lay.W, height: lay.H }}>
          {pages.map((g, i) => i >= range[0] && i <= range[1] && (
            <div key={g.id} className="ps-slot" style={{ top: lay.at[i].top, left: lay.at[i].left }}>
              <PageView s={s} page={g} n={i + 1} px={px} tick={view.tick} text={textOn} hide={hide} reg={reg}>{children(g.id, px)}</PageView>
            </div>))}
        </div>
      </div>
      <div ref={tip} hidden className="ps-tip" aria-hidden />
      {over}
    </div>
  );
}
