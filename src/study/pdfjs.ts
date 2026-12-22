/** Opening a PDF with pdf.js, loaded only when a PDF is shown. Shared by the study pane and the grading viewer. */
import type { PDFDocumentLoadingTask } from "pdfjs-dist";
import jbig2 from "pdfjs-dist/wasm/jbig2.wasm?url";
import openjpeg from "pdfjs-dist/wasm/openjpeg.wasm?url";

/** The rules pdf.js needs to lay its invisible text over the page (from its pdf_viewer.css, Apache-2.0). */
export const PDF_TEXT_CSS = `.pdfText{position:absolute;text-align:initial;inset:0;overflow:clip;line-height:1;letter-spacing:normal;word-spacing:normal;text-size-adjust:none;transform-origin:0 0;z-index:1;--min-font-size:1;--text-scale-factor:calc(var(--total-scale-factor)*var(--min-font-size));--min-font-size-inv:calc(1/var(--min-font-size))}
.pdfText[data-main-rotation="90"]{transform:rotate(90deg) translateY(-100%)}.pdfText[data-main-rotation="180"]{transform:rotate(180deg) translate(-100%,-100%)}.pdfText[data-main-rotation="270"]{transform:rotate(270deg) translateX(-100%)}
.pdfText :is(span,br){color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0% 0%;user-select:text;-webkit-user-select:text}
.pdfText>:not(.markedContent),.pdfText .markedContent span:not(.markedContent){z-index:1;--font-height:0;font-size:calc(var(--text-scale-factor)*var(--font-height));--scale-x:1;--rotate:0deg;transform:rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv))}
.pdfText .markedContent{display:contents}.pdfText ::selection{background:rgb(90 120 255/.3)}`;

/** Scanned pages often use JBIG2, fax or JPEG 2000 images: pdf.js decodes those with these two files, fetched only then. */
const WASM: Record<string, string> = { "jbig2.wasm": jbig2, "openjpeg.wasm": openjpeg };
class Decoders {
  async fetch({ filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    if (!WASM[filename]) throw new Error(`no ${filename}`);
    const r = await fetch(WASM[filename]);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }
}

/** Starts opening a PDF. pdf.js takes the bytes over, so pass a copy if you still need them. Call destroy() on the task when done. */
export async function openPdf(data: Uint8Array): Promise<PDFDocumentLoadingTask> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  return pdfjs.getDocument({ data, BinaryDataFactory: Decoders, useWorkerFetch: false, wasmUrl: new URL("./", document.baseURI).href });
}
