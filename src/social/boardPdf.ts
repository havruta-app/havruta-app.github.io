/** Pages of a PDF as pictures small enough for the shared board. The file itself never leaves this device. */
import { openPdf } from "../study/pdfjs";
import { MAX_IMAGE } from "./canvas";

/** Pages put on the board at once: each is a picture everyone in the room receives. */
export const PDF_PAGES = 12;

/** A picture as a JPEG data URL that fits one board message, as sharp as that allows; null when it can't. */
export function squeeze(src: CanvasImageSource, w: number, h: number, tries: readonly (readonly [number, number])[]): { src: string; w: number; h: number } | null {
  for (const [max, q] of tries) {
    const s = Math.min(1, max / Math.max(w, h)), cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(w * s)); cv.height = Math.max(1, Math.round(h * s));
    const ctx = cv.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, cv.width, cv.height);
    const out = cv.toDataURL("image/jpeg", q);
    if (out.length <= MAX_IMAGE) return { src: out, w: cv.width, h: cv.height };
  }
  return null;
}

export async function pdfLength(bytes: Uint8Array): Promise<number> {
  const task = await openPdf(bytes.slice());
  try { return (await task.promise).numPages; } finally { void task.destroy(); }
}
/** Hands over pages `from`..`to` one at a time. */
export async function pdfPictures(bytes: Uint8Array, from: number, to: number, each: (p: { src: string; w: number; h: number }) => void) {
  const task = await openPdf(bytes.slice());
  try {
    const doc = await task.promise;
    for (let n = Math.max(1, from); n <= Math.min(doc.numPages, to, from + PDF_PAGES - 1); n++) {
      const page = await doc.getPage(n), one = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 1800 / Math.max(one.width, one.height) });
      const cv = document.createElement("canvas");
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      await page.render({ canvas: cv, viewport: vp }).promise;
      const img = squeeze(cv, cv.width, cv.height, [[1800, 0.72], [1600, 0.65], [1400, 0.6], [1200, 0.55], [1000, 0.5], [800, 0.45]]);
      page.cleanup(); cv.width = 0;
      if (img) each(img);
    }
  } finally { void task.destroy(); }
}
