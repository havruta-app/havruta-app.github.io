/** One page of the studio: its picture with the marks, and the file's own text for selecting. Mounted only near the screen. */
import { memo, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Obj, Page } from "./engine/model";
import { nightPage, pageBase, paintMarks, sharp, sharpPart, type Win } from "./render";
import type { Session } from "./session";

export interface PageApi { el: HTMLDivElement; page: Page; /** Draws these marks instead of the page's own, until the next change. */ paint: (objs?: Obj[]) => void; base: () => HTMLCanvasElement | null }
/*
 * Three layers: the page itself (`base`, drawn by pdf.js once and kept), the page with its marks (the canvas on the screen,
 * touched only when something was added, undone or erased), and what is being written now (engine/live.ts, over both).
 * Zoomed in far, a whole sharp page is more than a tablet can hold: then the part on the screen (`part`) is drawn sharp over it.
 */

export const PageView = memo(function PageView({ s, page, n, px, part, tick, text, hide, reg, children }: {
  s: Session; page: Page; n: number; /** CSS pixels for one point. */ px: number; part?: Win; tick: number; /** The page's text can be selected. */ text: boolean; /** A mark that is being edited over the page. */ hide?: string; reg: (id: string, a: PageApi | null) => void; children?: ReactNode;
}) {
  const { t } = useTranslation();
  const el = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), layer = useRef<HTMLDivElement>(null), base = useRef<HTMLCanvasElement | null>(null), fine = useRef<HTMLCanvasElement>(null), fineBase = useRef<{ c: HTMLCanvasElement; v: Win; k: number } | null>(null);
  const now = useRef(page), painted = useRef<{ objs: Obj[]; tick: number; hide?: string } | null>(null); now.current = page;
  const paint = useRef((_?: Obj[]) => {});
  paint.current = (objs) => {
    const c = cv.current, b = base.current; if (!c || !b) return;
    const cx = c.getContext("2d")!, list = objs ?? (hide ? page.objs.filter((o) => o.id !== hide) : page.objs), was = painted.current;
    // One more stroke on top: only it is drawn.
    if (!objs && was && !hide && !was.hide && was.tick === tick && c.width === b.width && list.length === was.objs.length + 1 && was.objs.every((o, i) => o === list[i])) paintMarks(cx, list.slice(-1), b.width / page.w, s, nightPage(page));
    else { if (c.width !== b.width || c.height !== b.height) { c.width = b.width; c.height = b.height; } cx.setTransform(1, 0, 0, 1, 0, 0); cx.drawImage(b, 0, 0); paintMarks(cx, list, b.width / page.w, s, nightPage(page)); }
    painted.current = objs ? null : { objs: list, tick, hide };
    const f = fineBase.current, d = fine.current; if (f && d) { if (d.width !== f.c.width || d.height !== f.c.height) { d.width = f.c.width; d.height = f.c.height; } const dx = d.getContext("2d")!; dx.setTransform(1, 0, 0, 1, 0, 0); dx.drawImage(f.c, 0, 0); paintMarks(dx, list, f.k, s, nightPage(page), -f.v.x * f.k, -f.v.y * f.k); }
  };
  useLayoutEffect(() => { const a: PageApi = { el: el.current!, get page() { return now.current; }, paint: (o) => paint.current(o), base: () => base.current }; reg(page.id, a); return () => reg(page.id, null); }, [page.id, reg]);
  useLayoutEffect(() => { paint.current(); }, [page.objs, tick, hide]);

  // The page itself is drawn again, sharp, a moment after the zoom rests; until then the last picture is stretched.
  useEffect(() => {
    let job: ReturnType<typeof pageBase> | null = null;
    const id = setTimeout(() => { job = pageBase(s, now.current, sharp(now.current, px)); void job.done.then((c) => { if (c) { base.current = c; painted.current = null; paint.current(); } }); }, base.current ? 160 : 0);
    return () => { clearTimeout(id); job?.stop(); };
  }, [s, s.pdf, page.src, page.rot, page.tpl, page.gap, page.fine, page.tint, page.w, page.h, px]);
  useEffect(() => {
    const d = fine.current!; if (!part) { fineBase.current = null; d.hidden = true; d.width = 0; return; }
    const v = part, k = sharpPart(v, px), job = pageBase(s, now.current, k, v);
    void job.done.then((c) => { if (!c) return; fineBase.current = { c, v, k }; const g = now.current; Object.assign(d.style, { left: `${(v.x / g.w) * 100}%`, top: `${(v.y / g.h) * 100}%`, width: `${(v.w / g.w) * 100}%`, height: `${(v.h / g.h) * 100}%` }); d.hidden = false; painted.current = null; paint.current(); });
    return () => job.stop();
  }, [s, s.pdf, part, page.src, page.rot, page.tpl, page.gap, page.fine, page.tint, page.w, page.h, px]);
  useEffect(() => { const c = cv.current, d = fine.current; return () => { fineBase.current = null; if (d) d.width = 0; if (base.current) { base.current.width = 0; base.current = null; } if (c) c.width = 0; }; }, []);

  useEffect(() => {
    const box = layer.current, pdf = s.pdf; if (!text || !box || !pdf || page.src === null) return;
    let dead = false, stop = () => {};
    const id = setTimeout(() => void (async () => {
      const pdfjs = await import("pdfjs-dist"), pg = await pdf.getPage(page.src! + 1), content = await pg.getTextContent(); if (dead) return;
      const rotation = (pg.rotate + page.rot) % 360, one = pg.getViewport({ scale: 1, rotation }), vp = pg.getViewport({ scale: (page.w * px) / one.width, rotation });
      box.replaceChildren(); box.style.setProperty("--total-scale-factor", String(vp.scale)); box.style.setProperty("--scale-factor", String(vp.scale));
      const tl = new pdfjs.TextLayer({ textContentSource: content, container: box, viewport: vp }); stop = () => tl.cancel(); await tl.render();
    })().catch(() => { /* no text to select */ }), 200);
    return () => { dead = true; clearTimeout(id); stop(); box.replaceChildren(); };
  }, [s, s.pdf, text, page.src, page.rot, page.w, px]);

  return (
    <div ref={el} data-page={page.id} data-n={n} role="img" aria-label={t("pdfst.pageAria", { n })} className="ps-page" style={{ width: page.w * px, height: page.h * px }}>
      <canvas ref={cv} className="ps-canvas" data-testid="ps-canvas" />
      <canvas ref={fine} className="ps-fine" data-testid="ps-fine" hidden aria-hidden />
      {text && <div ref={layer} className="pdfText" />}
      {children}
    </div>
  );
});
