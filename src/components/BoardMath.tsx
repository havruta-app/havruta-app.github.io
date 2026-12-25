import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { drawMath, MATH_FONT, mathSize, type Measure } from "../social/mathBox";
import { Button } from "./ui";

let ctx: CanvasRenderingContext2D | null = null;
export const mathMeasure: Measure = (s, fs, it) => { ctx ??= document.createElement("canvas").getContext("2d"); ctx!.font = `${it ? "italic " : ""}${fs}px ${MATH_FONT}`; return ctx!.measureText(s).width; };

/** What a key writes; ▯ marks where to go on typing. */
const KEYS: [string, string][] = [
  ["a/b", "\\frac{▯}{}"], ["√", "\\sqrt{▯}"], ["xⁿ", "^{▯}"], ["xₙ", "_{▯}"], ["∑", "\\sum_{▯}^{} "], ["∫", "\\int_{▯}^{} "], ["lim", "\\lim_{▯ \\to } "], ["( )", "\\left(▯\\right)"],
  ["[ ⋮ ]", "\\begin{pmatrix} ▯ & \\\\ & \\end{pmatrix}"], ["{ ⋮", "\\begin{cases} ▯ \\\\ \\end{cases}"], ["→", "\\to "], ["⇒", "\\Rightarrow "], ["≤", "\\le "], ["≥", "\\ge "], ["≠", "\\neq "], ["·", "\\cdot "], ["∈", "\\in "], ["∞", "\\infty "],
  ["π", "\\pi "], ["θ", "\\theta "], ["λ", "\\lambda "], ["Δ", "\\Delta "], ["∂", "\\partial "], ["vec", "\\vec{▯}"],
];

/** Writes a formula for the board: buttons for those who don't know LaTeX, a line of LaTeX for those who do, and how it will look. */
export default function BoardMath({ text, color, onDone, onClose }: { text: string; color: string; onDone: (src: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [src, setSrc] = useState(text);
  const box = useRef<HTMLTextAreaElement>(null), cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const dpr = devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight, g = c.getContext("2d")!;
    c.width = W * dpr; c.height = H * dpr;
    g.scale(dpr, dpr);
    if (!src.trim()) return;
    const one = mathSize(src, 26, mathMeasure), fs = 26 * Math.min(1, (W - 16) / one.w, (H - 12) / one.h), s = mathSize(src, fs, mathMeasure);
    drawMath(g, src, (W - s.w) / 2, (H - s.h) / 2, fs, color, mathMeasure);
  }, [src, color]);
  const put = (k: string) => {
    const el = box.current!, a = el.selectionStart, b = el.selectionEnd, chosen = src.slice(a, b), out = k.includes("▯") ? k.replace("▯", chosen) : k;
    const at = a + (k.includes("▯") ? k.indexOf("▯") + chosen.length : k.length);
    flushSync(() => setSrc(src.slice(0, a) + out + src.slice(b)));
    el.focus(); el.setSelectionRange(at, at); // at once: the next letter typed must not get lost
  };
  const done = () => { const s = src.trim(); if (s) onDone(s.slice(0, 4000)); else onClose(); };
  return (
    <div role="dialog" aria-label={t("board.math")} data-board-math className="card w-[34rem] max-w-full animate-pop space-y-2 rounded-2xl bg-white p-3 shadow-lg">
      <canvas ref={cv} aria-hidden className="h-24 w-full rounded-xl bg-slate-50" />
      <textarea ref={box} dir="ltr" rows={3} value={src} maxLength={4000} spellCheck={false} aria-label={t("board.mathInput")} placeholder="\frac{a}{b} + \sqrt{x}"
        onChange={(e) => setSrc(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); done(); } }}
        className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-base" />
      <div dir="ltr" className="grid grid-cols-8 gap-1 sm:grid-cols-12">
        {KEYS.map(([l, k]) => <button key={l} type="button" onClick={() => put(k)} className="h-9 rounded-lg bg-slate-100 text-sm text-slate-800 hover:bg-slate-200">{l}</button>)}
      </div>
      <div className="flex justify-end gap-2"><Button variant="subtle" onClick={onClose}>{t("common.cancel")}</Button><Button onClick={done} disabled={!src.trim()}>{t(text ? "common.save" : "board.mathAdd")}</Button></div>
    </div>
  );
}
