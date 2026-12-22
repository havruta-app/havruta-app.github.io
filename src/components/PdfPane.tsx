/** One PDF page at a time with selectable text (pdf.js, loaded only here): page jump, zoom, and actions on selected text. */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { fixVisualHebrew, looksVisualHebrew } from "../study/search";
import { Alert } from "./ui";

/** The rules pdf.js needs to lay its invisible text over the page (from its pdf_viewer.css, Apache-2.0). */
const CSS = `.pdfText{position:absolute;text-align:initial;inset:0;overflow:clip;line-height:1;letter-spacing:normal;word-spacing:normal;text-size-adjust:none;transform-origin:0 0;z-index:1;--min-font-size:1;--text-scale-factor:calc(var(--total-scale-factor)*var(--min-font-size));--min-font-size-inv:calc(1/var(--min-font-size))}
.pdfText :is(span,br){color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0% 0%;user-select:text;-webkit-user-select:text}
.pdfText>:not(.markedContent),.pdfText .markedContent span:not(.markedContent){z-index:1;--font-height:0;font-size:calc(var(--text-scale-factor)*var(--font-height));--scale-x:1;--rotate:0deg;transform:rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv))}
.pdfText .markedContent{display:contents}.pdfText ::selection{background:rgb(90 120 255/.3)}`;

export interface PdfAction { id: string; label: string; run: (text: string, page: number) => void }

