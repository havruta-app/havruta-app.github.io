/** The ruler on the screen: dragged with one finger, turned with two, with the wheel or by its end. The pen follows its edges (Stage). */
import { useRef, useState, type PointerEvent as Ptr } from "react";
import { useTranslation } from "react-i18next";
import { snapDeg, type Rule } from "./engine/ruler";
import { Ic } from "./icons";

/** Half the width of the ruler, in pixels. */
export const RULER = 38;
export function Ruler({ at, onClose }: { /** Where it is, in pixels of the stage; the stage reads it when a pen comes down. */ at: { current: Rule }; onClose: () => void }) {
  const { t } = useTranslation(), [r, setR] = useState(at.current), f = useRef(new Map<number, { x: number; y: number }>()), g = useRef<{ r: Rule; x: number; y: number; a: number; turn: boolean } | null>(null), box = useRef<HTMLDivElement>(null);
  const set = (n: Rule) => { at.current = n; setR(n); };
  const grab = (turn: boolean) => { const p = [...f.current.values()], [a, b] = p, m = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a, mid = middle(); g.current = { r: at.current, x: m.x, y: m.y, turn, a: b ? Math.atan2(b.y - a.y, b.x - a.x) : Math.atan2(a.y - mid.y, a.x - mid.x) }; };
  const middle = () => { const b = box.current!.parentElement!.getBoundingClientRect(); return { x: b.left + at.current.x, y: b.top + at.current.y }; };
  const down = (turn: boolean) => (e: Ptr<HTMLElement>) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); if (f.current.size < 2) f.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); grab(turn); };
  const move = (e: Ptr) => {
    if (!f.current.has(e.pointerId) || !g.current) return; f.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [a, b] = [...f.current.values()], q = g.current, stage = box.current!.parentElement!, W = stage.clientWidth, H = stage.clientHeight;
    if (q.turn && !b) { const m = middle(); return set({ ...at.current, deg: snapDeg(q.r.deg + ((Math.atan2(a.y - m.y, a.x - m.x) - q.a) * 180) / Math.PI) }); }
    const m = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a, deg = b ? snapDeg(q.r.deg + ((Math.atan2(b.y - a.y, b.x - a.x) - q.a) * 180) / Math.PI) : q.r.deg;
    set({ ...q.r, deg, x: Math.max(30, Math.min(W - 30, q.r.x + m.x - q.x)), y: Math.max(30, Math.min(H - 30, q.r.y + m.y - q.y)) });
  };
  const up = (e: Ptr) => { f.current.delete(e.pointerId); g.current = null; if (f.current.size) grab(false); };
  const on = { onPointerMove: move, onPointerUp: up, onPointerCancel: up };
  const key = (e: React.KeyboardEvent) => { const d = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0; if (d) { e.preventDefault(); e.stopPropagation(); set({ ...at.current, deg: (((at.current.deg + d * (e.shiftKey ? 15 : 1)) % 180) + 180) % 180 }); } };
  const shown = Math.round(r.deg > 90 ? 180 - r.deg : r.deg);
  return (
    <div ref={box} data-ui className="ps-ruler" data-testid="ps-ruler" data-deg={r.deg} dir="ltr" style={{ transform: `translate(${r.x}px, ${r.y}px) rotate(${r.deg}deg)`, height: RULER * 2, marginTop: -RULER }}
      onWheel={(e) => { e.stopPropagation(); const d = at.current.deg + Math.sign(e.deltaY) * (e.shiftKey ? 5 : 1); set({ ...at.current, deg: ((d % 180) + 180) % 180 }); }}>
      <div className="ps-ruler-grab" onPointerDown={down(false)} {...on} />
      <button type="button" className="ps-ruler-turn" role="slider" aria-label={t("pdfst.rulerAngle")} aria-valuemin={0} aria-valuemax={179} aria-valuenow={Math.round(r.deg)} aria-valuetext={`${shown}°`} onPointerDown={down(true)} {...on} onKeyDown={key} style={{ rotate: `${r.deg > 90 ? 180 : 0}deg` }}>{shown}°</button>
      <button type="button" className="ps-ruler-x" aria-label={t("pdfst.rulerOff")} onClick={onClose}><Ic n="x" /></button>
    </div>
  );
}
