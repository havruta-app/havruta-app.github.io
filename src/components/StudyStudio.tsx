/**
 * Split study: a course PDF next to the notebook or the flashcards. On a phone the panes are tabs.
 * The file is read in the browser; nothing is uploaded.
 */
import { askAi } from "../chat/open";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { appendToNote, quoteBlock } from "../notes/append";
import { hasCloze, newCard, toCards } from "../study/srs";
import { MAX_FILE_BYTES } from "../study/extract";
import { PdfPane } from "./PdfPane";
import { Modal } from "./Modal";
import { toast } from "./fx";
import { Alert, Button, Textarea } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const NotesTab = lazy(() => import("../pages/NotesTab").then((m) => ({ default: m.NotesTab })));
const StudyTab = lazy(() => import("./Study").then((m) => ({ default: m.StudyTab })));
export interface StudioSource { name: string; load: () => Promise<Blob> }
const SPLIT = "havruta.studio.split";

export default function StudyStudio({ courseId, courseName, source, onClose }: { courseId: string; courseName: string; source?: StudioSource; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [file, setFile] = useState<{ name: string; blob: Blob } | null>(null);
  const [err, setErr] = useState("");
  const [side, setSide] = useState<"notes" | "cards">("notes");
  const [pane, setPane] = useState<"pdf" | "side">("pdf");
  const [pct, setPct] = useState(() => Math.min(75, Math.max(25, Number(localStorage.getItem(SPLIT)) || 55)));
  const [card, setCard] = useState<{ text: string; source: string } | null>(null);
  const area = useRef<HTMLDivElement>(null), close = useRef<HTMLButtonElement>(null);
  const wide = useWide();

  useEffect(() => {
    if (!source) return;
    let live = true;
    source.load().then((blob) => { if (!live) return; if (blob.size > MAX_FILE_BYTES) setErr(t("study.err.tooBig", { mb: MAX_FILE_BYTES >> 20 })); else setFile({ name: source.name, blob }); }, () => { if (live) setErr(t("studio.loadFail")); });
    return () => { live = false; };
  }, [source, t]);
  // The page behind is out of reach while the studio is open.
  useEffect(() => {
    const root = document.getElementById("root"), back = document.activeElement as HTMLElement | null;
    root?.setAttribute("inert", ""); close.current?.focus();
    return () => { root?.removeAttribute("inert"); back?.focus?.(); };
  }, []);

  const cite = (page: number) => t("studio.source", { file: file?.name ?? "", page });
  const quote = async (text: string, page: number) => { await appendToNote(courseId, quoteBlock(text, cite(page)), t("studio.noteTitle", { file: file?.name ?? "" })); toast(t("studio.quoted")); };
  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = area.current!, target = e.currentTarget; target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => { const r = el.getBoundingClientRect(), x = ((ev.clientX - r.left) / r.width) * 100; setPct(Math.min(75, Math.max(25, i18n.dir() === "rtl" ? 100 - x : x))); };
    const up = () => { target.removeEventListener("pointermove", move as EventListener); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up); };
    target.addEventListener("pointermove", move as EventListener); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
  };
  useEffect(() => { try { localStorage.setItem(SPLIT, String(Math.round(pct))); } catch { /* not remembered */ } }, [pct]);

  const tab = (on: boolean) => `min-h-9 rounded-lg px-3 text-sm font-medium ${on ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`;
  const pdf = file ? <PdfPane blob={file.blob} actions={[
    { id: "quote", icon: "quote", label: t("studio.quote"), run: (x, p) => void quote(x, p) },
    { id: "ask", icon: "sparkles", label: t("studio.ask"), run: (x, p) => askAi({ place: "pdf", courseId, quote: { label: cite(p), text: x } }) },
    { id: "card", icon: "layers", label: t("studio.toCard"), run: (x, p) => setCard({ text: x.replace(/\s+/g, " "), source: cite(p) }) },
  ]} /> : (
    <div className="grid h-full place-items-center p-4 text-center text-sm text-slate-600">
      {err ? <Alert tone="error">{err}</Alert> : source ? <p aria-live="polite">{t("common.loading")}</p> : (
        <label className="cursor-pointer rounded-2xl border border-dashed border-slate-300 bg-white p-8"><AppIcon n="file" /> {t("studio.choose")}
          <input type="file" accept="application/pdf,.pdf" className="mt-3 block w-full text-xs" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > MAX_FILE_BYTES) setErr(t("study.err.tooBig", { mb: MAX_FILE_BYTES >> 20 })); else setFile({ name: f.name, blob: f }); }} />
        </label>
      )}
    </div>
  );
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t("studio.title")} className="fixed inset-0 z-40 flex flex-col bg-slate-50"
      onKeyDown={(e) => { if (e.key === "Escape" && !card && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) onClose(); }}>
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
        <button ref={close} type="button" onClick={onClose} aria-label={t("common.close")} className="min-h-9 min-w-9 rounded-lg px-2 text-sm text-slate-700 hover:bg-slate-100"><AppIcon n="x" /><span className="hidden sm:inline"> {t("common.close")}</span></button>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900"><bdi>{file?.name ?? source?.name ?? t("studio.title")}</bdi></p>
        <div role="tablist" aria-label={t("studio.panes")} className="inline-flex rounded-xl bg-slate-100 p-0.5">
          {!wide && <button type="button" role="tab" aria-selected={pane === "pdf"} className={tab(pane === "pdf")} onClick={() => setPane("pdf")}>PDF</button>}
          {(["notes", "cards"] as const).map((s) => <button key={s} type="button" role="tab" aria-selected={(wide || pane === "side") && side === s} className={tab((wide || pane === "side") && side === s)} onClick={() => { setSide(s); setPane("side"); }}><span aria-hidden className="hidden sm:inline">{s === "notes" ? <AppIcon n="notebook" /> : <AppIcon n="layers" />} </span>{t(s === "notes" ? "course.notes" : "study.cards.tab")}</button>)}
        </div>
      </header>
      <div ref={area} className="flex min-h-0 flex-1">
        <div className="min-w-0" style={wide ? { width: `${pct}%` } : { width: "100%", display: pane === "pdf" ? undefined : "none" }}>{pdf}</div>
        {wide && <div role="separator" aria-orientation="vertical" aria-label={t("studio.resize")} aria-valuenow={Math.round(pct)} aria-valuemin={25} aria-valuemax={75} tabIndex={0} onPointerDown={drag}
          onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0; if (d) { e.preventDefault(); setPct((p) => Math.min(75, Math.max(25, p + (i18n.dir() === "rtl" ? -d : d)))); } }}
          className="w-2 shrink-0 touch-none bg-slate-200 hover:bg-brand-300 focus-visible:bg-brand-400" style={{ cursor: "col-resize" }} />}
        <div className="min-w-0 flex-1 overflow-y-auto p-3" style={wide || pane === "side" ? undefined : { display: "none" }}>
          <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-slate-100" />}>
            {side === "notes" ? <NotesTab courseId={courseId} courseName={courseName} compact /> : <StudyTab courseId={courseId} files={[]} courseName={courseName} />}
          </Suspense>
        </div>
      </div>
      {card && <CardModal courseId={courseId} {...card} onClose={() => setCard(null)} />}
    </div>, document.body);
}

