/** Choosing the kind of paper: small pictures of the real pages, how close its lines are, and its colour. */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { drawPaint, pathOf } from "./engine/draw";
import { gapOf, GAPS, hasRows, TEMPLATES, TINTS, type Look } from "./engine/model";
import { paper } from "./engine/shapes";
import "./paper.css";

function PaperPic({ k }: { k: Look }) {
  const ref = useRef<HTMLCanvasElement>(null), { tpl, gap, fine, tint } = k;
  useEffect(() => { const c = ref.current!, cx = c.getContext("2d")!; c.width = 238; c.height = 337; cx.fillStyle = "#fff"; cx.fillRect(0, 0, 238, 337); cx.scale(0.8, 0.8); for (const p of paper({ tpl, gap, fine, tint }, 297.5, 421)) drawPaint(cx, new Path2D(pathOf(p.d)), p.stroke && tint !== TINTS[3] ? { ...p, stroke: "#8ea3c8" } : p); }, [tpl, gap, fine, tint]);
  return <canvas ref={ref} aria-hidden />;
}
/** Another kind: the size stays only between papers that are measured the same way. */
const like = (v: Look, tpl: Look["tpl"]): Look => (tpl === v.tpl ? v : hasRows(tpl) === hasRows(v.tpl) && v.tpl !== "blank" ? { ...v, tpl } : { tpl, tint: v.tint });
export function PaperPick({ v, on }: { v: Look; on: (l: Look) => void }) {
  const { t } = useTranslation(), rows = hasRows(v.tpl), G = rows ? GAPS.rows : GAPS.squares, gap = gapOf(v), size = (n: number) => on({ ...v, gap: n, fine: undefined }), mm = (n: number) => t("pdfst.mm", { n }), tint = v.tint ?? TINTS[0];
  return <div className="space-y-3">
    <div role="radiogroup" aria-label={t("pdfst.paperKind")} className="ps-papers">{TEMPLATES.map((k) => <button key={k} type="button" role="radio" aria-checked={v.tpl === k} onClick={() => on(like(v, k))}><PaperPic k={like(v, k)} /><span>{t(`pdfst.tpl.${k}`)}</span></button>)}</div>
    <div className="ps-paper-more">
      <span role="radiogroup" aria-label={t("pdfst.paperTint")} className="ps-tints">{TINTS.map((c, i) => <button key={c} type="button" role="radio" aria-checked={tint === c} aria-label={t(`pdfst.tint.${i}`)} title={t(`pdfst.tint.${i}`)} style={{ background: c }} onClick={() => on({ ...v, tint: c })} />)}</span>
    </div>
    {v.tpl !== "blank" && <div className="ps-gap"><label><span>{t(rows ? "pdfst.gapRows" : "pdfst.gapSquares")}</span><input type="range" min={G.min} max={G.max} step={0.5} value={gap} onChange={(e) => size(Number(e.target.value))} aria-valuetext={mm(gap)} /><b className="tabular-nums">{mm(gap)}</b></label>
      <span role="radiogroup" aria-label={t("pdfst.spacing")} className="ps-close">{G.quick.map((n) => <button key={n} type="button" role="radio" aria-checked={gap === n} aria-label={mm(n)} className="tabular-nums" onClick={() => size(n)}>{n}</button>)}</span></div>}
  </div>;
}
