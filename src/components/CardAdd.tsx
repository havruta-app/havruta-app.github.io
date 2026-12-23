/** Writing your own cards: one after another at the top of the deck, many at once by pasting, or from a note. */
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { localCards } from "../notes/concepts";
import { applyEdit, wrapEdit } from "../notes/edit";
import { parseBatch, unread } from "../study/batch";
import { hasCloze, newCard, toCards } from "../study/srs";
import { Button, Card, Textarea } from "./ui";
import { AppIcon } from "./ui/AppIcons";
import { Markdown } from "./Markdown";
import { Modal } from "./Modal";
import { NoteCards } from "./NoteCards";
import { ShowMore, usePaged } from "./ShowMore";
import { toast } from "./fx";

const RAW = { interpolation: { escapeValue: false } };

/** What was typed and not added yet. Kept while the page is open, so a review or a closed window does not lose it. */
const drafts = new Map<string, { front: string; back: string; paste: string }>();
const draft = (id: string) => drafts.get(id) ?? drafts.set(id, { front: "", back: "", paste: "" }).get(id)!;

export function CardAdd({ courseId }: { courseId: string }) {
  const { t, i18n } = useTranslation();
  const [front, setFront] = useState(draft(courseId).front), [back, setBack] = useState(draft(courseId).back);
  Object.assign(draft(courseId), { front, back });
  const [open, setOpen] = useState<"paste" | "note" | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const cloze = hasCloze(front), ready = !!front.trim() && (!!back.trim() || cloze);

  async function add(e: FormEvent) {
    e.preventDefault();
    const made = ready ? toCards([{ front: front.trim(), back: back.trim() }]).filter((c) => c.front && c.back) : [];
    if (!made.length) return;
    setFront(""); setBack(""); box.current?.focus(); // ready for the next one at once
    try { await db.flashcards.bulkPut(made.map((c) => newCard({ courseId, front: c.front, back: c.back }))); }
    catch { setFront((x) => x || front); setBack((x) => x || back); toast(t("cardAdd.failed"), 6000); return; }
    toast(t("study.cards.added", { count: made.length }));
  }
  /** Hides the selected words: {{c1::…}}, then c2, c3… */
  function hide() {
    const el = box.current; if (!el) return;
    const n = Math.max(0, ...[...el.value.matchAll(/\{\{c(\d+)::/g)].map((m) => Number(m[1]))) + 1;
    applyEdit(el, wrapEdit(el.value, el.selectionStart, el.selectionEnd, `{{c${n}::`, "}}"));
  }

  return (
    <Card className="space-y-2">
      <form data-testid="quick-add" onSubmit={(e) => void add(e)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.requestSubmit(); } }} className="space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Textarea ref={box} value={front} onChange={(e) => setFront(e.target.value)} rows={2} dir="auto" aria-label={t("study.cards.front")} placeholder={t("study.cards.frontPh", { ex: i18n.language === "he" ? "{{c1::תשובה}}" : "{{c1::answer}}", ...RAW })} />
          <Textarea value={back} onChange={(e) => setBack(e.target.value)} rows={2} dir="auto" aria-label={t("cardAdd.back")} placeholder={cloze ? t("cardAdd.clozeNote") : t("study.cards.backPh")} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!ready}><AppIcon n="plus" /> {t("study.cards.add")} <kbd className="hidden text-[10px] opacity-70 lg:inline">Ctrl+Enter</kbd></Button>
          <Button type="button" variant="subtle" onMouseDown={(e: React.MouseEvent) => e.preventDefault()} onClick={hide} title={t("cardAdd.clozeHint")}><AppIcon n="eyeOff" /> {t("cardAdd.cloze")}</Button>
          <Button type="button" variant="ghost" onClick={() => setOpen("paste")}><AppIcon n="clipboard" /> {t("cardAdd.paste")}</Button>
          <Button type="button" variant="ghost" onClick={() => setOpen("note")}><AppIcon n="notebook" /> {t("cardAdd.fromNote")}</Button>
        </div>
      </form>
      {open === "paste" && <PasteCards courseId={courseId} onClose={() => setOpen(null)} />}
      {open === "note" && <FromNote courseId={courseId} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function PasteCards({ courseId, onClose }: { courseId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(draft(courseId).paste);
  draft(courseId).paste = text;
  const found = useMemo(() => (text.trim() ? parseBatch(text) : []), [text]);
  const left = useMemo(() => (text.trim() ? unread(text) : []), [text]);
  const page = usePaged(found, 30);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!found.length) return;
    try { await db.flashcards.bulkPut(found.map((c) => newCard({ courseId, front: c.front, back: c.back }))); } catch { toast(t("cardAdd.failed"), 6000); return; }
    toast(t("study.cards.added", { count: found.length }));
    // Lines that could not be read stay in the box, to be fixed.
    draft(courseId).paste = left.join("\n");
    if (left.length) setText(left.join("\n")); else onClose();
  }
  return (
    <Modal wide onClose={onClose} title={<><AppIcon n="clipboard" /> {t("cardAdd.paste")}</>}>
      <form onSubmit={(e) => void save(e)} className="space-y-3">
        <p className="text-sm text-slate-600">{t("cardAdd.pasteHint")}</p>
        <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={7} dir="auto" aria-label={t("cardAdd.paste")} placeholder={t("cardAdd.pastePh", { ex: "{{c1::log n}}", ...RAW })} />
        {found.length > 0 && <ul aria-label={t("notes.mode.preview")} className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">
          {page.shown.map((c, i) => <li key={i} className="grid grid-cols-1 gap-x-3 gap-y-0.5 px-3 py-2 sm:grid-cols-2"><Markdown text={c.front} /><Markdown text={c.back} className="text-sm text-slate-600" /></li>)}
        </ul>}
        <ShowMore rest={page.rest} onMore={page.more} />
        {left.length > 0 && <p className="text-xs text-amber-800" role="status"><AppIcon n="alert" /> {t("cardAdd.unread", { count: left.length })}</p>}
        <Button type="submit" disabled={!found.length}><AppIcon n="plus" /> {t("study.cards.addMany", { count: found.length })}</Button>
      </form>
    </Modal>
  );
}

function FromNote({ courseId, onClose }: { courseId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const notes = useLiveQuery(async () => (await db.notes.where("courseId").equals(courseId).filter((n) => !n.deleted && !!n.body.trim()).toArray())
    .map((n) => ({ id: n.id, title: n.title, body: n.body, count: localCards(n.body, n.title).length, at: n.updatedAt })).sort((a, b) => Number(!!b.count) - Number(!!a.count) || b.at - a.at), [courseId]);
  const [pick, setPick] = useState<{ title: string; body: string }[] | null>(null);
  if (pick) return <NoteCards courseId={courseId} notes={pick} onClose={onClose} />;
  const rich = (notes ?? []).filter((n) => n.count);
  return (
    <Modal onClose={onClose} title={<><AppIcon n="notebook" /> {t("cardAdd.fromNote")}</>}>
      <p className="text-sm text-slate-600">{t("noteCards.hint")}</p>
      {notes && !notes.length && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">{t("cardAdd.noNotes")}</p>}
      {rich.length > 1 && <Button variant="subtle" onClick={() => setPick(rich)}><AppIcon n="layers" /> {t("cardAdd.allNotes", { count: rich.reduce((a, n) => a + n.count, 0) })}</Button>}
      <ul className="max-h-[50dvh] divide-y divide-slate-100 overflow-y-auto">
        {notes?.map((n) => <li key={n.id}><button type="button" onClick={() => setPick([n])} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start text-sm hover:bg-slate-50">
          <AppIcon n="file" /> <bdi className="min-w-0 flex-1 truncate">{n.title}</bdi><span className="shrink-0 text-xs text-slate-500">{t("tools.cardCount", { count: n.count })}</span></button></li>)}
      </ul>
    </Modal>
  );
}
