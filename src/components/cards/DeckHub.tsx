/** The decks screen (#/cards): one card per course with how well it is known, what is due today and one press to start. */
import { Suspense, lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Course } from "../../db/db";
import { mastery } from "../../study/deck";
import { cramQueue, isDue, studyDay, type Card as FlashCard, type CramFilter } from "../../study/srs";
import { CardAdd } from "../CardAdd";
import { ColorButton, colorTarget } from "../CourseColor";
import { CourseAvatar, courseLook } from "../look";
import { Markdown } from "../Markdown";
import { Modal } from "../Modal";
import { MoreMenu } from "../MoreMenu";
import { ShowMore, usePaged } from "../ShowMore";
import { Button, Card } from "../ui";
import { CardImg } from "./CardImg";
import { AppIcon } from "../ui/AppIcons";
import { CardEditor } from "./CardEditor";
import { exportAnki, useAnkiImport } from "./anki";
import "./cards.css";

const load = () => import("./StudyStage");
const StudyStage = lazy(() => load().then((m) => ({ default: m.StudyStage })));
type Session = { mode: "srs" | "cram"; queue: FlashCard[] };
const Stage = ({ s, onDone }: { s: Session | null; onDone: () => void }) => s && <Suspense fallback={null}><StudyStage mode={s.mode} queue={s.queue} onDone={onDone} /></Suspense>;
const dueOf = (cards: FlashCard[]) => cards.filter((c) => isDue(c)).sort((a, b) => a.due - b.due);

function Ring({ value }: { value: number }) {
  const { t } = useTranslation();
  const R = 21, len = 2 * Math.PI * R;
  return (
    <svg viewBox="0 0 48 48" className="deck-ring" role="img" aria-label={t("deck.mastery", { p: value })}>
      <title>{t("deck.masteryHint")}</title>
      <circle cx="24" cy="24" r={R} />{value > 0 && <circle cx="24" cy="24" r={R} strokeDasharray={len} strokeDashoffset={len * (1 - value / 100)} />}
      <text x="24" y="24" className="tabular-nums" direction="ltr">{value}%</text>
    </svg>
  );
}

/** Everything due in the chosen courses, in one round. */
export function DeckSummary({ cards }: { cards: FlashCard[] }) {
  const { t } = useTranslation();
  const [session, setSession] = useState<Session | null>(null);
  const today = useLiveQuery(async () => new Set((await db.reviewLogs.where("at").aboveOrEqual(studyDay(Date.now())).toArray()).map((l) => l.cardId)).size, []);
  const due = dueOf(cards);
  return (
    <Card className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div data-due-today className="flex min-w-0 flex-1 items-center gap-3">
        <span className="hero-n tabular-nums">{due.length}</span>
        <span className="min-w-0"><span className="block font-semibold text-slate-800">{t(due.length ? "deck.dueToday" : "deck.allClear")}</span>
          <span className="block text-xs text-slate-500 tabular-nums">{t("deck.summary", { p: mastery(cards), n: today ?? 0 })}</span></span>
      </div>
      {due.length > 0 && <Button className="w-full sm:w-auto" onPointerEnter={() => void load()} onClick={() => setSession({ mode: "srs", queue: due })}><AppIcon n="play" /> {t("deck.startAll")}</Button>}
      <Stage s={session} onDone={() => setSession(null)} />
    </Card>
  );
}

