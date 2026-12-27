/** Changing one card, from a list or in the middle of a review: both sides, a topic, and how it will look. */
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../../db/db";
import { hideWords } from "../../study/hideWords";
import { newCard, toCards, type Card } from "../../study/srs";
import { Markdown } from "../Markdown";
import { Modal } from "../Modal";
import { Button, Field, Input, Textarea } from "../ui";
import { CardImg } from "./CardImg";
import { AppIcon } from "../ui/AppIcons";
import { toast } from "../fx";

const topics = (s: string) => [...new Set(s.split(",").map((x) => x.trim().slice(0, 60)).filter(Boolean))].slice(0, 10);

export function CardEditor({ card, onClose, onSaved }: { card: Card; onClose: () => void; onSaved?: (c: Card) => void }) {
  const { t } = useTranslation();
  const [front, setFront] = useState(card.front), [back, setBack] = useState(card.back), [tags, setTags] = useState((card.tags ?? []).join(", "));
  const box = useRef<HTMLTextAreaElement>(null), busy = useRef(false);
  // Hidden words turn the text into a question; a second hidden part becomes a card of its own.
  const made = useMemo(() => toCards([{ front: front.trim(), back: back.trim() }]).filter((c) => c.front && c.back), [front, back]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!made.length || busy.current) return;
    busy.current = true;
    const change = { front: made[0].front, back: made[0].back, tags: topics(tags), updatedAt: Date.now() };
    try {
      await db.transaction("rw", db.flashcards, async () => {
        await db.flashcards.update(card.id, change);
        await db.flashcards.bulkPut(made.slice(1).map((c) => newCard({ courseId: card.courseId, front: c.front, back: c.back, source: card.source, sourceNoteId: card.sourceNoteId, tags: change.tags })));
      });
    } catch { busy.current = false; toast(t("cardAdd.failed"), 6000); return; }
    toast(t("common.saved"));
    onSaved?.({ ...card, ...change }); onClose();
  }

  return (
    <Modal wide onClose={onClose} title={<><AppIcon n="pencil" /> {t("study.cards.edit")}</>}>
      <form data-card-editor className="space-y-3" onSubmit={(e) => void save(e)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.requestSubmit(); } }}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Field label={t("study.cards.front")}><Textarea ref={box} autoFocus rows={3} dir="auto" value={front} onChange={(e) => setFront(e.target.value)} /></Field>
          <Field label={t("cardAdd.back")}><Textarea rows={3} dir="auto" value={back} onChange={(e) => setBack(e.target.value)} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="subtle" onMouseDown={(e: React.MouseEvent) => e.preventDefault()} onClick={() => box.current && hideWords(box.current)} title={t("cardAdd.clozeHint")}><AppIcon n="eyeOff" /> {t("cardAdd.cloze")}</Button>
          <Input value={tags} onChange={(e) => setTags(e.target.value)} dir="auto" aria-label={t("deck.topic")} placeholder={t("deck.topicPh")} className="min-w-40 flex-1" />
        </div>
        {made[0] && <div aria-label={t("notes.mode.preview")} role="group" className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200 sm:grid-cols-2">
          <div><CardImg c={card} on="front" /><Markdown text={made[0].front} /></div><div><CardImg c={card} on="back" /><Markdown text={made[0].back} className="text-slate-600" /></div>
        </div>}
        {made.length > 1 && <p className="text-xs text-slate-500">{t("deck.splits", { count: made.length - 1 })}</p>}
        <div className="flex gap-2"><Button type="submit" disabled={!made.length}><AppIcon n="check" /> {t("common.save")}</Button><Button type="button" variant="subtle" onClick={onClose}>{t("common.cancel")}</Button></div>
      </form>
    </Modal>
  );
}
