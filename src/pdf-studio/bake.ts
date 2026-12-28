/** The marks into the file: what must be drawn is drawn here, and the file is written in a worker. */
import { drawBox, onDark, seen, type Pics } from "./engine/draw";
import { readyMath } from "./engine/mathCanvas";
import type { Doc, Obj } from "./engine/model";
import { nightPage } from "./render";
import type { BakeIn, Opened, Rasters } from "./engine/pdfFile";

let worker: Worker | null | undefined, n = 0;
const waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
function boss(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const w = new Worker(new URL("./engine/bake.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<{ id: number; ok?: unknown; error?: string }>) => { const p = waiting.get(e.data.id); waiting.delete(e.data.id); if (e.data.error) p?.no(new Error(e.data.error)); else p?.ok(e.data.ok); };
    // It did not start (blocked, or its file is gone after an update): the same work is done here.
    w.onerror = () => { worker = null; for (const p of waiting.values()) p.no(new Error("NO_WORKER")); waiting.clear(); };
    worker = w;
  } catch { worker = null; }
  return worker;
}
async function run<T>(job: { read?: Uint8Array; bake?: BakeIn }): Promise<T> {
  const w = boss();
  if (w) {
    try { return await new Promise<T>((ok, no) => { waiting.set(++n, { ok: ok as (v: unknown) => void, no }); w.postMessage({ id: n, ...job }); }); }
    catch (e) { if ((e as Error).message !== "NO_WORKER") throw e; }
  }
  const m = await import("./engine/pdfFile");
  return (job.read ? await m.readPdf(job.read) : await m.bakePdf(job.bake!)) as T;
}
export const read = (bytes: Uint8Array) => run<Opened>({ read: bytes });

const drawn = new WeakMap<Obj, Uint8Array>();
/** Text, formulas and notes as pictures, sharp enough for print. The browser puts Hebrew in order, so it is right in every reader. */
export async function rasters(doc: Doc, pics: Pics): Promise<Rasters> {
  const out: Rasters = {}, all = doc.pages.flatMap((p) => (nightPage(p) ? p.objs.map(onDark) : p.objs)).filter((o) => o.k === "text" || o.k === "math" || o.k === "note");
  await document.fonts?.ready;
  await readyMath(all.flatMap((o) => (o.k === "math" ? [o] : [])));
  for (const o of all) {
    let png = drawn.get(o);
    if (!png) {
      const b = seen(o), cv = document.createElement("canvas"), k = Math.min(4, 4096 / Math.max(b.w, b.h, 1));
      cv.width = Math.max(1, Math.round(b.w * k)); cv.height = Math.max(1, Math.round(b.h * k));
      const cx = cv.getContext("2d")!; cx.scale(k, k); drawBox(cx, b, pics);
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/png")); if (!blob) throw new Error("CANVAS");
      png = new Uint8Array(await blob.arrayBuffer()); drawn.set(o, png);
    }
    out[o.id] = png;
  }
  return out;
}
export const bake = (job: BakeIn) => run<Uint8Array>({ bake: job });

/** A file that is locked against changes or damaged, as pictures of its pages: a new file that can be written on. */
export async function asPictures(bytes: Uint8Array): Promise<Uint8Array> {
  const { pdfShots } = await import("../staff/exportPdf"), { PDFDocument } = await import("pdf-lib"), s = await pdfShots(bytes), pdf = await PDFDocument.create();
  try { for (let i = 1; i <= s.count; i++) { const [w, h] = await s.size(i), p = pdf.addPage([w, h]); p.drawImage(await pdf.embedJpg(await s.jpeg(i, 2)), { x: 0, y: 0, width: w, height: h }); } } finally { s.close?.(); }
  return pdf.save();
}
