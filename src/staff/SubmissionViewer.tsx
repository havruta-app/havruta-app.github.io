/** Shows a submitted file inside the grading screen, straight from memory: PDF, pictures, code, notebooks, ZIP and Word. */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import type { Account } from "../db/db";
import { isDemo } from "../demo/mode";
import { Markdown } from "../components/Markdown";
import { Alert, Button } from "../components/ui";
import { PDF_TEXT_CSS, openPdf } from "../study/pdfjs";
import { detectExtension, requestFileAccess } from "../moodle/extension";
import { MAX_FILE, SubmissionError, loadSubmission, submissionCache, type Loaded } from "./submissionLoader";
import { ZipError, decodeText, extOf, imageMime, kindByName, kindOf, listZip, notebookCells, readDocx, readZipEntry, type Block, type Cell, type Kind, type ZipEntry } from "./submissionFormats";
import { AppIcon } from "../components/ui/AppIcons";

const ExtensionGuide = lazy(() => import("../components/ExtensionGuide").then((m) => ({ default: m.ExtensionGuide })));
const KIND_ICON: Record<Kind, string> = { pdf: "file", image: "image", text: "file", markdown: "file", notebook: "notebook", zip: "archive", docx: "book", other: "clip" };
const BTN = "inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg px-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40";
const DESK = "sv-body bg-slate-100", BODY = "sv-body bg-white";