export function PdfPane({ blob, actions }: { blob: Blob; actions: PdfAction[] }) {
  const { t, i18n } = useTranslation();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [err, setErr] = useState(false);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [noText, setNoText] = useState(false);
  const [pick, setPick] = useState<{ text: string; top: number; start: number } | null>(null);
  const box = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let dead = false, stop: (() => void) | undefined;
    setDoc(null); setErr(false); setPage(1);
    void (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      const data = new Uint8Array(await blob.arrayBuffer());
      if (dead) return;
      const task = pdfjs.getDocument({ data });
      stop = () => void task.destroy();
      const d = await task.promise;
      if (!dead) setDoc(d);
    })().catch(() => { if (!dead) setErr(true); });
    return () => { dead = true; stop?.(); };
  }, [blob]);

  useEffect(() => {
    const el = box.current; if (!el) return;
    let id = 0;
    const ro = new ResizeObserver(() => { clearTimeout(id); id = window.setTimeout(() => setWidth(el.clientWidth), 120); });
    ro.observe(el); setWidth(el.clientWidth);
    return () => { clearTimeout(id); ro.disconnect(); };
  }, []);

  useEffect(() => {
    const cv = canvas.current, tl = layer.current, sh = sheet.current;
    if (!doc || !width || !cv || !tl || !sh) return;
    let dead = false, cancel = () => {};
    setPick(null); setErr(false);
    void (async () => {
      const pdfjs = await import("pdfjs-dist");
      const p = await doc.getPage(page);
      if (dead) return;
      const base = p.getViewport({ scale: 1 }), scale = Math.max(0.2, ((width - 16) / base.width) * zoom), vp = p.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(vp.width, vp.height));
      const next = document.createElement("canvas");
      next.width = Math.floor(vp.width * dpr); next.height = Math.floor(vp.height * dpr);
      const render = p.render({ canvas: next, viewport: p.getViewport({ scale: scale * dpr }) });
      cancel = () => render.cancel();
      await render.promise;
      if (dead) return;
      sh.style.width = `${vp.width}px`; sh.style.height = `${vp.height}px`;
      sh.style.setProperty("--total-scale-factor", String(scale)); sh.style.setProperty("--scale-factor", String(scale));
      cv.width = next.width; cv.height = next.height; cv.getContext("2d")?.drawImage(next, 0, 0);
      tl.replaceChildren();
      const content = await p.getTextContent();
      if (dead) return;
      setNoText(!content.items.some((x) => "str" in x && x.str.trim()));
      const text = new pdfjs.TextLayer({ textContentSource: content, container: tl, viewport: vp });
      cancel = () => text.cancel();
      await text.render();
    })().catch((e: Error) => { if (!dead && e.name !== "RenderingCancelledException" && e.name !== "AbortException") setErr(true); });
    return () => { dead = true; cancel(); };
  }, [doc, page, zoom, width]);

  // The two actions appear under the selected text and leave with the selection.
  const read = useCallback(() => {
    const s = getSelection(), el = layer.current;
    if (!s || s.isCollapsed || !el || !s.anchorNode || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) { setPick(null); return; }
    const raw = s.toString().trim();
    if (!raw) { setPick(null); return; }
    const r = s.getRangeAt(0).getBoundingClientRect(), rtl = document.documentElement.dir === "rtl";
    const start = rtl ? innerWidth - r.right : r.left;
    setPick({ text: looksVisualHebrew(raw) ? fixVisualHebrew(raw) : raw, top: Math.min(innerHeight - 56, Math.max(8, r.bottom + 8)), start: Math.max(8, Math.min(start, innerWidth - 300)) });
  }, []);
  useEffect(() => {
    let id = 0;
    const h = () => { clearTimeout(id); id = window.setTimeout(read, 180); };
    document.addEventListener("selectionchange", h);
    return () => { clearTimeout(id); document.removeEventListener("selectionchange", h); };
  }, [read]);

  const pages = doc?.numPages ?? 0;
  const to = (n: number) => setPage(Math.min(pages || 1, Math.max(1, n)));
  const btn = "min-h-9 min-w-9 rounded-lg px-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <style>{CSS}</style>
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-2 py-1 text-sm" role="toolbar" aria-label={t("studio.toolbar")}>
        <button type="button" className={btn} disabled={page <= 1} onClick={() => to(page - 1)} aria-label={t("studio.prev")}><span aria-hidden className="inline-block rtl:rotate-180">‹</span></button>
        <label className="flex items-center gap-1 text-xs text-slate-600">{t("studio.page")}
          <input key={page} type="number" min={1} max={pages || 1} defaultValue={page} onBlur={(e) => to(Number(e.target.value) || page)} onKeyDown={(e) => { if (e.key === "Enter") to(Number(e.currentTarget.value) || page); }}
            className="w-14 rounded-md border border-slate-300 bg-white px-1 py-1 text-center" /> <span className="tabular-nums">/ {pages || "…"}</span></label>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => to(page + 1)} aria-label={t("studio.next")}><span aria-hidden className="inline-block rtl:rotate-180">›</span></button>
        <span className="ms-auto flex items-center">
          <button type="button" className={btn} disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label={t("studio.zoomOut")}>−</button>
          <button type="button" className={`${btn} text-xs tabular-nums`} onClick={() => setZoom(1)} title={t("studio.fit")}>{Math.round(zoom * 100)}%</button>
          <button type="button" className={btn} disabled={zoom >= 3} onClick={() => setZoom((z) => Math.min(3, z + 0.25))} aria-label={t("studio.zoomIn")}>+</button>
        </span>
      </div>
      {err && <div className="p-3"><Alert tone="error">{t("studio.badPdf")}</Alert></div>}
      {noText && !err && <p className="bg-amber-50 px-3 py-1.5 text-xs text-amber-900">{t("studio.noText")}</p>}
      <div ref={box} className="min-h-0 flex-1 overflow-auto bg-slate-100 p-2" tabIndex={0} role="region" aria-label={t("studio.pageAria", { page })}
        onKeyDown={(e) => { if (e.target !== e.currentTarget) return; const fwd = i18n.dir() === "rtl" ? "ArrowLeft" : "ArrowRight", back = fwd === "ArrowLeft" ? "ArrowRight" : "ArrowLeft"; if (e.key === fwd || e.key === "PageDown") { e.preventDefault(); to(page + 1); } else if (e.key === back || e.key === "PageUp") { e.preventDefault(); to(page - 1); } }}>
        <div ref={sheet} dir="ltr" className="relative mx-auto bg-white shadow-sm" data-testid="pdf-page">
          <canvas ref={canvas} className="h-full w-full" aria-hidden />
          <div ref={layer} className="pdfText" />
        </div>
      </div>
      {pick && createPortal(
        <div role="toolbar" aria-label={t("studio.selection")} className="fixed z-[60] flex animate-pop gap-1 rounded-full bg-slate-800 p-1 text-xs text-white shadow-lg" style={{ top: pick.top, insetInlineStart: pick.start }}>
          {actions.map((a) => <button key={a.id} type="button" className="min-h-9 rounded-full px-3 font-medium hover:bg-white/15" onPointerDown={(e) => e.preventDefault()} onClick={() => { a.run(pick.text, page); getSelection()?.removeAllRanges(); setPick(null); }}>{a.label}</button>)}
        </div>, document.body)}
    </div>
  );
}
