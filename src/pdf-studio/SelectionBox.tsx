/** What was chosen: a frame to move, resize and turn it by, and the few things that can be done with it. */
import { useRef, useState, type PointerEvent as Ptr } from "react";
import { useTranslation } from "react-i18next";
import { heightOf, seen } from "./engine/draw";
import { isLine, round, transform, turn, unionBox, type BoxObj, type Move, type Obj, type Page, type Shape, type TextBox } from "./engine/model";
import { Ic } from "./icons";
import { INK } from "./prefs";
import type { StageApi } from "./Stage";

type Frame = { x: number; y: number; w: number; h: number; rot: number };
type Grab = "move" | "turn" | "side" | 0 | 1 | 2 | 3 | "a" | "b";
const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
const TURNED = ["nwse-resize", "nesw-resize"];

export function SelectionBox({ page, ids, px, stage, onChange, onDuplicate, onCopy, onDelete, onOrder, onEdit, onCrop }: {
  page: Page; ids: string[]; px: number; stage: () => StageApi | null; onChange: (next: Obj[]) => void;
  onDuplicate: () => void; onCopy: () => void; onDelete: () => void; onOrder: (front: boolean) => void; onEdit: (o: Obj) => void; onCrop: (o: Obj) => void;
}) {
  const { t } = useTranslation(), set = new Set(ids), objs = page.objs.filter((o) => set.has(o.id)), one = objs.length === 1 ? objs[0] : null;
  const [now, setNow] = useState<Obj[] | null>(null), [pal, setPal] = useState(false), g = useRef<{ how: Grab; x: number; y: number; f: Frame; box: DOMRect; m: Move | null; next: Obj[]; moved: boolean } | null>(null);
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
      if (e.shiftKey) deg = Math.round(all / 15) * 15 - b.rot; else if (Math.abs(all - Math.round(all / 90) * 90) < 4) deg = Math.round(all / 90) * 90 - b.rot;
      m = { deg, cx, cy };
    } else if (q.how === "a" || q.how === "b") { const o = objs[0] as Shape; next = [q.how === "a" ? { ...o, x: round(x), y: round(y), w: round(o.x + o.w - x), h: round(o.y + o.h - y) } : { ...o, w: round(x - o.x), h: round(y - o.y) }]; }
    else if (q.how === "side") {
      const o = objs[0] as TextBox, [lx] = turn(x, y, cx, cy, -o.rot), w = round(Math.max(o.fs * 2.5, lx - o.x)), [mx, my] = turn(o.x + w / 2, cy, cx, cy, o.rot), t2 = { ...o, w }, h = heightOf(t2);
      next = [{ ...t2, h, x: round(mx - w / 2), y: round(my - cy + o.y) }];
    } else {
      const [ox, oy] = CORNERS[(q.how + 2) % 4], [fx, fy] = turn(b.x + ox * b.w, b.y + oy * b.h, cx, cy, b.rot), free = one && (one.k === "shape" || (one.k === "note" && one.open));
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
  const paint = (c: string) => { setPal(false); onChange(objs.map((o) => (o.k === "img" ? o : { ...o, c, ...(o.k === "shape" && o.fill ? { fill: c } : {}) }))); };
  const h = { onPointerMove: move, onPointerUp: up, onPointerCancel: cancel }, knob = "ps-knob";
  const above = f.y * px > 96, btn = "ps-mini";
  return (
    <div data-ui data-testid="ps-selection">
      <div className="ps-frame" data-line={line ? 1 : undefined} style={{ left: f.x * px - 4, top: f.y * px - 4, width: f.w * px + 8, height: f.h * px + 8, transform: f.rot ? `rotate(${f.rot}deg)` : undefined }} onPointerDown={down("move")} {...h} onDoubleClick={() => one && (one.k === "text" || one.k === "math") && onEdit(one)}>
        {!line && !pinned && CORNERS.map(([x, y], i) => <span key={i} className={knob} style={{ left: `${x * 100}%`, top: `${y * 100}%`, cursor: TURNED[(i + (Math.round(f.rot / 90) % 2)) % 2] }} onPointerDown={down(i as 0)} {...h} />)}
        {!line && one?.k !== "note" && <span className={`${knob} ps-turn`} style={{ left: "50%", top: -26 }} onPointerDown={down("turn")} {...h}><Ic n="rotate" /></span>}
        {one?.k === "text" && <span className={`${knob} ps-side`} style={{ left: "100%", top: "50%" }} onPointerDown={down("side")} {...h} />}
      </div>
      {line && (["a", "b"] as const).map((k) => <span key={k} className={knob} style={{ left: (k === "a" ? line.x : line.x + line.w) * px, top: (k === "a" ? line.y : line.y + line.h) * px }} onPointerDown={down(k)} {...h} />)}
      {!now && (
        <div role="toolbar" aria-label={t("pdfst.selection")} dir={document.documentElement.dir} className="ps-bubble" style={{ top: above ? f.y * px - 84 : (f.y + f.h) * px + 16, left: Math.max(0, Math.min(page.w * px - 300, (f.x + f.w / 2) * px - 150)) }}>
          {pal ? <>{INK.map((c) => <button key={c} type="button" className="ps-dot" style={{ background: c }} aria-label={t(`pdfst.color.${INK.indexOf(c)}`)} onClick={() => paint(c)} />)}<button type="button" className={btn} aria-label={t("common.close")} onClick={() => setPal(false)}><Ic n="x" /></button></> : <>
            {one && (one.k === "text" || one.k === "math" || one.k === "note") && <button type="button" className={btn} title={t("pdfst.edit")} aria-label={t("pdfst.edit")} onClick={() => onEdit(one)}><Ic n="pencil" /></button>}
            {one?.k === "img" && <button type="button" className={btn} title={t("pdfst.crop")} aria-label={t("pdfst.crop")} onClick={() => onCrop(one)}><Ic n="crop" /></button>}
            {objs.some((o) => o.k !== "img") && <button type="button" className={btn} title={t("pdfst.recolor")} aria-label={t("pdfst.recolor")} onClick={() => setPal(true)}><Ic n="palette" /></button>}
            <button type="button" className={btn} title={t("pdfst.duplicate")} aria-label={t("pdfst.duplicate")} onClick={onDuplicate}><Ic n="layers" /></button>
            <button type="button" className={btn} title={t("pdfst.copy")} aria-label={t("pdfst.copy")} onClick={onCopy}><Ic n="copy" /></button>
            <button type="button" className={btn} title={t("pdfst.front")} aria-label={t("pdfst.front")} onClick={() => onOrder(true)}><Ic n="front" /></button>
            <button type="button" className={btn} title={t("pdfst.back")} aria-label={t("pdfst.back")} onClick={() => onOrder(false)}><Ic n="back" /></button>
            <button type="button" className={`${btn} text-red-600`} title={t("pdfst.delete")} aria-label={t("pdfst.delete")} onClick={onDelete}><Ic n="trash" /></button>
          </>}
        </div>)}
    </div>
  );
}
