/** A page on a canvas: what the file shows, with the marks over it. For the screen, the small pictures and cut-outs. */
import { drawObj, onDark, drawPaint, pathOf } from "./engine/draw";
import { isDark, lookOfPage, type Obj, type Page } from "./engine/model";
import { paper } from "./engine/shapes";
import type { Session } from "./session";

const coarse = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
/** Canvas pixels for one point, within what phones and tablets allow a canvas to be. */
export function sharp(p: Page, px: number): number {
  const k = px * Math.min(window.devicePixelRatio || 1, 3), area = coarse() ? 9e6 : 16e6;
  return Math.min(k, 4096 / Math.max(p.w, p.h), Math.sqrt(area / (p.w * p.h)));
}
/** A part of a page, in points: what is on the screen when the page is too large to be drawn sharp as a whole. */
export interface Win { x: number; y: number; w: number; h: number }
/** Canvas pixels for one point when only this part is drawn. */
export const sharpPart = (v: Win, px: number) => Math.min(px * Math.min(window.devicePixelRatio || 1, 3), Math.sqrt((coarse() ? 9e6 : 16e6) / (v.w * v.h)));
/** Is the whole page, as it can be drawn, too coarse for this zoom? */
export const needsPart = (p: Page, px: number) => px * Math.min(window.devicePixelRatio || 1, 3) > sharp(p, px) * 1.1;
export const nightPage = (p: Page) => p.src === null && isDark(p.tint);
/** The page without marks, or only a part of it. `stop` ends it early. */
export function pageBase(s: Session, p: Page, k: number, v?: Win): { done: Promise<HTMLCanvasElement | null>; stop: () => void } {
  const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round((v?.w ?? p.w) * k)); cv.height = Math.max(1, Math.round((v?.h ?? p.h) * k));
  const cx = cv.getContext("2d", { alpha: false })!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
  if (p.src !== null && !s.pdf) return { done: Promise.resolve(null), stop: () => {} }; // the file isn't open yet: drawn when it is, and not as an empty page
  if (p.src === null) {
    cx.save(); if (v) cx.translate(-v.x * k, -v.y * k); cx.scale(k, k); cx.beginPath();
    for (const x of paper(lookOfPage(p), p.w, p.h)) drawPaint(cx, new Path2D(pathOf(x.d)), x);
    cx.restore(); return { done: Promise.resolve(cv), stop: () => {} };
  }
  let dead = false, cancel = () => {};
  const src = p.src;
  const draw = async () => {
    const pg = await s.pdf!.getPage(src + 1); if (dead) return null;
    const rotation = (pg.rotate + p.rot) % 360, one = pg.getViewport({ scale: 1, rotation }), t = pg.render({ canvas: cv, viewport: pg.getViewport({ scale: (v ? p.w * k : cv.width) / one.width, rotation }), ...(v ? { transform: [1, 0, 0, 1, -v.x * k, -v.y * k] } : {}) });
    cancel = () => t.cancel();
    await t.promise; return dead ? null : cv;
  };
  // A page that failed is tried again, not left empty: the file may have been opened anew in between.
  return { stop: () => { dead = true; cancel(); }, done: (async () => {
    for (let i = 0; ; i++) try { return await draw(); } catch (e) {
      const name = (e as Error).name; if (dead || name === "RenderingCancelledException") return null;
      if (i >= 2) { console.warn("pdf page", name); return cv; }
      await new Promise((f) => setTimeout(f, 250 * 4 ** i)); if (dead) return null; cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
    }
  })() };
}
export function paintMarks(cx: CanvasRenderingContext2D, objs: Obj[], k: number, s: Session, night = false, dx = 0, dy = 0) {
  cx.save(); cx.setTransform(k, 0, 0, k, dx, dy); for (const o of objs) drawObj(cx, night ? onDark(o) : o, (a) => s.pics.get(a)); cx.restore();
}
/** The whole page with its marks, `k` pixels for a point. */
export async function pagePicture(s: Session, p: Page, k: number): Promise<HTMLCanvasElement | null> {
  const cv = await pageBase(s, p, k).done; if (cv) paintMarks(cv.getContext("2d")!, p.objs, cv.width / p.w, s, nightPage(p)); return cv;
}
export const jpegOf = async (cv: HTMLCanvasElement, q = 0.88) => { const b = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/jpeg", q)); if (!b) throw new Error("CANVAS"); return b; };
/** A picture from the device, turned to JPEG and not larger than a page needs. */
export async function toJpeg(file: Blob, max = 2000): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
    const cx = cv.getContext("2d")!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.imageSmoothingQuality = "high"; cx.drawImage(im, 0, 0, cv.width, cv.height);
    return { bytes: new Uint8Array(await (await jpegOf(cv, 0.9)).arrayBuffer()), w: cv.width, h: cv.height };
  } finally { URL.revokeObjectURL(url); }
}
