/**
 * The student's file with the marks on it, as a new PDF. Loaded only when someone exports.
 * Marked pages get a see-through picture on top; the rest of the file stays exactly as it was.
 * A file that can't be edited (locked against changes, damaged) is drawn page by page into a new PDF instead.
 */
import { PDFDocument, degrees, type PDFPage } from "pdf-lib";
import { drawMarks, type Mark, type Pages } from "./annotate";

export type Overlay = (list: Mark[], w: number, h: number) => Promise<Uint8Array>;
/** Draws the file's own page n (1-based) as a JPEG: used when the file can't be edited. */
export type PageShots = { count: number; size: (n: number) => Promise<[number, number]>; jpeg: (n: number, scale: number) => Promise<Uint8Array>; close?: () => void };

const SCALE = 2.5;
const blobBytes = async (cv: HTMLCanvasElement, type: string, q?: number) => {
  const b = await new Promise<Blob | null>((r) => cv.toBlob(r, type, q));
  if (!b) throw new Error("CANVAS");
  return new Uint8Array(await b.arrayBuffer());
};
/** A page's marks on a transparent canvas, sharp enough for print. */
export const overlayPng: Overlay = async (list, w, h) => {
  await document.fonts?.ready;
  const cv = document.createElement("canvas"), k = Math.min(SCALE, 4096 / Math.max(w, h));
  cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  drawMarks(cv.getContext("2d")!, list, cv.width, cv.height);
  return blobBytes(cv, "image/png");
};

/** Where an upright picture goes on a page that carries its own rotation. */
export function placeOn(box: { x: number; y: number; width: number; height: number }, rotation: number): { x: number; y: number; width: number; height: number; angle: number } {
  const { x, y, width: w, height: h } = box, r = ((rotation % 360) + 360) % 360;
  if (r === 90) return { x: x + w, y, width: h, height: w, angle: 90 };
  if (r === 180) return { x: x + w, y: y + h, width: w, height: h, angle: 180 };
  if (r === 270) return { x, y: y + h, width: h, height: w, angle: 270 };
  return { x, y, width: w, height: h, angle: 0 };
}

async function onOriginal(bytes: Uint8Array, pages: Pages, overlay: Overlay): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes); // throws for an encrypted file
  const all: PDFPage[] = pdf.getPages();
  for (const [n, list] of Object.entries(pages)) {
    const page = all[+n - 1];
    if (!page || !list.length) continue;
    const at = placeOn(page.getCropBox(), page.getRotation().angle);
    const img = await pdf.embedPng(await overlay(list, at.width, at.height));
    page.drawImage(img, { x: at.x, y: at.y, width: at.width, height: at.height, rotate: degrees(at.angle) });
  }
  return pdf.save();
}

async function redrawn(shots: PageShots, pages: Pages, overlay: Overlay): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (let n = 1; n <= shots.count; n++) {
    const [w, h] = await shots.size(n);
    const page = pdf.addPage([w, h]);
    page.drawImage(await pdf.embedJpg(await shots.jpeg(n, 2)), { x: 0, y: 0, width: w, height: h });
    if (pages[n]?.length) page.drawImage(await pdf.embedPng(await overlay(pages[n], w, h)), { x: 0, y: 0, width: w, height: h });
  }
  return pdf.save();
}

/** Always gives a PDF: on the original when it allows it, else on freshly drawn pages. */
export async function annotatedPdf(bytes: Uint8Array | null, pages: Pages, shots: () => Promise<PageShots>, overlay: Overlay = overlayPng): Promise<{ bytes: Uint8Array; redrawn: boolean }> {
  if (bytes) { try { return { bytes: await onOriginal(bytes, pages, overlay), redrawn: false }; } catch { /* locked or damaged: draw it */ } }
  const s = await shots();
  try { return { bytes: await redrawn(s, pages, overlay), redrawn: true }; } finally { s.close?.(); }
}

/** Pages of a PDF, drawn by pdf.js. */
export async function pdfShots(bytes: Uint8Array): Promise<PageShots> {
  const { openPdf } = await import("../study/pdfjs");
  const task = await openPdf(bytes.slice()), doc = await task.promise;
  return {
    count: doc.numPages, close: () => void task.destroy(),
    size: async (n) => { const v = (await doc.getPage(n)).getViewport({ scale: 1 }); return [v.width, v.height]; },
    jpeg: async (n, scale) => {
      const p = await doc.getPage(n), one = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(scale, 4096 / Math.max(one.width, one.height)) }), cv = document.createElement("canvas");
      cv.width = Math.floor(v.width); cv.height = Math.floor(v.height);
      await p.render({ canvas: cv, viewport: v }).promise;
      return blobBytes(cv, "image/jpeg", 0.85);
    },
  };
}
/** A picture as a one-page "PDF", in points that fit A4's width. */
export async function imageShots(blob: Blob): Promise<PageShots> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const iw = img.naturalWidth || 800, ih = img.naturalHeight || 600, w = 595, h = (595 * ih) / iw;
    const cv = document.createElement("canvas"), k = Math.min(1, 3000 / Math.max(iw, ih));
    cv.width = Math.max(1, Math.round(iw * k)); cv.height = Math.max(1, Math.round(ih * k));
    const cx = cv.getContext("2d")!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
    const jpg = await blobBytes(cv, "image/jpeg", 0.9);
    return { count: 1, size: async () => [w, h], jpeg: async () => jpg };
  } finally { URL.revokeObjectURL(url); }
}