export function fileSize(n: number) { return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`; }

/** Saves the file from memory. Always as a plain download, so a submitted page can never open as part of this site. */
function download(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url; a.download = name.split("/").pop() || "file"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function SubmissionViewer({ file, account, onClose }: { file: { name: string; url: string }; account?: Account; onClose: () => void }) {
  const { t } = useTranslation();
  const [got, setGot] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [err, setErr] = useState<SubmissionError | null>(null);
  const [prog, setProg] = useState<[number, number]>([0, 0]);
  const [round, setRound] = useState(0);
  const frame = useRef<HTMLElement>(null);

  useEffect(() => {
    const ctl = new AbortController();
    setGot(null); setErr(null); setProg([0, 0]);
    void (async () => {
      let r: Loaded | undefined = submissionCache.get(file.url);
      if (!r) {
        const ticket = submissionCache.ticket();
        if (isDemo()) r = { bytes: (await import("./demoFiles")).demoBytes(file.url), type: "", via: "direct" };
        else {
          await detectExtension(300);
          const { proxyUrl } = await import("../moodle/sync");
          let last = 0;
          r = await loadSubmission(file.url, file.name, { siteUrl: account?.siteUrl, proxyUrl: await proxyUrl(), signal: ctl.signal,
            onProgress: (a, b) => { if (Date.now() - last > 150) { last = Date.now(); if (!ctl.signal.aborted) setProg([a, b]); } } });
        }
        submissionCache.put(file.url, r, ticket);
      }
      if (!ctl.signal.aborted) setGot({ name: file.name, bytes: r.bytes });
    })().catch((e: unknown) => { if (!ctl.signal.aborted) setErr(e instanceof SubmissionError ? e : new SubmissionError("blocked")); });
    return () => ctl.abort();
  }, [file.url, file.name, account?.siteUrl, round]);

  const local = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_FILE) { setErr(new SubmissionError("tooBig")); return; }
    setGot({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  };
  const pct = prog[1] ? Math.min(100, Math.round((prog[0] / prog[1]) * 100)) : 0;
  return (
    <section ref={frame} className="mt-2 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200" aria-label={t("viewer.title", { file: file.name })} data-testid="submission-viewer">
      <style>{VIEW_CSS}</style>
      <div className="flex items-center gap-1 border-b border-slate-200 px-2 py-1">
        <b className="min-w-0 flex-1 truncate text-sm" dir="auto">{got?.name ?? file.name}</b>
        {got && <span className="shrink-0 text-xs text-slate-500" dir="ltr">{fileSize(got.bytes.length)}</span>}
        {got && <button type="button" className={BTN} onClick={() => download(got.name, got.bytes)} aria-label={t("viewer.download")} title={t("viewer.download")}><span aria-hidden><AppIcon n="download" /></span></button>}
        {got && document.fullscreenEnabled && <button type="button" className={BTN} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen())?.catch(() => {})} aria-label={t("viewer.full")} title={t("viewer.full")}><span aria-hidden><AppIcon n="expand" /></span></button>}
        <button type="button" className={BTN} onClick={onClose} aria-label={t("grading.hidePreview")} title={t("grading.hidePreview")}><span aria-hidden><AppIcon n="x" /></span></button>
      </div>
      {got ? <FileView key={round + got.name} name={got.name} bytes={got.bytes} />
        : err ? <Failed err={err} file={file} siteUrl={account?.siteUrl} onRetry={() => setRound((n) => n + 1)} onLocal={(f) => void local(f)} />
        : <div className="flex h-48 flex-col items-center justify-center gap-2 p-4 text-sm text-slate-600" role="status">
            {t("viewer.loading")}{prog[0] > 0 && <span className="text-xs tabular-nums" dir="ltr">{fileSize(prog[0])}{prog[1] ? ` / ${fileSize(prog[1])}` : ""}</span>}
            <span className="h-1.5 w-40 overflow-hidden rounded-full bg-slate-200"><span className={`block h-full rounded-full bg-brand-600 ${pct ? "" : "w-1/3 animate-pulse"}`} style={pct ? { width: `${pct}%` } : undefined} /></span>
          </div>}
    </section>
  );
}

/** Every way failed: say why in a sentence, and offer ways that still keep the work here. */
function Failed({ err, file, siteUrl, onRetry, onLocal }: { err: SubmissionError; file: { name: string; url: string }; siteUrl?: string; onRetry: () => void; onLocal: (f: File | undefined) => void }) {
  const { t } = useTranslation();
  const [over, setOver] = useState(false);
  const [guide, setGuide] = useState(false);
  const phone = matchMedia("(pointer: coarse)").matches;
  const blocked = err.code === "blocked";
  const link = "rounded-lg px-3 py-1.5 text-sm text-brand-700 hover:bg-brand-50";
  return (
    <div className="space-y-3 p-3" data-testid="viewer-failed">
      <Alert tone={blocked ? "info" : "warn"}>{t(`viewer.err.${blocked && err.ext === "failed" ? "failed" : err.code}`, { max: Math.round(MAX_FILE / 1024 / 1024) })}{err.detail && <> <bdi dir="ltr" className="text-xs">({err.detail})</bdi></>}</Alert>
      {blocked && err.ext === "noAccess" && siteUrl && <p className="text-sm">{t("viewer.allowText")} <Button className="ms-1" onClick={() => void requestFileAccess(siteUrl).then(onRetry, () => {})}><AppIcon n="puzzle" /> {t("viewer.allow")}</Button></p>}
      {blocked && err.ext === "old" && <p className="text-sm">{t("viewer.extOld")} <a href="./havruta-extension.zip" download className="text-brand-700 underline">{t("viewer.extUpdate")}</a></p>}
      {blocked && err.ext === "none" && !phone && (guide
        ? <Suspense fallback={<div className="h-24 animate-pulse rounded-xl bg-slate-100" />}><ExtensionGuide onDetected={onRetry} /></Suspense>
        : <Button onClick={() => setGuide(true)}><AppIcon n="puzzle" /> {t("viewer.extInstall")}</Button>)}
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); onLocal(e.dataTransfer.files[0]); }}
        className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed p-5 text-center text-sm ${over ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-slate-50"}`}>
        <span><AppIcon n="download" /> {t("viewer.drop")}</span><span className="text-xs text-slate-500">{t("viewer.dropNote")}</span>
        <input type="file" className="sr-only" onChange={(e) => onLocal(e.target.files?.[0])} />
      </label>
      <div className="flex flex-wrap gap-1">
        <button type="button" className={link} onClick={onRetry}><AppIcon n="refresh" /> {t("viewer.retry")}</button>
        <a href={file.url} target="_blank" rel="noopener noreferrer" className={link}><AppIcon n="external" /> {t("viewer.newTab")}</a>
      </div>
    </div>
  );
}

