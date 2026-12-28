/** What was chosen: a frame to move, resize and turn it by, and the few things that can be done with it. */
import { useRef, useState, type PointerEvent as Ptr } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "../components/fx";
import { heightOf, seen } from "./engine/draw";
import { isLine, restyle, round, transform, turn, unionBox, type BoxObj, type Move, type Obj, type Page, type Shape, type TextBox } from "./engine/model";
import { level, slant } from "./engine/ruler";
import { Ic } from "./icons";
import { INK, PEN_SIZES } from "./prefs";
import type { StageApi } from "./Stage";

type Frame = { x: number; y: number; w: number; h: number; rot: number };
type Grab = "move" | "turn" | "side" | 0 | 1 | 2 | 3 | "a" | "b";
const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
const TURNED = ["nwse-resize", "nesw-resize"];

export function SelectionBox({ page, ids, px, stage, onChange, onDuplicate, onCopy, onDelete, onOrder, onEdit, onCrop, onCut, onCard }: {
  page: Page; ids: string[]; px: number; stage: () => StageApi | null; onChange: (next: Obj[]) => void;
  onDuplicate: () => void; onCopy: () => void; onDelete: () => void; onOrder: (front: boolean) => void; onEdit: (o: Obj) => void; onCrop: (o: Obj) => void; onCut: () => void; /** A flashcard from what is inside the frame. */ onCard: (r: [number, number, number, number]) => void;
}) {
  const { t } = useTranslation(), set = new Set(ids), objs = page.objs.filter((o) => set.has(o.id)), one = objs.length === 1 ? objs[0] : null;
  const [now, setNow] = useState<Obj[] | null>(null), [pal, setPal] = useState(false), [more, setMore] = useState(false), [free1, setFree1] = useState(false), g = useRef<{ how: Grab; x: number; y: number; f: Frame; box: DOMRect; m: Move | null; next: Obj[]; moved: boolean } | null>(null);
  if (!objs.length) return null;
  const list = now ?? objs, first = list.length === 1 ? list[0] : null, line = first && isLine(first) ? first : null;
  const frame = (l: Obj[]): Frame => { const o = l.length === 1 ? l[0] : null; if (o && o.k !== "ink" && !isLine(o)) { const b = seen(o as BoxObj); return { x: b.x, y: b.y, w: b.w, h: b.h, rot: b.rot }; } const u = unionBox(l)!; return { x: u[0], y: u[1], w: u[2] - u[0], h: u[3] - u[1], rot: 0 }; };
  const f = frame(list), pinned = one?.k === "note" && !one.open;

  const at = (e: Ptr, b: DOMRect): [number, number] => { const k = b.width / page.w; return [(e.clientX - b.left) / k, (e.clientY - b.top) / k]; };
  const down = (how: Grab) => (e: Ptr<HTMLElement>) => {
    if (e.button > 0) return; e.stopPropagation(); e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    const box = e.currentTarget.closest("[data-page]")!.getBoundingClientRect(), [x, y] = at(e, box);
    g.current = { how, x, y, f: frame(objs), box, m: null, next: objs, moved: false }; setPal(false);
  };
  const move = (e: Ptr) => {
    const q = g.current; if (!q) return; const [x, y] = at(e, q.box), { f: b } = q;
    if (!q.moved) { if (Math.hypot(x - q.x, y - q.y) * px < 3) return; q.moved = true; stage()?.lift(page.id, page.objs.filter((o) => !set.has(o.id))); }
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2; let m: Move | null = null, next = objs;
    if (q.how === "move") { let dx = x - q.x, dy = y - q.y; if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } m = { dx, dy }; }
    else if (q.how === "turn") {
      let deg = ((Math.atan2(y - cy, x - cx) - Math.atan2(q.y - cy, q.x - cx)) * 180) / Math.PI; const all = b.rot + deg;
      if (e.shiftKey) deg = Math.round(all / 15) * 15 - b.rot; else if (Math.abs(all - Math.round(all / 45) * 45) < 4) deg = Math.round(all / 45) * 45 - b.rot;
      m = { deg, cx, cy };
    } else if (q.how === "a" || q.how === "b") { const o = objs[0] as Shape; next = [q.how === "a" ? { ...o, x: round(x), y: round(y), w: round(o.x + o.w - x), h: round(o.y + o.h - y) } : { ...o, w: round(x - o.x), h: round(y - o.y) }]; }
    else if (q.how === "side") {
      const o = objs[0] as TextBox, [lx] = turn(x, y, cx, cy, -o.rot), w = round(Math.max(o.fs * 2.5, lx - o.x)), [mx, my] = turn(o.x + w / 2, cy, cx, cy, o.rot), t2 = { ...o, w }, h = heightOf(t2);
      next = [{ ...t2, h, x: round(mx - w / 2), y: round(my - cy + o.y) }];
    } else {
      const [ox, oy] = CORNERS[(q.how + 2) % 4], [fx, fy] = turn(b.x + ox * b.w, b.y + oy * b.h, cx, cy, b.rot), free = one && (one.k === "shape" || (one.k === "note" && one.open) || (one.k === "img" && free1));
      if (free && !e.shiftKey) {
        const [vx, vy] = turn(x - fx, y - fy, 0, 0, -b.rot), sx = ox ? -1 : 1, sy = oy ? -1 : 1, w = Math.max(6, vx * sx), h = Math.max(6, vy * sy), [mx, my] = turn((w * sx) / 2, (h * sy) / 2, 0, 0, b.rot);
        next = [{ ...(one as Shape), x: round(fx + mx - w / 2), y: round(fy + my - h / 2), w: round(w), h: round(h) }];
      } else m = { s: Math.max(0.08, Math.hypot(x - fx, y - fy) / Math.max(1, Math.hypot(b.w, b.h))), cx: fx, cy: fy };
    }
    if (m) next = objs.map((o) => transform(o, m)); q.m = m; q.next = next;
    setNow(next); if (m && one?.k !== "note") stage()?.live(page.id, objs, m); else stage()?.live(page.id, next);
  };
  const up = () => { const q = g.current; g.current = null; if (!q) return; if (q.moved) { onChange(q.next); stage()?.drop(page.id); setNow(null); } else if (pinned || (one?.k === "note" && q.how === "move")) onEdit(one); };
  const cancel = () => { const q = g.current; g.current = null; setNow(null); if (q?.moved) stage()?.drop(page.id); };
  const style = (st: { c?: string; w?: number }) => onChange(restyle(objs, st)), written = objs.some((o) => o.k === "ink" && o.pen !== "hl" && o.pen !== "white"), thick = objs.some((o) => o.k === "ink" || (o.k === "shape" && !o.white));
  const straighten = () => { const n = level(objs); if (n === objs) toast(t("pdfst.isLevel")); else { onChange(n); toast(t("pdfst.levelled", { n: Math.abs(Math.round(slant(objs))) })); } };
  const act = (icon: string, label: string, run: () => void, more2: { text?: boolean; red?: boolean; on?: boolean } = {}) => <button key={label} type="button" className={`${btn}${more2.text ? " ps-word" : ""}${more2.red ? " text-red-600" : ""}`} title={label} aria-label={label} aria-pressed={more2.on} onClick={run}><Ic n={icon} />{more2.text && <span>{label}</span>}</button>;
  const h = { onPointerMove: move, onPointerUp: up, onPointerCancel: cancel }, knob = "ps-knob";
  const above = f.y * px > 110, btn = "ps-mini", wide = pal ? 380 : 350;
  return (
    <div data-ui data-testid="ps-selection">
      <div className="ps-frame" data-line={line ? 1 : undefined} style={{ left: f.x * px - 4, top: f.y * px - 4, width: f.w * px + 8, height: f.h * px + 8, transform: f.rot ? `rotate(${f.rot}deg)` : undefined }} onPointerDown={down("move")} {...h} onDoubleClick={() => one && (one.k === "text" || one.k === "math") && onEdit(one)}>
        {!line && !pinned && CORNERS.map(([x, y], i) => <span key={i} className={knob} style={{ left: `${x * 100}%`, top: `${y * 100}%`, cursor: TURNED[(i + (Math.round(f.rot / 90) % 2)) % 2] }} onPointerDown={down(i as 0)} {...h} />)}
        {!line && one?.k !== "note" && <span className={`${knob} ps-turn`} style={{ left: "50%", top: -26 }} onPointerDown={down("turn")} {...h}><Ic n="rotate" /></span>}
        {one?.k === "text" && <span className={`${knob} ps-side`} style={{ left: "100%", top: "50%" }} onPointerDown={down("side")} {...h} />}
      </div>
      {line && (["a", "b"] as const).map((k) => <span key={k} className={knob} style={{ left: (k === "a" ? line.x : line.x + line.w) * px, top: (k === "a" ? line.y : line.y + line.h) * px }} onPointerDown={down(k)} {...h} />)}
      {!now && (
        <div role="toolbar" aria-label={t("pdfst.selection")} dir={document.documentElement.dir} className="ps-bubble" style={{ ...(above ? { bottom: (page.h - f.y) * px + 40 } : { top: (f.y + f.h) * px + 16 }), left: Math.max(-8, Math.min(page.w * px - wide, (f.x + f.w / 2) * px - wide / 2)) }}>
          {pal ? <div className="ps-restyle"><span role="group" aria-label={t("pdfst.colorLabel")}>{INK.map((c, i) => <button key={c} type="button" className="ps-dot" style={{ background: c }} aria-label={t(`pdfst.color.${i}`)} onClick={() => style({ c })} />)}</span>
            <span role="group" aria-label={t("pdfst.size")}>{thick && PEN_SIZES.map((n, i) => <button key={n} type="button" className="ps-size" aria-label={t("pdfst.sizeN", { n })} onClick={() => style({ w: n })}><i style={{ width: 4 + i * 4, height: 4 + i * 4 }} /></button>)}<button type="button" className={btn} aria-label={t("common.close")} onClick={() => setPal(false)}><Ic n="check" /></button></span></div> : <>
            <div className="ps-bubble-row">
              {one && (one.k === "text" || one.k === "math" || one.k === "note") && act("pencil", t("pdfst.edit"), () => onEdit(one))}
              {one?.k === "img" && <>{act("crop", t("pdfst.crop"), () => onCrop(one))}{act(free1 ? "unlock" : "lock", t("pdfst.ratio"), () => setFree1(!free1), { on: !free1 })}</>}
              {objs.some((o) => o.k !== "img") && act("palette", t("pdfst.recolor"), () => setPal(true))}
              {written && act("level", t("pdfst.straighten"), straighten)}
              {act("cut", t("pdfst.cut"), onCut)}{act("copy", t("pdfst.copy"), onCopy)}{act("layers", t("pdfst.duplicate"), onDuplicate)}
              {act("trash", t("pdfst.delete"), onDelete, { red: true })}{act("dots", t("pdfst.moreActs"), () => setMore(!more), { on: more })}
            </div>
            {more && <div className="ps-bubble-row ps-bubble-more">{act("front", t("pdfst.front"), () => onOrder(true), { text: true })}{act("back", t("pdfst.back"), () => onOrder(false), { text: true })}{act("snip", t("pdfst.toCard"), () => onCard([Math.max(0, f.x - 4), Math.max(0, f.y - 4), f.w + 8, f.h + 8]), { text: true })}</div>}
          </>}
        </div>)}
    </div>
  );
}
