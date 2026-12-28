/** Pens as they look in the hand: a nib in its colour, a line drawn with it, and the pinned pens at the edge of the page. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { drawPaint, pathOf } from "./engine/draw";
import { inkPaint } from "./engine/ink";
import { Ic } from "./icons";
import { FAVS_MAX, hlNow, lookOf, penNow, sameFav, setPrefs, takeFav, usePrefs, type Fav, type Tool } from "./prefs";

/** The tip points up. Its colour is the ink, and the stripe under it is as thick as the line. */
export function Nib({ f }: { f: Fav }) {
  const thick = f.pen === "hl" ? 3 + f.w * 0.22 : 1.2 + f.w * 1.1;
  return (
    <svg className="ps-nib" viewBox="0 0 28 44" aria-hidden="true" focusable="false">
      <g className="ps-nib-body">
        {f.pen === "hl" ? <><path d="M6 20h16v24H6z" /><path className="ps-nib-metal" d="M8 13h12l2 7H6z" /></> : f.pen === "pencil" ? <><path d="M8 18h12v26H8z" /><path className="ps-nib-wood" d="M14 3l6 15H8z" /></> : <><path d="M8 22h12v22H8z" /><path className="ps-nib-metal" d={f.pen === "calli" ? "M9.5 5h9l1.5 17H8z" : f.pen === "fountain" ? "M14 2l6 12-2 8h-8l-2-8z" : "M12.5 8h3L20 22H8z"} /></>}
      </g>
      <path fill={f.c} d={f.pen === "hl" ? "M9 13l1-6 8-3v9z" : f.pen === "pencil" ? "M14 3l2.2 5.500h-4.400z" : f.pen === "calli" ? "M9.5 5h9l.4 4.500H9.100z" : f.pen === "fountain" ? "M14 2l3 6-3 7-3-7z" : "M12.8 4.500a1.2 1.2 0 0 1 2.4 0l.6 4h-3.600z"} />
      <rect fill={f.c} opacity={f.pen === "hl" ? 0.85 : 1} x="8" width="12" y={33 - thick / 2} height={thick} rx={Math.min(3, thick / 2)} />
    </svg>
  );
}

const WAVE = Array.from({ length: 41 }, (_, i) => { const k = i / 40; return [14 + k * 212, 30 + Math.sin(k * Math.PI * 2.4) * 15 * (0.55 + k * 0.45), 0.25 + 0.6 * Math.sin(k * Math.PI)]; }).flat();
/** A line drawn with the pen as it is set now: the same drawing the page gets. */
export function StrokePreview({ f }: { f: Fav }) {
  const ref = useRef<HTMLCanvasElement>(null), { pen, c, w, a } = f;
  useEffect(() => { const cv = ref.current!, k = Math.min(3, window.devicePixelRatio || 1) * 1.15, cx = cv.getContext("2d")!; cv.width = 240 * k; cv.height = 60 * k; cx.scale(k, k); const pts = pen === "calli" ? WAVE.map((v, i) => (i % 3 === 2 ? 0.14 + 0.8 * Math.abs(Math.sin(Math.atan2(Math.cos(((i / 3) / 40) * Math.PI * 2.4) * 15, 28) + Math.PI / 4)) : v)) : WAVE; for (const p of inkPaint({ id: "p", k: "ink", ...lookOf({ pen, c, w, a }), pts })) drawPaint(cx, new Path2D(pathOf(p.d)), { ...p, multiply: false }); }, [pen, c, w, a]);
  return <canvas ref={ref} className="ps-wave" aria-hidden data-testid="ps-wave" />;
}

export function FavPens({ tool, onTool }: { tool: Tool; onTool: (t: Tool) => void }) {
  const { t } = useTranslation(), p = usePrefs(), [edit, setEdit] = useState(false), now = tool === "hl" ? hlNow(p) : penNow(p), held = tool === "pen" || tool === "hl", here = p.favs.findIndex((f) => sameFav(f, now)), favs = (l: Fav[]) => setPrefs({ favs: l });
  const name = (f: Fav, i: number) => t("pdfst.fav", { n: i + 1, what: t(f.pen === "hl" ? "pdfst.tool.hl" : `pdfst.pen.${f.pen}`) });
  if (!p.favOpen) return <button type="button" className="ps-favs-tab" data-testid="ps-favs-tab" aria-expanded={false} aria-label={t("pdfst.favOpen")} title={t("pdfst.favOpen")} onClick={() => setPrefs({ favOpen: true })}><Ic n="star2" /></button>;
  const shift = (i: number, d: number) => { const l = [...p.favs], [x] = l.splice(i, 1); l.splice(i + d, 0, x); favs(l); };
  return (
    <div className="ps-favs" role="toolbar" aria-orientation="vertical" aria-label={t("pdfst.favs")} data-testid="ps-favs" data-edit={edit || undefined}>
      <button type="button" className="ps-favs-hide" aria-expanded aria-label={t("pdfst.favHide")} title={t("pdfst.favHide")} onClick={() => setPrefs({ favOpen: false })}><i /></button>
      {p.favs.map((f, i) => <div key={i} className="ps-fav-row">
        <button type="button" className="ps-fav" aria-pressed={held && sameFav(f, now)} aria-label={name(f, i)} title={name(f, i)} onClick={() => { setPrefs(takeFav(f)); onTool(f.pen === "hl" ? "hl" : "pen"); }}><Nib f={f} /></button>
        {edit && <span className="ps-fav-edit"><button type="button" disabled={!i} aria-label={t("pdfst.moveUp")} onClick={() => shift(i, -1)}><Ic n="front" /></button><button type="button" disabled={i === p.favs.length - 1} aria-label={t("pdfst.moveDown")} onClick={() => shift(i, 1)}><Ic n="back" /></button><button type="button" aria-label={t("pdfst.favDrop", { what: name(f, i) })} onClick={() => favs(p.favs.filter((_, j) => j !== i))}><Ic n="x" /></button></span>}
      </div>)}
      <button type="button" className="ps-favs-act" disabled={!held || here >= 0 || p.favs.length >= FAVS_MAX} aria-label={t("pdfst.favKeep")} title={t("pdfst.favKeep")} onClick={() => favs([...p.favs, now])}><Ic n="plus" /></button>
      <button type="button" className="ps-favs-act" aria-pressed={edit} aria-label={t("pdfst.favEdit")} title={t("pdfst.favEdit")} onClick={() => setEdit(!edit)}><Ic n={edit ? "check" : "sliders"} /></button>
    </div>
  );
}