function useWide() {
  const [wide, setWide] = useState(() => matchMedia("(min-width: 768px)").matches);
  useEffect(() => { const m = matchMedia("(min-width: 768px)"), h = () => setWide(m.matches); m.addEventListener("change", h); return () => m.removeEventListener("change", h); }, []);
  return wide;
}

/** New flashcard from selected text: as the question, as the answer, or as a sentence with a hidden part. */
function CardModal({ courseId, text, source, onClose }: { courseId: string; text: string; source: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [as, setAs] = useState<"back" | "front" | "cloze">("back");
  const [front, setFront] = useState("");
  const [back, setBack] = useState(text.slice(0, 4000));
  const ta = useRef<HTMLTextAreaElement>(null);
  const turn = (v: typeof as) => { setAs(v); setFront(v === "back" ? "" : text.slice(0, 2000)); setBack(v === "back" ? text.slice(0, 4000) : ""); };
  const hide = () => {
    const el = ta.current; if (!el || el.selectionStart === el.selectionEnd) { toast(t("studio.pickWord")); return; }
    const n = [...front.matchAll(/\{\{c(\d+)::/g)].reduce((m, x) => Math.max(m, Number(x[1])), 0) + 1;
    setFront(`${front.slice(0, el.selectionStart)}{{c${n}::${front.slice(el.selectionStart, el.selectionEnd)}}}${front.slice(el.selectionEnd)}`);
  };
  const ok = as === "cloze" ? hasCloze(front) : !!front.trim() && !!back.trim();
  async function save() {
    const cards = toCards([{ front: front.trim(), back: back.trim(), source: source.slice(0, 120) }]);
    await db.flashcards.bulkPut(cards.map((c) => newCard({ courseId, front: c.front, back: c.back, source: c.source })));
    toast(t("studio.cardSaved", { count: cards.length })); onClose();
  }
  return (
    <Modal title={<><AppIcon n="layers" /> {t("studio.toCard")}</>} onClose={onClose}>
      <div role="radiogroup" aria-label={t("studio.useAs")} className="flex flex-wrap gap-1 text-xs">
        {(["back", "front", "cloze"] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={as === v} onClick={() => turn(v)} className={`min-h-9 rounded-lg px-3 font-medium ${as === v ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700"}`}>{t(`studio.as.${v}`)}</button>)}
      </div>
      <label className="block text-xs font-medium text-slate-600">{t(as === "cloze" ? "studio.sentence" : "studio.front")}<Textarea ref={ta} rows={as === "front" || as === "cloze" ? 4 : 2} dir="auto" value={front} onChange={(e) => setFront(e.target.value)} /></label>
      {as === "cloze" && <Button variant="subtle" onClick={hide}><AppIcon n="eyeOff" /> {t("studio.hide")}</Button>}
      <label className="block text-xs font-medium text-slate-600">{t(as === "cloze" ? "studio.extra" : "studio.back")}<Textarea rows={as === "back" ? 4 : 2} dir="auto" value={back} onChange={(e) => setBack(e.target.value)} /></label>
      <p className="break-words text-xs text-slate-500"><AppIcon n="tag" /> <bdi>{source}</bdi></p>
      <Button onClick={() => void save()} disabled={!ok}>{t("studio.saveCard")}</Button>
    </Modal>
  );
}
