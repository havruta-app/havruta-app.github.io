/**
 * The enlarged writing area: a strip at the bottom that shows a small part of the page, two or three times larger. What
 * is written in it lands small and tidy on the page. Near the end of the strip it moves on by itself, in the direction of
 * the writing, and at the end of the line it goes to the next one.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { drawPaint, light, pathOf } from "./engine/draw";
import { realPressure } from "./engine/gestures";
import { Stroke, type Sample } from "./engine/ink";
import { expected, LiveInk, LiveLayer, onSpot, passed, spotOf, type Spot } from "./engine/live";
import { erase, newId, setObjs, type Page } from "./engine/model";
import { advance, nearEnd, nextLine, type Region } from "./engine/ruler";
import { paper } from "./engine/shapes";
import { Ic } from "./icons";
import { hlNow, lookOf, penNow, setPrefs, usePrefs, type Tool } from "./prefs";
import { nightPage, paintMarks } from "./render";
import type { Session } from "./session";

export function EasyPad({ s, page, tool, region, onRegion, base, onClose, tick }: { s: Session; page: Page; tool: Tool; region: Region; onRegion: (r: Region) => void; /** The picture of the page, for files that are not paper of ours. */ base: () => HTMLCanvasElement | null; onClose: () => void; tick: number }) {
  const { t } = useTranslation(), p = usePrefs(), box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), layer = useRef<LiveLayer | null>(null), [size, setSize] = useState<[number, number]>([0, 0]);
  const act = useRef<{ id: number; spot: Spot; ink: LiveInk | null; r: Region; last: number; objs: Page["objs"]; far: number } | null>(null), wait = useRef(0), k = size[0] / region.w, dpr = Math.min(2, window.devicePixelRatio || 1);
  useLayoutEffect(() => { const el = box.current!, see = () => setSize([el.clientWidth, el.clientHeight]), ro = new ResizeObserver(see); ro.observe(el); see(); return () => ro.disconnect(); }, []);
  // The strip has the shape of the screen: its height on the page follows from its width.
  useEffect(() => { const h = size[0] ? (region.w * size[1]) / size[0] : 0; if (h && Math.abs(h - region.h) > 0.5) onRegion({ ...region, h, y: Math.max(0, Math.min(page.h - h, region.y)) }); }, [size, region, onRegion, page.h]);
  const paint = useCallback((objs = page.objs) => {
    const c = cv.current; if (!c || !size[0]) return; const W = Math.round(size[0] * dpr), H = Math.round(size[1] * dpr); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const cx = c.getContext("2d")!, z = W / region.w, b = base(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = "#fff"; cx.fillRect(0, 0, W, H);
    if (page.src === null) { cx.setTransform(z, 0, 0, z, -region.x * z, -region.y * z); for (const x of paper({ tpl: page.tpl ?? "blank", fine: page.fine, tint: page.tint }, page.w, page.h)) drawPaint(cx, new Path2D(pathOf(x.d)), x); }
    else if (b) { const q = b.width / page.w; cx.imageSmoothingQuality = "high"; cx.drawImage(b, region.x * q, region.y * q, region.w * q, region.h * q, 0, 0, W, H); }
    paintMarks(cx, objs, z, s, nightPage(page), -region.x * z, -region.y * z);
  }, [page, region, size, dpr, s, base]);
  useLayoutEffect(() => { paint(); }, [paint, tick]);
  useEffect(() => () => { clearTimeout(wait.current); layer.current?.free(); }, []);
  const row = page.src === null && (page.tpl === "lined" || page.tpl === "cornell") ? Math.max(1, Math.round((region.h * 0.6) / ((page.fine ? 6 : 8) * 2.8346))) * (page.fine ? 6 : 8) * 2.8346 : undefined;

  const h = useRef({ down: (_: PointerEvent) => {}, move: (_: PointerEvent) => {}, up: (_: PointerEvent) => {} });
  const point = (a: NonNullable<typeof act.current>, e: PointerEvent): Sample => { const [x, y] = onSpot(a.spot, e); return { x: x + a.r.x, y: y + a.r.y, t: e.timeStamp, p: realPressure(e), tiltX: e.tiltX, tiltY: e.tiltY }; };
  const rub = (a: NonNullable<typeof act.current>, q: Sample) => { const n = erase(a.objs, q.x, q.y, p.eraser === "part" ? p.eraserW / 2 / k : 5 / k, { part: p.eraser === "part", hlOnly: p.hlOnly }); if (n !== a.objs) { a.objs = n; paint(n); } };
  h.current.down = (e) => {
    if (act.current || (e.pointerType === "mouse" && e.button !== 0) || (e.pointerType === "touch" && (p.penOnly || !e.isPrimary))) return; e.preventDefault(); clearTimeout(wait.current);
    try { box.current!.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    const spot = spotOf(box.current!.getBoundingClientRect(), region.w), rubs = tool === "eraser", fav = tool === "hl" ? hlNow(p) : penNow(p), look = lookOf(fav), dark = nightPage(page);
    let ink: LiveInk | null = null;
    if (!rubs) { layer.current ??= new LiveLayer(); const [a, b] = layer.current.open(box.current!, region.w, region.h, k * dpr); for (const c of [a, b]) c.translate(-region.x, -region.y); const l = dark ? { ...look, c: light(look.c), dark } : look; layer.current.soft(l); ink = new LiveInk(a, b, new Stroke(fav.pen, 0.55 / k), l); }
    const a = (act.current = { id: e.pointerId, spot, ink, r: region, last: e.timeStamp, objs: page.objs, far: NaN }), q = point(a, e); a.far = q.x; if (ink) { ink.stroke.add(q); ink.draw(); } else rub(a, q);
  };
  h.current.move = (e) => {
    const a = act.current; if (!a || a.id !== e.pointerId) return;
    for (const q of passed(e, a.last)) { const n = point(a, q); a.far = p.padRtl ? Math.min(a.far, n.x) : Math.max(a.far, n.x); if (a.ink) a.ink.stroke.add(n); else rub(a, n); } a.last = e.timeStamp; a.ink?.draw(expected(e).map((q) => point(a, q)));
  };
  h.current.up = (e) => {
    const a = act.current; if (!a || a.id !== e.pointerId) return; act.current = null;
    if (e.type === "pointercancel") { layer.current?.close(); paint(); return; }
    if (a.ink) { const q = point(a, e), look = { ...a.ink.look, c: tool === "hl" ? p.hlC : p.c }; delete look.dark; const pts = a.ink.stroke.end(q.x, q.y), sh = look.pen === "pencil" ? a.ink.stroke.shade : 0; flushSync(() => s.edit(setObjs(s.doc, page.id, (l) => [...l, { id: newId(), k: "ink", ...look, ...(sh ? { sh } : {}), pts }]))); }
    else if (a.objs !== page.objs) s.edit(setObjs(s.doc, page.id, () => a.objs));
    layer.current?.close();
    if (a.ink && nearEnd(a.r, a.far, p.padRtl)) wait.current = window.setTimeout(() => onRegion(advance(a.r, page.w, page.h, p.padRtl, row)), 450);
  };
  useEffect(() => {
    const el = box.current!, d = (e: PointerEvent) => h.current.down(e), m = (e: PointerEvent) => h.current.move(e), u = (e: PointerEvent) => h.current.up(e);
    el.addEventListener("pointerdown", d); el.addEventListener("pointermove", m); el.addEventListener("pointerrawupdate", m as EventListener); el.addEventListener("pointerup", u); el.addEventListener("pointercancel", u);
    return () => { el.removeEventListener("pointerdown", d); el.removeEventListener("pointermove", m); el.removeEventListener("pointerrawupdate", m as EventListener); el.removeEventListener("pointerup", u); el.removeEventListener("pointercancel", u); };
  }, []);
  const go = (r: Region) => { clearTimeout(wait.current); onRegion(r); }, on = () => advance(region, page.w, page.h, p.padRtl, row), back = () => ({ ...region, x: Math.max(0, Math.min(page.w - region.w, region.x + (p.padRtl ? 1 : -1) * region.w * 0.7)) });
  const width = (w: number) => go({ ...region, w, x: Math.max(0, Math.min(page.w - w, region.x + (p.padRtl ? region.w - w : 0))) });
  return (
    <section className="ps-easy" data-testid="ps-easy" aria-label={t("pdfst.easy")} data-x={Math.round(region.x)} data-y={Math.round(region.y)}>
      <div className="ps-easy-bar">
        <button type="button" className="ps-chip" onClick={() => setPrefs({ padRtl: !p.padRtl })} title={t("pdfst.easyDir")} aria-label={`${t("pdfst.easyDir")}: ${t(p.padRtl ? "pdfst.rtl" : "pdfst.ltr")}`}><Ic n={p.padRtl ? "wayRtl" : "wayLtr"} /> {t(p.padRtl ? "pdfst.rtl" : "pdfst.ltr")}</button>
        <span className="flex-1" />
        <button type="button" className="ps-mini" onClick={() => width(Math.min(page.w, region.w * 1.25))} aria-label={t("pdfst.zoomOut")}><Ic n="minus" /></button><button type="button" className="ps-mini" onClick={() => width(Math.max(80, region.w / 1.25))} aria-label={t("pdfst.zoomIn")}><Ic n="plus" /></button>
        <span className="ps-sep" />
        <button type="button" className="ps-mini" onClick={() => go(back())} aria-label={t("pdfst.easyBack")} title={t("pdfst.easyBack")}><Ic n={p.padRtl ? "arrowR" : "arrowL"} /></button><button type="button" className="ps-mini" onClick={() => go(on())} aria-label={t("pdfst.easyOn")} title={t("pdfst.easyOn")}><Ic n={p.padRtl ? "arrowL" : "arrowR"} /></button><button type="button" className="ps-mini" onClick={() => go(nextLine(region, page.w, page.h, p.padRtl, row))} aria-label={t("pdfst.easyLine")} title={t("pdfst.easyLine")}><Ic n="enter" /></button>
        <span className="ps-sep" /><button type="button" className="ps-mini" onClick={onClose} aria-label={t("pdfst.easyOff")}><Ic n="x" /></button>
      </div>
      <div ref={box} dir="ltr" className="ps-easy-pad" data-testid="ps-easy-pad"><canvas ref={cv} /><i aria-hidden style={{ insetInlineStart: p.padRtl ? 0 : undefined, insetInlineEnd: p.padRtl ? undefined : 0 }} /></div>
    </section>
  );
}
