/**
 * Small pictures of files for the notebook: the page a PDF was left on, or the image itself. Made on the device, one after
 * the other and only for what is on the screen, and kept in the browser's cache (not in the database, so not in backups).
 */
import { db } from "../db/db";
import { pageLeft } from "../pdf-studio/lastPage";

const STORE = "havruta-thumbs", WIDE = 360;
export interface Shot { url: string; ratio: number }
const url = (id: string, at: string, page: number) => `${location.origin}/__thumb/${encodeURIComponent(db.name)}/${encodeURIComponent(id)}?at=${at}&p=${page}`;
const store = async () => ("caches" in globalThis ? await caches.open(STORE).catch(() => null) : null);

let turn: Promise<unknown> = Promise.resolve();
/** One at a time: opening several large PDFs together would stop a tablet. */
const queue = <T>(f: () => Promise<T>): Promise<T> => { const n = turn.then(f, f); turn = n.catch(() => 0); return n; };

/** `off`: the card left the screen before its turn came. null: there is nothing to show, and an icon stands there. */
export async function thumbOf(f: { id: string; kind: string; at: number; ver?: string; far?: true; paper?: string }, off: () => boolean): Promise<Blob | null> {
  if (f.kind !== "pdf" && f.kind !== "image") return null;
  const page = f.kind === "pdf" ? pageLeft(f.id) : 0, key = url(f.id, `${f.at}.${f.ver ?? ""}`, page), c = await store(), hit = await c?.match(key).catch(() => undefined); if (hit) return hit.blob();
  return queue(async () => {
    if (off()) return null; let rec = await db.myFiles.get(f.id);
    // A page written by hand on another device is small, and its name says little: it comes now, for its picture. A PDF of a course waits until it is opened.
    if (!rec && f.far && f.paper) rec = await import("../sync/bring").then((m) => m.bringPage(f.id)).catch(() => undefined);
    if (!rec) return null;
    const made = f.kind === "image" ? await ofImage(rec.blob) : await ofPdf(rec.blob, page); if (!made) return null;
    if (c) { const old = `${key.split("?")[0]}?`; for (const k of await c.keys()) if (k.url.startsWith(old)) await c.delete(k); await c.put(key, new Response(made, { headers: { "content-type": made.type } })).catch(() => { /* no room: made again next time */ }); }
    return made;
  });
}
const jpeg = (cv: HTMLCanvasElement) => new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/jpeg", 0.82));
async function ofImage(b: Blob): Promise<Blob | null> {
  const im = await createImageBitmap(b).catch(() => null); if (!im) return null;
  const cv = document.createElement("canvas"), k = Math.min(1, WIDE / im.width); cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
  const cx = cv.getContext("2d")!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height); im.close(); return jpeg(cv);
}
async function ofPdf(b: Blob, page: number): Promise<Blob | null> {
  const { openPdf } = await import("../study/pdfjs"), job = await openPdf(new Uint8Array(await b.arrayBuffer()));
  try {
    job.onPassword = () => { throw new Error("PASSWORD"); };
    const pdf = await job.promise, pg = await pdf.getPage(Math.min(pdf.numPages, page + 1)), one = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: WIDE / one.width }), cv = document.createElement("canvas");
    cv.width = WIDE; cv.height = Math.min(900, Math.round(vp.height)); const cx = cv.getContext("2d", { alpha: false })!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
    await pg.render({ canvas: cv, viewport: vp }).promise; return await jpeg(cv);
  } catch { return null; } finally { void job.destroy(); }
}
