/** What leads to this note: other notes, and flashcards made from it. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import { Markdown } from "../Markdown";
import { AppIcon } from "../ui/AppIcons";
import { CardEditor } from "../cards/CardEditor";
import type { Card } from "../../study/srs";

export function Linked({ id, title, links, nameOf, onOpen }: { id: string; title: string; links: { id: string; title: string; courseId: string }[]; nameOf: (courseId: string) => string; onOpen: (n: { id: string; courseId: string }) => void }) {
  const { t } = useTranslation();
  const cards = useLiveQuery(() => db.flashcards.filter((c) => c.sourceNoteId === id).toArray() as Promise<Card[]>, [id]) ?? [];
  const [edit, setEdit] = useState<Card | null>(null), [shown, setShown] = useState(8);
  return (
    <details className="nt-links" data-linked open>
      <summary><AppIcon n="reply" /> <b>{t("notes.connections")}</b> <span>{[t("notes.linkCount", { count: links.length }), t("notes.cardCount", { count: cards.length })].join(" · ")}</span></summary>
      {links.length ? <ul className="nt-chips" aria-label={t("notes.backlinks")}>{links.map((n) => <li key={n.id}><button type="button" onClick={() => onOpen(n)}><AppIcon n="file" /> <bdi>{n.title}</bdi>{nameOf(n.courseId) && <small>{nameOf(n.courseId)}</small>}</button></li>)}</ul>
        : <p>{t("notes.noBacklinks", { title })}</p>}
      {cards.length > 0 ? <ul className="nt-cards" aria-label={t("notes.cardsHere")}>{cards.slice(0, shown).map((c) => <li key={c.id}><div className="min-w-0 flex-1"><Markdown text={c.front} /></div><button type="button" onClick={() => setEdit(c)} aria-label={t("study.cards.edit")} title={t("study.cards.edit")}><AppIcon n="pencil" /></button></li>)}</ul> : <p>{t("notes.noCards")}</p>}
      {cards.length > shown && <button type="button" onClick={() => setShown(shown + 50)} className="act">{t("noteCards.more", { count: cards.length - shown })}</button>}
      {edit && <CardEditor card={edit} onClose={() => setEdit(null)} />}
    </details>
  );
}
