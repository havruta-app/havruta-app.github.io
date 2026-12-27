/** Writes the PDF away from the screen, so a long file never stops the pen. */
import { bakePdf, readPdf, type BakeIn } from "./pdfFile";

self.onmessage = async (e: MessageEvent<{ id: number; read?: Uint8Array; bake?: BakeIn }>) => {
  const { id, read, bake } = e.data;
  try { self.postMessage({ id, ok: read ? await readPdf(read) : await bakePdf(bake!) }); }
  catch (x) { self.postMessage({ id, error: (x as Error).message || "BAKE" }); }
};