/** Picks the right view for a file. ZIP files call this again for what is inside. */
function FileView({ name, bytes, depth = 0 }: { name: string; bytes: Uint8Array; depth?: number }) {
  const { t } = useTranslation();
  const kind = useMemo(() => kindOf(name, bytes), [name, bytes]);
  if (!bytes.length) return <p className="p-6 text-center text-sm text-slate-600">{t("viewer.empty")}</p>;
  if (kind === "pdf") return <PdfView bytes={bytes} />;
  if (kind === "image") return <ImageView name={name} bytes={bytes} />;
  if (kind === "zip" && depth < 3) return <ZipView bytes={bytes} depth={depth} />;
  if (kind === "docx") return <DocxView bytes={bytes} />;
  if (kind === "notebook" || kind === "markdown") return <RichView name={name} bytes={bytes} kind={kind} />;
  if (kind === "text") return <CodeView text={decodeText(bytes)} prose={/^(txt|text|log)?$/.test(extOf(name))} />;
  return <NoView name={name} bytes={bytes} />;
}

function NoView({ name, bytes, text }: { name: string; bytes: Uint8Array; text?: string }) {
  const { t } = useTranslation();
  return <div className="space-y-3 p-6 text-center text-sm text-slate-600"><p>{text ?? t("viewer.noView")}</p><Button variant="subtle" onClick={() => download(name, bytes)}><AppIcon n="download" /> {t("viewer.download")}</Button></div>;
}

const Bar = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-2 py-1 text-sm" role="toolbar" aria-label={label}>{children}</div>;

function ZoomButtons({ zoom, setZoom, onRotate }: { zoom: number; setZoom: (f: (z: number) => number) => void; onRotate: () => void }) {
  const { t } = useTranslation();
  return (
    <span className="ms-auto flex items-center">
      <button type="button" className={BTN} disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label={t("studio.zoomOut")}><AppIcon n="minus" /></button>
      <button type="button" className={`${BTN} text-xs tabular-nums`} onClick={() => setZoom(() => 1)} title={t("studio.fit")} aria-label={t("studio.fit")}>{Math.round(zoom * 100)}%</button>
      <button type="button" className={BTN} disabled={zoom >= 4} onClick={() => setZoom((z) => Math.min(4, z + 0.25))} aria-label={t("studio.zoomIn")}>+</button>
      <button type="button" className={BTN} onClick={onRotate} aria-label={t("viewer.rotate")} title={t("viewer.rotate")}><span aria-hidden><AppIcon n="refresh" /></span></button>
    </span>
  );
}

function useWidth(el: React.RefObject<HTMLElement | null>) {
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!el.current) return;
    let id = 0;
    const ro = new ResizeObserver(() => { clearTimeout(id); id = window.setTimeout(() => setW(el.current?.clientWidth ?? 0), 120); });
    ro.observe(el.current); setW(el.current.clientWidth);
    return () => { clearTimeout(id); ro.disconnect(); };
  }, [el]);
  return w;
}

