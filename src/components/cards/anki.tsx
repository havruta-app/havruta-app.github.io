/** Anki files: reading one into a course (with a look at the cards first), and writing a deck out. */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../../db/db";
import { ankiTsv, newCard, parseAnki, toCards, type Card, type ImportedCard } from "../../study/srs";
import { Markdown } from "../Markdown";
import { Modal } from "../Modal";
import { Button } from "../ui";
import { AppIcon } from "../ui/AppIcons";
import { toast } from "../fx";

export function exportAnki(cards: Card[]) {
  const url = URL.createObjectURL(new Blob([ankiTsv(cards)], { type: "text/tab-separated-values;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "havruta-flashcards.txt" });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** `open(courseId)` asks for a file; `ui` must be on the screen. */
export function useAnkiImport() {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null), course = useRef("");
  const [preview, setPreview] = useState<ImportedCard[] | null>(null);

  async function read(f: File | undefined) {
    if (!f) return;
    if (f.size > 5_000_000) { toast(t("study.cards.importTooBig"), 6000); return; }
    const parsed = toCards(parseAnki(await f.text()));
    if (parsed.length) setPreview(parsed); else toast(t("study.cards.importNone"), 6000);
  }
  async function confirm() {
    if (!preview) return;
    try { await db.flashcards.bulkPut(preview.map((c) => newCard({ courseId: course.current, front: c.front, back: c.back, source: c.source, tags: c.tags }))); }
    catch { toast(t("cardAdd.failed"), 6000); return; }
    toast(t("study.cards.imported", { count: preview.length }));
    setPreview(null);
  }
  const ui = <>
    <input ref={input} type="file" accept=".txt,.tsv,.csv,text/plain,text/csv,text/tab-separated-values" className="hidden" aria-label={t("study.cards.import")} onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
    {preview && <Modal wide onClose={() => setPreview(null)} title={<><AppIcon n="download" /> {t("study.cards.previewTitle", { count: preview.length })}</>}>
      <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">
        {preview.slice(0, 30).map((c, i) => (
          <li key={i} className="grid grid-cols-1 gap-2 p-2 text-sm sm:grid-cols-2"><Markdown text={c.front} /><div className="text-slate-600"><Markdown text={c.back} className="text-xs" />{c.tags?.length ? <div className="mt-1 text-[11px] text-slate-400"><AppIcon n="tag" /> {c.tags.join(", ")}</div> : null}</div></li>
        ))}
      </ul>
      {preview.length > 30 && <p className="text-xs text-slate-500">{t("study.cards.andMore", { count: preview.length - 30 })}</p>}
      <div className="flex gap-2"><Button onClick={() => void confirm()}><AppIcon n="check" /> {t("study.cards.importConfirm", { count: preview.length })}</Button><Button variant="subtle" onClick={() => setPreview(null)}>{t("common.cancel")}</Button></div>
    </Modal>}
  </>;
  return { open: (courseId: string) => { course.current = courseId; input.current?.click(); }, ui };
}
