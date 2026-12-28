/** Marks on a canvas: the screen, the small page pictures and what goes into the PDF as a picture. */
import { isRtl } from "../../staff/annotate";
import { inkPaint, type Paint, type Seg } from "./ink";
import { getMath, mathFor } from "./mathCanvas";
import { lum, type BoxObj, type Obj, type Pic, type Sticky, type TextBox } from "./model";
import { shapePaint } from "./shapes";

export const pathOf = (d: Seg[]) => d.map((s) => s.join(" ")).join("");
/** The same mark as it is drawn on dark paper: dark ink turns light, the marker glows instead of darkening. Nothing is changed in the file. */
export function onDark<T extends Obj>(o: T): T {
  if (o.k === "img" || o.k === "note" || (o.k === "shape" && o.white) || (o.k === "ink" && o.pen === "white") || (o.k === "text" && o.bg)) return o;
  let n = shaded.get(o); if (!n) { const c = light(o.c); n = { ...o, c, ...(o.k === "ink" ? { dark: true } : o.k === "shape" && o.fill ? { fill: light(o.fill) } : {}) } as Obj; shaded.set(o, n); } return n as T;
}
const shaded = new WeakMap<Obj, Obj>();
export const light = (c: string) => { const l = lum(c); if (l > 0.5) return c; const k = l < 0.12 ? 0.92 : 0.45; return "#" + [1, 3, 5].map((i) => { const v = parseInt(c.slice(i, i + 2), 16); return Math.round(v + (255 - v) * k).toString(16).padStart(2, "0"); }).join(""); };
/** Drawn paths are kept with their mark: a page of handwriting is drawn again on every zoom. */
const ready = new WeakMap<Obj, { p: Path2D; paint: Paint }[]>();
export const paintOf = (o: Obj): Paint[] => (o.k === "ink" ? inkPaint(o) : o.k === "shape" ? shapePaint(o) : []);
export const isButt = (p: Paint) => p.butt || (!!p.dash && p.dash[0] > 0.1);
export function drawPaint(cx: CanvasRenderingContext2D, p: Path2D, paint: Paint) {
  cx.save();
  cx.globalAlpha *= paint.alpha ?? 1;
  if (paint.multiply) cx.globalCompositeOperation = "multiply";
  if (paint.fill) { cx.fillStyle = paint.fill; cx.fill(p); }
  if (paint.stroke) { cx.strokeStyle = paint.stroke; cx.lineWidth = paint.lw ?? 1; cx.lineCap = isButt(paint) ? "butt" : "round"; cx.lineJoin = "round"; cx.setLineDash(paint.dash ?? []); cx.stroke(p); }
  cx.restore();
}

export const FONT = 'Plex, "Rubik Variable", Rubik, Arial, sans-serif';
export const fontOf = (o: Pick<TextBox, "bold" | "italic" | "fs">) => `${o.italic ? "italic " : ""}${o.bold ? 600 : 400} ${o.fs}px ${FONT}`;
export const PAD = 0.35, LINE = 1.35;
/** Lines of a text box: its own line breaks, and new ones where a line is wider than the box. Words longer than a line are cut. */
export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  return text.replace(/\r/g, "").split("\n").flatMap((l) => {
    const out: string[] = []; let cur = "";
    for (const w of l.split(/(?<=\s)/)) {
      if (cur && measure((cur + w).trimEnd()) > width) { out.push(cur.trimEnd()); cur = ""; }
      cur += w;
      while (cur.length > 1 && measure(cur.trimEnd()) > width) { let n = cur.length - 1; while (n > 1 && measure(cur.slice(0, n)) > width) n--; out.push(cur.slice(0, n)); cur = cur.slice(n); }
    }
    return [...out, cur.trimEnd()];
  });
}
let ruler: CanvasRenderingContext2D | null | undefined;
const measurer = (font: string) => {
  if (ruler === undefined) ruler = typeof document === "undefined" ? null : document.createElement("canvas").getContext?.("2d") ?? null;
  const size = Number(/([\d.]+)px/.exec(font)?.[1] ?? 14);
  return (s: string) => { if (!ruler) return s.length * size * 0.52; ruler.font = font; return ruler.measureText(s).width; };
};
export const linesOf = (o: TextBox) => wrap(o.text, o.w - 2 * PAD * o.fs, measurer(fontOf(o)));
/** How tall a text box must be for its text. */
export const heightOf = (o: TextBox) => Math.round((linesOf(o).length * LINE + 2 * PAD) * o.fs * 100) / 100;
/** The narrowest box that keeps the text's own lines, up to `max`. */
export const widthOf = (o: TextBox, max: number) => { const m = measurer(fontOf(o)); return Math.min(max, Math.max(o.fs * 3, Math.max(...o.text.split("\n").map(m)) + 2 * PAD * o.fs + 2)); };

