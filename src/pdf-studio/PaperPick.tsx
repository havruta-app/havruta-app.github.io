/** Choosing the kind of paper: small pictures of the real pages. */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { drawPaint, pathOf } from "./engine/draw";
import { TEMPLATES, type Template } from "./engine/model";
import { paper } from "./engine/shapes";
import "./paper.css";

function PaperPic({ k }: { k: Template }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current!, cx = c.getContext("2d")!; c.width = 238; c.height = 337; cx.fillStyle = "#fff"; cx.fillRect(0, 0, 238, 337); cx.scale(0.8, 0.8); for (const p of paper(k, 297.5, 421)) drawPaint(cx, new Path2D(pathOf(p.d)), { ...p, stroke: p.stroke && "#8ea3c8" }); }, [k]);
  return <canvas ref={ref} aria-hidden />;
}
export function PaperPick({ v, on }: { v: Template; on: (t: Template) => void }) {
  const { t } = useTranslation();
  return <div role="radiogroup" aria-label={t("pdfst.paperKind")} className="ps-papers">{TEMPLATES.map((k) => <button key={k} type="button" role="radio" aria-checked={v === k} onClick={() => on(k)}><PaperPic k={k} /><span>{t(`pdfst.tpl.${k}`)}</span></button>)}</div>;
}
