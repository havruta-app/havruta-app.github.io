/** Choosing the kind of paper: small pictures of the real pages, how close its lines are, and its colour. */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { drawPaint, pathOf } from "./engine/draw";
import { TEMPLATES, TINTS, type Look } from "./engine/model";
import { paper } from "./engine/shapes";
import "./paper.css";

function PaperPic({ k }: { k: Look }) {
  const ref = useRef<HTMLCanvasElement>(null), { tpl, fine, tint } = k;
  useEffect(() => { const c = ref.current!, cx = c.getContext("2d")!; c.width = 238; c.height = 337; cx.fillStyle = "#fff"; cx.fillRect(0, 0, 238, 337); cx.scale(0.8, 0.8); for (const p of paper({ tpl, fine, tint }, 297.5, 421)) drawPaint(cx, new Path2D(pathOf(p.d)), p.stroke && tint !== TINTS[3] ? { ...p, stroke: "#8ea3c8" } : p); }, [tpl, fine, tint]);
  return <canvas ref={ref} aria-hidden />;
}
export function PaperPick({ v, on }: { v: Look; on: (l: Look) => void }) {
  const { t } = useTranslation(), rows = v.tpl === "lined" || v.tpl === "cornell", close = v.tpl !== "blank" && v.tpl !== "cornell", tint = v.tint ?? TINTS[0];
  return <div className="space-y-3">
    <div role="radiogroup" aria-label={t("pdfst.paperKind")} className="ps-papers">{TEMPLATES.map((k) => <button key={k} type="button" role="radio" aria-checked={v.tpl === k} onClick={() => on({ ...v, tpl: k })}><PaperPic k={{ ...v, tpl: k }} /><span>{t(`pdfst.tpl.${k}`)}</span></button>)}</div>
    <div className="ps-paper-more">
      <span role="radiogroup" aria-label={t("pdfst.paperTint")} className="ps-tints">{TINTS.map((c, i) => <button key={c} type="button" role="radio" aria-checked={tint === c} aria-label={t(`pdfst.tint.${i}`)} title={t(`pdfst.tint.${i}`)} style={{ background: c }} onClick={() => on({ ...v, tint: c })} />)}</span>
      {close && <span role="radiogroup" aria-label={t("pdfst.spacing")} className="ps-close">{[false, true].map((f) => <button key={String(f)} type="button" role="radio" aria-checked={!!v.fine === f} onClick={() => on({ ...v, fine: f })}>{t(`pdfst.${rows ? "rows" : "squares"}.${f ? "fine" : "wide"}`)}</button>)}</span>}
    </div>
  </div>;
}