export function DeckTile({ course, name, cards, where }: { course: Course; name: string; cards: FlashCard[]; where: string }) {
  const { t } = useTranslation();
  const [session, setSession] = useState<Session | null>(null);
  const [open, setOpen] = useState<"add" | "cram" | null>(null);
  const anki = useAnkiImport();
  const due = dueOf(cards), href = `#/course/${encodeURIComponent(course.id)}?tab=study&view=cards`;
  return (
    <div data-tool-course className="relative" style={courseLook(course).vars}>
      <article className="card deck" aria-label={name}>
        <div className="flex items-center gap-3">
          <CourseAvatar course={course} size={40} />
          <a href={href} className="min-w-0 flex-1 rounded-lg">
            <span className="block break-words font-semibold text-slate-800">{name}</span>
            <span className="block text-xs text-slate-500">{t("tools.cardCount", { count: cards.length })}{where && ` · ${where}`}</span>
          </a>
          {cards.length > 0 && <Ring value={mastery(cards)} />}
        </div>
        <div className="flex min-h-9 items-center gap-2">
          {due.length > 0 ? <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-amber-800 ring-1 ring-amber-200">{t("deck.dueBadge", { count: due.length })}</span>
            : <span className="min-w-0 text-xs text-slate-500">{t(cards.length ? "deck.nothingDue" : "deck.empty")}</span>}
          <ColorButton target={colorTarget(course)} className="ms-auto" />
        </div>
        <div className="deck-foot">
          {due.length > 0 ? <Button onPointerEnter={() => void load()} onClick={() => setSession({ mode: "srs", queue: due })}><AppIcon n="play" /> {t("deck.start")}</Button>
            : cards.length > 0 ? <Button variant="subtle" onClick={() => setOpen("cram")}><AppIcon n="flame" /> {t("study.cards.cram")}</Button>
              : <Button variant="subtle" onClick={() => setOpen("add")}><AppIcon n="plus" /> {t("deck.add")}</Button>}
          {due.length > 0 && <button type="button" onClick={() => setOpen("cram")} title={t("study.cards.cram")} aria-label={t("study.cards.cram")} className="grid h-11 w-11 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 md:h-10 md:w-10"><AppIcon n="flame" /></button>}
          <MoreMenu icon label={t("deck.more", { name })} items={[
            { icon: "plus", label: t("deck.add"), onClick: () => setOpen("add") },
            { icon: "layers", label: t("study.cards.all"), href },
            { icon: "download", label: t("study.cards.import"), onClick: () => anki.open(course.id) },
            ...(cards.length ? [{ icon: "upload" as const, label: t("study.cards.anki"), onClick: () => exportAnki(cards) }] : []),
          ]} />
        </div>
      </article>
      {anki.ui}
      {open === "add" && <Modal wide onClose={() => setOpen(null)} title={<><AppIcon n="plus" /> {t("deck.addTo", { name })}</>}><CardAdd courseId={course.id} plain /></Modal>}
      {open === "cram" && <CramPick cards={cards} onClose={() => setOpen(null)} onStart={(queue) => { setOpen(null); setSession({ mode: "cram", queue }); }} />}
      <Stage s={session} onDone={() => setSession(null)} />
    </div>
  );
}

function CramPick({ cards, onClose, onStart }: { cards: FlashCard[]; onClose: () => void; onStart: (q: FlashCard[]) => void }) {
  const { t } = useTranslation();
  const size = (f: CramFilter) => cramQueue(cards, f).length;
  return (
    <Modal onClose={onClose} title={<><AppIcon n="flame" /> {t("study.cards.cram")}</>}>
      <p className="text-sm text-slate-600">{t("deck.cramHow")}</p>
      <div role="group" aria-label={t("study.cards.cramWhich")} className="grid gap-2">
        {(["all", "marked", "hard"] as const).map((f) => { const n = size(f); return <Button key={f} variant={f === "all" ? "primary" : "subtle"} disabled={!n} onClick={() => onStart(cramQueue(cards, f))}>{t(`study.cards.cramFilter.${f}`)} <span className="tabular-nums opacity-70">({n})</span></Button>; })}
      </div>
    </Modal>
  );
}

/** Cards that match the search, across decks: read, or fix on the spot. */
export function FoundCards({ cards, nameOf }: { cards: FlashCard[]; nameOf: (courseId: string) => string }) {
  const { t } = useTranslation();
  const [edit, setEdit] = useState<FlashCard | null>(null);
  const page = usePaged(cards, 20, "found");
  return (
    <Card className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-700">{t("deck.found", { count: cards.length })}</h2>
      <ul data-found-cards className="divide-y divide-slate-100">
        {page.shown.map((c) => (
          <li key={c.id} className="flex items-start gap-2 py-2 text-sm">
            <div className="min-w-0 flex-1"><CardImg c={c} on="front" small /><Markdown text={c.front} /><CardImg c={c} on="back" small /><Markdown text={c.back} className="text-xs text-slate-500" /><p className="mt-1 text-xs text-slate-500">{[nameOf(c.courseId), c.tags?.[0]].filter(Boolean).join(" › ")}</p></div>
            <button type="button" onClick={() => setEdit(c)} aria-label={t("study.cards.edit")} title={t("study.cards.edit")} className="grid h-11 w-11 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 md:h-10 md:w-10"><AppIcon n="pencil" /></button>
          </li>
        ))}
      </ul>
      <ShowMore rest={page.rest} onMore={page.more} />
      {edit && <CardEditor card={edit} onClose={() => setEdit(null)} />}
    </Card>
  );
}