/* ---------- PDF ---------- */
function PdfView({ bytes }: { bytes: Uint8Array }) {
  const { t, i18n } = useTranslation();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [first, setFirst] = useState<[number, number]>([595, 842]);
  const [err, setErr] = useState("");
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState(0);
  const box = useRef<HTMLDivElement>(null), keep = useRef(1), jump = useRef(-1);
  const width = useWidth(box);

  useEffect(() => {
    let dead = false, task: PDFDocumentLoadingTask | undefined;
    void (async () => {
      const mine = await openPdf(bytes.slice()); // pdf.js takes the buffer over; ours stays in the memory cache
      if (dead) return void mine.destroy();
      task = mine;
      const d = await task.promise, vp = (await d.getPage(1)).getViewport({ scale: 1 });
      if (!dead) { setFirst([vp.width, vp.height]); setDoc(d); }
    })().catch((e: Error) => { if (!dead) setErr(e.name === "PasswordException" ? "pdfLocked" : "pdfBad"); });
    return () => { dead = true; void task?.destroy(); };
  }, [bytes]);

  const pages = doc?.numPages ?? 0;
  const sheet = (n: number) => box.current?.querySelector<HTMLElement>(`[data-page="${n}"]`);
  const to = useCallback((n: number) => {
    const el = box.current, p = el?.querySelector<HTMLElement>(`[data-page="${n}"]`);
    if (!el || !p) return;
    el.scrollTop = p.offsetTop - 8;
    // The last page may not reach the top; it is still the page that was asked for.
    jump.current = el.scrollTop; keep.current = n; setPage(n);
  }, []);
  const onScroll = () => {
    const el = box.current; if (!el || Math.abs(el.scrollTop - jump.current) < 2) return;
    jump.current = -1;
    const line = el.scrollTop + el.clientHeight / 3;
    let n = 1;
    while (n < pages && (sheet(n + 1)?.offsetTop ?? Infinity) <= line) n++;
    keep.current = n; setPage(n);
  };
  // After zooming or turning, stay on the page that was being read.
  useLayoutEffect(() => { if (doc) to(keep.current); }, [zoom, rot, width, doc, to]);

  const keys = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const rtl = i18n.dir() === "rtl";
    const act: Record<string, () => void> = {
      [rtl ? "ArrowLeft" : "ArrowRight"]: () => to(Math.min(pages, page + 1)), [rtl ? "ArrowRight" : "ArrowLeft"]: () => to(Math.max(1, page - 1)),
      "+": () => setZoom((z) => Math.min(4, z + 0.25)), "=": () => setZoom((z) => Math.min(4, z + 0.25)), "-": () => setZoom((z) => Math.max(0.5, z - 0.25)), "0": () => setZoom(1), r: () => setRot((x) => (x + 90) % 360),
    };
    if (act[e.key]) { e.preventDefault(); e.stopPropagation(); act[e.key](); }
  };
  return (
    <div>
      <style>{PDF_TEXT_CSS}</style>
      <Bar label={t("studio.toolbar")}>
        <button type="button" className={BTN} disabled={page <= 1} onClick={() => to(page - 1)} aria-label={t("studio.prev")}><AppIcon n="prev" /></button>
        <span className="text-xs tabular-nums text-slate-700" data-testid="viewer-page">{t("viewer.page", { n: page, total: pages || "…" })}</span>
        <button type="button" className={BTN} disabled={page >= pages} onClick={() => to(page + 1)} aria-label={t("studio.next")}><AppIcon n="next" /></button>
        <ZoomButtons zoom={zoom} setZoom={setZoom} onRotate={() => setRot((x) => (x + 90) % 360)} />
      </Bar>
      {err ? <div className="p-3"><Alert tone="error">{t(`viewer.${err}`)}</Alert></div> : (
        <div ref={box} dir="ltr" tabIndex={0} role="region" aria-label={t("viewer.pdfKeys")} onScroll={onScroll} onKeyDown={keys} className={`${DESK} relative space-y-2 p-2`}>
          {doc && width > 0 ? Array.from({ length: pages }, (_, i) => <PdfPage key={i} doc={doc} n={i + 1} guess={first} width={(width - 16) * zoom} rot={rot} root={box} />) : <div className="mx-auto h-full max-w-xl animate-pulse rounded bg-white" />}
        </div>
      )}
    </div>
  );
}