function drawText(cx: CanvasRenderingContext2D, o: TextBox) {
  if (o.bg) { cx.fillStyle = o.bg; cx.fillRect(0, 0, o.w, o.h); }
  if (o.border) { cx.strokeStyle = o.c; cx.lineWidth = Math.max(0.6, o.fs * 0.07); cx.strokeRect(0, 0, o.w, o.h); }
  cx.fillStyle = o.c; cx.font = fontOf(o); cx.textBaseline = "alphabetic";
  const pad = PAD * o.fs, whole = isRtl(o.text);
  // The browser itself orders Hebrew, English and numbers in a line; each paragraph starts from its own side.
  linesOf(o).forEach((l, i) => {
    const rtl = /\p{L}/u.test(l) ? isRtl(l) : whole;
    cx.direction = rtl ? "rtl" : "ltr"; cx.textAlign = rtl ? "right" : "left";
    cx.fillText(l, rtl ? o.w - pad : pad, pad + (i * LINE + 1.02) * o.fs);
  });
}
export const PIN = 18;
/** Closed: a pin. Open: a small card with the words. The box is always the card's; the pin sits at its top. */
function drawNote(cx: CanvasRenderingContext2D, o: Sticky) {
  cx.beginPath();
  if (!o.open) cx.roundRect(0, 0, PIN, PIN, 5); else cx.roundRect(0, 0, o.w, o.h, 6);
  cx.save(); cx.shadowColor = "rgba(15,23,42,.25)"; cx.shadowBlur = 6; cx.shadowOffsetY = 1; cx.fillStyle = o.c; cx.fill(); cx.restore();
  cx.strokeStyle = "rgba(15,23,42,.22)"; cx.lineWidth = 0.7; cx.stroke();
  if (!o.open) { cx.strokeStyle = "#334155"; cx.lineWidth = 1.2; cx.lineCap = "round"; cx.beginPath(); for (const [y, x] of [[6, 13], [9, 13], [12, 10]]) { cx.moveTo(5, y); cx.lineTo(x, y); } cx.stroke(); return; }
  drawText(cx, noteText(o));
}
const noteText = (o: Sticky): TextBox => ({ id: o.id, k: "text", x: 0, y: 0, w: o.w, h: o.h, rot: 0, text: o.text, fs: 11, c: "#1e293b" });
export const noteHeight = (o: Sticky) => Math.max(40, heightOf(noteText(o)) + 6);
/** The box that is really on the page now. */
export const seen = (o: BoxObj): BoxObj => (o.k === "note" && !o.open ? { ...o, w: PIN, h: PIN } : o);

export type Pics = (id: string) => CanvasImageSource & { width: number; height: number } | undefined;
function drawPic(cx: CanvasRenderingContext2D, o: Pic, pics: Pics) {
  const im = pics(o.a);
  if (!im) { cx.fillStyle = "#e2e8f0"; cx.fillRect(0, 0, o.w, o.h); return; }
  const [x, y, w, h] = o.crop ?? [0, 0, 1, 1];
  cx.imageSmoothingQuality = "high";
  cx.drawImage(im, x * im.width, y * im.height, w * im.width, h * im.height, 0, 0, o.w, o.h);
}
/** A mark that is not made of lines, in its own box from (0, 0). */
export function drawBox(cx: CanvasRenderingContext2D, o: BoxObj, pics: Pics) {
  if (o.k === "text") drawText(cx, o);
  else if (o.k === "note") drawNote(cx, o);
  else if (o.k === "img") drawPic(cx, o, pics);
  else if (o.k === "math") { const m = getMath(o.tex, o.c); if (m) { const t = cx.getTransform(); cx.imageSmoothingQuality = "high"; cx.drawImage(mathFor(m, o.w * Math.hypot(t.a, t.b)), 0, 0, o.w, o.h); } }
}
/** One mark. The canvas is already scaled, so one unit is one point. */
export function drawObj(cx: CanvasRenderingContext2D, o: Obj, pics: Pics) {
  if (o.k === "ink" || o.k === "shape") {
    let l = ready.get(o);
    if (!l) ready.set(o, (l = paintOf(o).map((paint) => ({ p: new Path2D(pathOf(paint.d)), paint }))));
    for (const x of l) drawPaint(cx, x.p, x.paint);
    return;
  }
  cx.save();
  cx.translate(o.x + o.w / 2, o.y + o.h / 2); cx.rotate((o.rot * Math.PI) / 180); cx.translate(-o.w / 2, -o.h / 2);
  drawBox(cx, o, pics);
  cx.restore();
}
