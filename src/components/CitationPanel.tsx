import { useEffect, useMemo, useRef, useState } from "react";
import { useFocusTrap } from "./useFocusTrap";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { mergeChunks, quoteFor } from "../study/cite";
import { newCard } from "../study/srs";
import { Button, Textarea } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export interface CiteTarget { courseId: string; docId?: string; title: string; page: number; chunkId?: string }

/**
 * Side panel (bottom sheet on phones) with the whole cited page and the cited part highlighted.
 * From here the passage can go into a note as a quote, or become a flashcard. Everything stays on the device.
 */
export function CitationPanel({ target, onClose }: { target: CiteTarget; onClose: () => void }) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const chunks = useLiveQuery(async () => {
    const doc = target.docId ? await db.studyDocs.get(target.docId) : await db.studyDocs.where("courseId").equals(target.courseId).filter((d) => d.title === target.title).first();
    if (!doc) return [];
    return db.studyChunks.where("docId").equals(doc.id).filter((c) => c.page === target.page).toArray();
  }, [target.courseId, target.docId, target.title, target.page]);
  const notes = useLiveQuery(() => db.notes.where("courseId").equals(target.courseId).filter((n) => !n.deleted).toArray(), [target.courseId]) ?? [];
  const page = useMemo(() => mergeChunks((chunks ?? []).map((c) => ({ id: c.id, index: c.index, text: c.text }))), [chunks]);
  const span = target.chunkId ? page.spans.get(target.chunkId) : undefined;
  const cited = span ? page.text.slice(...span) : page.text;
  const [noteId, setNoteId] = useState("");
  const [front, setFront] = useState("");
  const [cardOpen, setCardOpen] = useState(false);
  const pageLabel = t("study.page", { n: target.page });

  useEffect(() => { panel.current?.focus(); }, []);
  useFocusTrap(panel, true);
  useEffect(() => { mark.current?.scrollIntoView({ block: "center" }); }, [span?.[0], chunks?.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", onKey);
    const back = opener.current;
    return () => { removeEventListener("keydown", onKey); (back as HTMLElement | null)?.focus?.(); };
  }, [onClose]);

  async function toNote() {
    const q = quoteFor(cited.slice(0, 1500), target.title, pageLabel);
    const now = Date.now();
    if (noteId) {
      const n = await db.notes.get(noteId);
      if (!n) return;
      await db.notes.put({ ...n, body: `${n.body.trimEnd()}\n\n${q}`, updatedAt: now });
    } else {
      await db.notes.put({ id: crypto.randomUUID(), courseId: target.courseId, title: t("cite.quotesNote"), body: q, tags: [], versions: [], createdAt: now, updatedAt: now });
    }
    toast(t("cite.addedToNote"));
  }
  async function toCard() {
    if (!front.trim()) return;
    await db.flashcards.put(newCard({ courseId: target.courseId, front: front.trim(), back: cited.trim().slice(0, 1500), source: `${target.title}, ${pageLabel}` }));
    toast(t("cite.cardMade")); setFront(""); setCardOpen(false);
  }

  return createPortal(
    <div className="fixed inset-0 z-50" role="presentation">
      <button type="button" aria-label={t("cite.close")} onClick={onClose} className="absolute inset-0 bg-slate-900/40" />
      <aside ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("cite.title", { title: target.title, page: pageLabel })}
        className="absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-3xl bg-white shadow-2xl outline-none sm:inset-y-0 sm:end-0 sm:start-auto sm:max-h-none sm:w-[28rem] sm:rounded-none sm:rounded-s-3xl">
        <header className="flex items-start gap-2 border-b border-slate-100 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500"><AppIcon n="file" /> {t("cite.source")}</p>
            <h2 className="truncate font-bold"><bdi>{target.title}</bdi></h2>
            <p className="text-xs text-slate-600">{pageLabel}</p>
          </div>
          <button type="button" onClick={onClose} className="min-h-9 min-w-9 rounded-lg text-lg hover:bg-slate-100" aria-label={t("cite.close")}><AppIcon n="x" /></button>
        </header>
        <div className="flex-1 overflow-y-auto p-4" dir="auto">
          {chunks === undefined ? <p className="text-sm text-slate-500">{t("common.loading")}</p>
            : !chunks.length ? <p className="text-sm text-slate-500">{t("cite.missing")}</p>
            : <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">
                {span ? <>{page.text.slice(0, span[0])}<mark ref={mark} className="rounded bg-amber-200 px-0.5 text-slate-900">{page.text.slice(...span)}</mark>{page.text.slice(span[1])}</> : page.text}
              </p>}
        </div>
        {!!chunks?.length && (
          <footer className="space-y-2 border-t border-slate-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex flex-wrap items-center gap-2">
              <select value={noteId} onChange={(e) => setNoteId(e.target.value)} aria-label={t("cite.whichNote")} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
                <option value="">{t("cite.newNote")}</option>
                {notes.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
              </select>
              <Button variant="subtle" onClick={() => void toNote()}><AppIcon n="quote" /> {t("cite.toNote")}</Button>
            </div>
            {cardOpen ? (
              <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void toCard(); }}>
                <Textarea value={front} onChange={(e) => setFront(e.target.value)} rows={2} dir="auto" autoFocus placeholder={t("cite.cardFront")} aria-label={t("cite.cardFront")} />
                <p className="text-[11px] text-slate-500">{t("cite.cardBack")}</p>
                <div className="flex gap-2"><Button type="submit" disabled={!front.trim()}><AppIcon n="layers" /> {t("cite.makeCard")}</Button><Button variant="ghost" onClick={() => setCardOpen(false)}>{t("common.cancel")}</Button></div>
              </form>
            ) : <Button variant="ghost" onClick={() => setCardOpen(true)}><AppIcon n="layers" /> {t("cite.toCard")}</Button>}
          </footer>
        )}
      </aside>
    </div>,
    document.body,
  );
}