/** One page: drawn when it comes near the visible part, and its picture dropped when it is far away. */
function PdfPage({ doc, n, guess, width, rot, root }: { doc: PDFDocumentProxy; n: number; guess: [number, number]; width: number; rot: number; root: React.RefObject<HTMLDivElement | null> }) {
  const [size, setSize] = useState(guess);
  const [near, setNear] = useState(false);
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), layer = useRef<HTMLDivElement>(null);
  const [w, h] = rot % 180 ? [size[1], size[0]] : size;
  const scale = Math.max(0.1, width / w);

  useEffect(() => {
    const io = new IntersectionObserver((x) => setNear(x[x.length - 1].isIntersecting), { root: root.current, rootMargin: "900px 0px" });
    io.observe(wrap.current!);
    return () => io.disconnect();
  }, [root]);
  useEffect(() => {
    const cv = canvas.current, tl = layer.current;
    if (!near || !cv || !tl) return;
    let dead = false, cancel = () => {};
    void (async () => {
      const pdfjs = await import("pdfjs-dist");
      const p = await doc.getPage(n);
      if (dead) return;
      const own = p.getViewport({ scale: 1 });
      if (Math.abs(own.width - size[0]) > 0.5 || Math.abs(own.height - size[1]) > 0.5) { setSize([own.width, own.height]); return; }
      const rotation = (p.rotate + rot) % 360, vp = p.getViewport({ scale, rotation });
      const dpr = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(vp.width, vp.height));
      const next = document.createElement("canvas");
      next.width = Math.floor(vp.width * dpr); next.height = Math.floor(vp.height * dpr);
      const job = p.render({ canvas: next, viewport: p.getViewport({ scale: scale * dpr, rotation }) });
      cancel = () => job.cancel();
      await job.promise;
      if (dead) return;
      cv.width = next.width; cv.height = next.height; cv.getContext("2d")?.drawImage(next, 0, 0);
      tl.replaceChildren();
      const text = new pdfjs.TextLayer({ textContentSource: await p.getTextContent(), container: tl, viewport: vp });
      if (dead) return;
      cancel = () => text.cancel();
      await text.render();
    })().catch((e: Error) => { if (!dead && !/Cancelled|Abort/.test(e.name)) cv.dataset.failed = "1"; });
    return () => { dead = true; cancel(); };
  }, [doc, n, near, scale, rot, size]);
  // Free the drawing of a far page: a long scan would otherwise hold hundreds of megabytes.
  useEffect(() => { if (!near && canvas.current) { canvas.current.width = canvas.current.height = 0; layer.current?.replaceChildren(); } }, [near]);

  return (
    <div ref={wrap} data-page={n} className="relative mx-auto bg-white shadow-sm" style={{ width: w * scale, height: h * scale, "--total-scale-factor": scale, "--scale-factor": scale } as React.CSSProperties}>
      <canvas ref={canvas} className="h-full w-full" aria-hidden />
      <div ref={layer} className="pdfText" />
    </div>
  );
}

/* ---------- pictures ---------- */
function ImageView({ name, bytes }: { name: string; bytes: Uint8Array }) {
  const { t } = useTranslation();
  const [src, setSrc] = useState("");
  const [bad, setBad] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState(0);
  const [dim, setDim] = useState<[number, number]>([0, 0]);
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  // Only ever inside <img>, where a picture (SVG too) cannot run scripts.
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: imageMime(name, bytes) }));
    setSrc(u); setBad(false);
    return () => URL.revokeObjectURL(u);
  }, [bytes, name]);
  if (bad) return <NoView name={name} bytes={bytes} text={t("viewer.imageBad")} />;
  const turned = rot % 180 !== 0, [iw, ih] = dim, [vw, vh] = turned ? [ih, iw] : [iw, ih];
  const w = iw ? Math.min(width - 16, Math.max(vw, 320)) * zoom : 0, h = iw ? (w * vh) / vw : 0;
  return (
    <div>
      <Bar label={t("viewer.imageBar")}><ZoomButtons zoom={zoom} setZoom={setZoom} onRotate={() => setRot((x) => (x + 90) % 360)} /></Bar>
      <div ref={box} dir="ltr" className={`${DESK} p-2`} tabIndex={0} role="region" aria-label={name}>
        <div className="relative mx-auto" style={{ width: w, height: h }}>
          {src && <img src={src} alt={name} draggable={false} onError={() => setBad(true)} onLoad={(e) => setDim([e.currentTarget.naturalWidth || 800, e.currentTarget.naturalHeight || 600])}
            className="absolute max-w-none" style={{ width: turned ? h : w, height: turned ? w : h, insetInlineStart: "50%", top: "50%", transform: `translate(-50%, -50%) rotate(${rot}deg)` }} />}
        </div>
      </div>
    </div>
  );
}

/* ---------- code and text ---------- */
const LINES = 3000;
const VIEW_CSS = `.sv-body{height:70vh;overflow:auto}section:fullscreen{display:flex;flex-direction:column;overflow:auto;border-radius:0}section:fullscreen .sv-body{height:calc(100vh - 6rem)}.sv-zip{max-height:13rem;overflow-y:auto}.sv-on:is([aria-pressed=true],[aria-current=true]){background:var(--color-brand-50);color:var(--color-brand-800)}.sv-code.wrap{width:100%;white-space:pre-wrap;overflow-wrap:anywhere}.sv-code{width:max-content;min-width:100%;white-space:pre;font-size:13px;line-height:1.5rem}.sv-code{counter-reset:l}.sv-code>div{counter-increment:l;position:relative;padding-inline-start:3.75rem;min-height:1.5em}.sv-code>div::before{content:counter(l);position:absolute;inset-inline-start:0;width:3rem;text-align:end;opacity:.55;user-select:none}`;
export function CodeView({ text, prose, flat }: { text: string; prose?: boolean; flat?: boolean }) {
  const { t } = useTranslation();
  const [wrap, setWrap] = useState(!!prose);
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const lines = useMemo(() => text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n"), [text]);
  const shown = all ? lines : lines.slice(0, LINES);
  return (
    <div>
      {!flat && <Bar label={t("viewer.codeBar")}>
        <span className="text-xs text-slate-500">{t("viewer.lines", { count: lines.length })}</span>
        <button type="button" className={`${BTN} ms-auto text-xs sv-on`} aria-pressed={wrap} onClick={() => setWrap(!wrap)}><AppIcon n="reply" /> {t("viewer.wrap")}</button>
        <button type="button" className={`${BTN} text-xs`} onClick={() => void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {})}>{copied ? <><AppIcon n="check" /> {t("md.copied")}</> : <><AppIcon n="copy" /> {t("md.copy")}</>}</button>
      </Bar>}
      <div className={flat ? "overflow-x-auto rounded-lg bg-slate-50" : `${BODY}`} dir="ltr" tabIndex={0} role="region" aria-label={t("viewer.codeBar")}>
        <div className={`sv-code py-2 pe-3 text-start font-mono text-slate-800 ${wrap ? "wrap" : ""}`} data-testid="viewer-code">
          {shown.map((l, i) => <div key={i} style={prose ? { unicodeBidi: "plaintext" } : undefined}>{l}</div>)}
        </div>
        {shown.length < lines.length && <div className="p-3 text-center"><Button variant="subtle" onClick={() => setAll(true)}>{t("viewer.showAll", { n: lines.length })}</Button></div>}
      </div>
    </div>
  );
}

function RichView({ name, bytes, kind }: { name: string; bytes: Uint8Array; kind: "notebook" | "markdown" }) {
  const { t } = useTranslation();
  const [raw, setRaw] = useState(false);
  const text = useMemo(() => decodeText(bytes), [bytes]);
  const cells = useMemo<Cell[] | null>(() => { if (kind !== "notebook") return null; try { return notebookCells(text); } catch { return null; } }, [text, kind]);
  if (kind === "notebook" && !cells) return <CodeView text={text} />;
  return (
    <div>
      <Bar label={name}>
        {([false, true] as const).map((r) => <button key={String(r)} type="button" aria-pressed={raw === r} onClick={() => setRaw(r)} className={`${BTN} px-3 text-xs sv-on`}>{t(r ? "viewer.source" : "viewer.rendered")}</button>)}
      </Bar>
      {raw ? <CodeView text={text} /> : (
        <div className={`${BODY} space-y-3 p-4`} tabIndex={0} role="region" aria-label={name}>
          {cells ? cells.map((c, i) => (
            <div key={i} className="min-w-0 space-y-1.5">
              {c.type === "markdown" ? <div dir="auto"><Markdown text={c.source} /></div> : <CodeView text={c.source} flat />}
              {c.out.map((o, j) => o.t === "image" ? <img key={j} src={o.src} alt={t("viewer.cellImage")} className="max-w-full rounded bg-white" />
                : <pre key={j} dir="ltr" className={`sv-zip overflow-x-auto rounded-lg p-2 text-start text-xs ${o.t === "error" ? "bg-red-50 text-red-900" : "bg-slate-100 text-slate-800"}`}>{o.text}</pre>)}
            </div>
          )) : <div dir="auto"><Markdown text={text} /></div>}
        </div>
      )}
    </div>
  );
}

/* ---------- ZIP ---------- */
function ZipView({ bytes, depth }: { bytes: Uint8Array; depth: number }) {
  const { t } = useTranslation();
  const [list, setList] = useState<ZipEntry[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<{ entry: ZipEntry; data?: Uint8Array; err?: string } | null>(null);
  const seq = useRef(0);
  const fail = (e: unknown) => (e instanceof ZipError ? e.code : "bad");
  const pick = useCallback(async (entry: ZipEntry) => {
    const n = ++seq.current;
    setOpen({ entry });
    try { const data = await readZipEntry(bytes, entry.path); if (n === seq.current) setOpen({ entry, data }); } catch (e) { if (n === seq.current) setOpen({ entry, err: fail(e) }); }
  }, [bytes]);
  useEffect(() => {
    let live = true;
    void listZip(bytes).then((l) => { if (!live) return; setList(l); const one = l.length === 1 ? l[0] : undefined; if (one) void pick(one); }, (e) => { if (live) setErr(fail(e)); });
    return () => { live = false; seq.current++; };
  }, [bytes, pick]);
  if (err) return <NoView name="submission.zip" bytes={bytes} text={t(`viewer.zip.${err}`)} />;
  if (!list) return <div className="h-32 animate-pulse bg-slate-100" />;
  return (
    <div>
      <div className="border-b border-slate-200 p-2">
        <p className="mb-1 px-1 text-xs font-semibold text-slate-600">{t("viewer.zip.inside", { count: list.length })}</p>
        <ul className="sv-zip" data-testid="zip-list">
          {list.map((f) => (
            <li key={f.path}><button type="button" onClick={() => void pick(f)} aria-current={open?.entry.path === f.path ? "true" : undefined}
              className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-start text-sm hover:bg-slate-100 sv-on">
              <span aria-hidden><AppIcon n={KIND_ICON[kindByName(f.label)]} /></span><span className="min-w-0 flex-1 truncate"><bdi dir="ltr">{f.label}</bdi></span><span className="shrink-0 text-xs text-slate-500" dir="ltr">{fileSize(f.size)}</span>
            </button></li>
          ))}
        </ul>
      </div>
      {open?.err ? <p className="p-4 text-sm text-slate-600">{t(`viewer.zip.${open.err}`)}</p>
        : open?.data ? <FileView key={open.entry.path} name={open.entry.label} bytes={open.data} depth={depth + 1} />
        : open ? <div className="h-32 animate-pulse bg-slate-100" /> : <p className="p-6 text-center text-sm text-slate-500">{t("viewer.zip.pick")}</p>}
    </div>
  );
}

/* ---------- Word ---------- */
function DocxView({ bytes }: { bytes: Uint8Array }) {
  const { t } = useTranslation();
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let live = true;
    readDocx(bytes).then((b) => { if (live) setBlocks(b); }, () => { if (live) setBad(true); });
    return () => { live = false; };
  }, [bytes]);
  if (bad) return <NoView name="submission.docx" bytes={bytes} text={t("viewer.docxBad")} />;
  if (!blocks) return <div className="h-32 animate-pulse bg-slate-100" />;
  const size = ["", "text-xl font-bold", "text-lg font-bold", "font-bold", "font-semibold"];
  return (
    <div>
      <p className="border-b border-slate-200 px-3 py-1.5 text-xs text-slate-600">{t("viewer.docxNote")}</p>
      <div className={`${BODY} space-y-2 p-4 text-sm leading-relaxed`} tabIndex={0} role="region" aria-label={t("viewer.docxNote")}>
        {blocks.map((b, i) => b.t === "image" ? <p key={i} className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-600"><AppIcon n="image" /> {t("viewer.docxImage")}</p>
          : b.t === "table" ? (
            <div key={i} className="overflow-x-auto"><table className="border-collapse text-start"><tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} dir="auto" className="whitespace-pre-wrap border border-slate-300 px-2 py-1 align-top">{c}</td>)}</tr>)}</tbody></table></div>
          ) : <p key={i} dir="auto" className={`whitespace-pre-wrap ${size[b.level]} ${b.list ? "ps-4" : ""}`}>{b.list && "• "}{b.runs.map((r, j) => r.b ? <b key={j}>{r.text}</b> : r.i ? <i key={j}>{r.text}</i> : r.text)}</p>)}
      </div>
    </div>
  );
}
