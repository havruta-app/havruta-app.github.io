/**
 * Going through cards, over the whole screen. "srs": each grade sets when the card comes back, and a card graded "again"
 * returns in this session. "cram" (exam tomorrow): until each card is known once; the long-term schedule is not changed.
 * Keyboard: space or Enter turns, 1–4 grade, E edits, Z takes the last one back, Esc leaves. On a phone, a swipe answers a turned card.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { noteHref } from "../../notes/tree";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import { courseName } from "../../courses/prefs";
import { sessionStats, type Answer } from "../../study/deck";
import { cramNext, cramQueue, studyDay, type Card as FlashCard, type Grade } from "../../study/srs";
import { intervals, review } from "../../flashcards/fsrs";
import { getPrefs, logAnswer, personalize, settingsOf } from "../../flashcards/store";
import { courseLook } from "../look";
import { Markdown } from "../Markdown";
import { useFocusTrap } from "../useFocusTrap";
import { Button } from "../ui";
import { CardImg } from "./CardImg";
import { AppIcon, type IconName } from "../ui/AppIcons";
import { Duo } from "../ui/Duo";
import { CardEditor } from "./CardEditor";
import { SourceRef, useCite } from "./cite";
import "./cards.css";

const GRADES: Grade[] = ["again", "hard", "good", "easy"];
interface Step { queue: FlashCard[]; done: number; before: FlashCard; log?: string }

export function StudyStage({ mode: startMode, queue: start, onDone }: { mode: "srs" | "cram"; queue: FlashCard[]; onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const plan = useRef(settingsOf({})), shown = useRef(Date.now()), answered = useRef(0);
  useEffect(() => { void getPrefs().then((p) => { plan.current = settingsOf(p); }); return () => { if (answered.current) void personalize(); }; }, []);
  const [mode, setMode] = useState(startMode);
  const [total, setTotal] = useState(start.length);
  const [queue, setQueue] = useState(start);
  const [done, setDone] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [turn, setTurn] = useState(0);
  const [past, setPast] = useState<Step[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [edit, setEdit] = useState(false);
  const busy = useRef(false), box = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null), end = useRef<HTMLHeadingElement>(null);
  const c = queue[0] as FlashCard | undefined, finished = !c, cram = mode === "cram";
  const cite = useCite(c?.courseId ?? "");
  const courses = useLiveQuery(() => db.courses.toArray(), []);
  const note = useLiveQuery(async () => { const n = c?.sourceNoteId ? await db.notes.get(c.sourceNoteId) : undefined; return n && !n.deleted ? n : undefined; }, [c?.sourceNoteId]);
  const course = courses?.find((x) => x.id === c?.courseId);
  useEffect(() => { shown.current = Date.now(); }, [turn]);
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); }, [opener]);
  // The new card takes the focus, so Space turns it and a screen reader reads it. Runs before the trap looks for a first button.
  useLayoutEffect(() => { (finished ? end : card).current?.focus({ preventScroll: true }); }, [turn, finished]);
  useFocusTrap(box, true, onDone);

  async function answer(g: Grade) {
    if (!c || !flipped || busy.current) return;
    busy.current = true;
    try {
      const again = g === "again";
      let next = c, log: string | undefined;
      if (!cram) { log = (await logAnswer(c, g, Date.now() - shown.current)).id; answered.current++; next = review(c, g, Date.now(), plan.current); await db.flashcards.put(next); }
      setPast((p) => [...p.slice(-19), { queue, done, before: c, log }]);
      setAnswers((a) => [...a, { id: c.id, grade: g, up: !cram && !again && next.interval > c.interval }]);
      setTurn((n) => n + 1); setFlipped(false);
      setQueue(cram ? cramNext(queue, !again) : again ? [...queue.slice(1), next] : queue.slice(1));
      if (!again) setDone((n) => n + 1);
    } finally { busy.current = false; }
  }
  async function back() {
    const p = past[past.length - 1];
    if (!p || busy.current) return;
    busy.current = true;
    try {
      if (p.log) await db.reviewLogs.delete(p.log);
      if (!cram) await db.flashcards.put({ ...p.before, updatedAt: Date.now() }); // the earlier schedule, as the newest edit so a sync keeps it
      setPast(past.slice(0, -1)); setAnswers((a) => a.slice(0, -1)); setTurn((n) => n + 1); setQueue(p.queue); setDone(p.done); setFlipped(true);
    } finally { busy.current = false; }
  }
  /** The new text goes into every copy the session keeps, so taking a grade back does not bring the old words back. */
  function edited(x: FlashCard) {
    const swap = (q: FlashCard) => (q.id === x.id ? { ...q, front: x.front, back: x.back, tags: x.tags } : q);
    setQueue((q) => q.map(swap)); setPast((p) => p.map((s) => ({ ...s, queue: s.queue.map(swap), before: swap(s.before) })));
  }
  function toCram(cards: FlashCard[]) { const q = cramQueue(cards, "all"); setMode("cram"); setQueue(q); setTotal(q.length); setDone(0); setPast([]); setAnswers([]); setFlipped(false); setTurn((n) => n + 1); }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const at = e.target as HTMLElement;
    if (!c || e.repeat || e.ctrlKey || e.metaKey || e.altKey || at.closest?.("input,textarea,select") || [...document.querySelectorAll('[aria-modal="true"]')].some((x) => x !== box.current)) return;
    if ((e.key === " " || e.key === "Enter") && !at.closest?.("button,a,[role=button]")) { e.preventDefault(); setFlipped((f) => !f); }
    else if (/^[1-4]$/.test(e.key) && flipped) { e.preventDefault(); if (!cram) void answer(GRADES[Number(e.key) - 1]); else if (e.key < "3") void answer(e.key === "1" ? "again" : "good"); }
    else if (e.code === "KeyZ" && past.length) { e.preventDefault(); void back(); }
    else if (e.code === "KeyE") { e.preventDefault(); setEdit(true); }
  };
  useEffect(() => { const on = (e: KeyboardEvent) => keys.current(e); addEventListener("keydown", on); return () => removeEventListener("keydown", on); }, []);

  // Swipe right = knew it, left = again, in both languages (the hint says so). Wide formulas scroll instead.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [dx, setDx] = useState(0);
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => { touch.current = flipped && e.touches.length === 1 && !(e.target as HTMLElement).closest(".overflow-x-auto,.katex-display") ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; },
    onTouchMove: (e: React.TouchEvent) => {
      const s = touch.current; if (!s) return;
      const x = e.touches[0].clientX - s.x, y = e.touches[0].clientY - s.y;
      if (Math.abs(y) > 24 && Math.abs(y) > Math.abs(x)) { touch.current = null; setDx(0); } else setDx(x);
    },
    onTouchEnd: () => { const go = touch.current ? dx : 0; touch.current = null; setDx(0); if (Math.abs(go) > 80) void answer(go > 0 ? "good" : "again"); },
    onTouchCancel: () => { touch.current = null; setDx(0); },
  };

  const days = useMemo(() => (c && !cram ? intervals(c, Date.now(), plan.current) : null), [c, cram, flipped]);
  const unit = (n: number, u: "day" | "month") => new Intl.NumberFormat(i18n.language === "he" ? "he-IL" : "en", { style: "unit", unit: u, unitDisplay: "long", maximumFractionDigits: n < 10 ? 1 : 0 }).format(n);
  const when = (g: Grade) => (g === "again" ? t("deck.thisRound") : days![g] === 1 ? t("study.cards.tomorrow") : days![g] < 31 ? unit(days![g], "day") : unit(Math.round(days![g] / 3.04) / 10, "month"));
  const hint = (k: ReactNode) => <kbd className="stage-key">{k}</kbd>;
  const tool = (n: IconName, label: string, onClick: () => void) => <button type="button" title={label} aria-label={label} onClick={onClick} className="grid h-11 w-11 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 md:h-10 md:w-10"><AppIcon n={n} /></button>;
  const left = t("study.cards.left", { left: queue.length, done }), topic = c?.tags?.[0];

  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label={t("deck.stage")} tabIndex={-1} data-stage={mode} className="stage" style={course && courseLook(course).vars}>
      {!c ? <SessionDone cram={cram} answers={answers} total={total} head={end} onDone={onDone} onMissed={async (ids) => toCram((await db.flashcards.bulkGet(ids)).filter((x): x is FlashCard => !!x))} /> : <>
        <header className="stage-top">
          {tool("x", t("study.cards.stop"), onDone)}
          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(done, total)} aria-label={left}><div className={`stage-bar ${cram ? "bg-amber-500" : "bg-brand-600"}`} style={{ width: `${Math.min(100, (done / total) * 100)}%` }} /></div>
          <span dir="ltr" className="shrink-0 text-sm font-semibold tabular-nums text-slate-700">{Math.min(done + 1, total)} / {total}</span>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${cram ? "pill-warn" : "pill-info"}`}><AppIcon n={cram ? "flame" : "layers"} /> {t(cram ? "deck.modeCram" : "deck.modeSrs")}</span>
        </header>
        <span className="sr-only" aria-live="polite">{left}</span>
        <div className="stage-mid">
          <div className="stage-col">
            <div className="flex min-h-11 items-center gap-1 text-sm text-slate-600">
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: "var(--course-accent)" }} />
                <span className="min-w-0 truncate"><bdi>{courseName(course)}</bdi>{topic && <> <span aria-hidden>›</span> <bdi>{topic}</bdi></>}</span>
                {note && <a data-source-note href={noteHref(note)} onClick={onDone} title={t("deck.openNote", { title: note.title })} className="act min-w-0 shrink-0"><AppIcon n="notebook" /> <bdi className="note-name truncate">{note.title || t("tools.untitled")}</bdi></a>}
              </span>
              {past.length > 0 && tool("undo", t("study.cards.undoGrade"), () => void back())}
              {tool("pencil", t("study.cards.edit"), () => setEdit(true))}
              {!cram && queue.length > 1 && tool("flame", `${t("study.cards.cram")}. ${t("study.cards.cramHint")}`, () => toCram(queue))}
            </div>
            <div {...swipe} style={dx ? { transform: `translateX(${dx * 0.6}px) rotate(${dx * 0.02}deg)` } : { transition: "transform .2s" }}>
              <div key={`${c.id}-${turn}`} className={`flip ${flipped ? "on" : ""}`}>
                <div ref={card} role="button" tabIndex={0} aria-label={t("study.cards.flip")} aria-pressed={flipped} onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button") && !getSelection()?.toString()) setFlipped(!flipped); }}
                  onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (!e.repeat) setFlipped(!flipped); } }} className="flip-in">
                  <div className="face" aria-hidden={flipped} inert={flipped}><CardImg c={c} on="front" /><Markdown text={c.front} className="face-text" /></div>
                  <div className="face" aria-hidden={!flipped} inert={!flipped}><p className="face-label">{t("deck.answer")}</p><CardImg c={c} on="back" /><Markdown text={c.back} className="face-text" />{c.source && <div className="text-xs text-slate-500"><SourceRef text={c.source} onOpen={cite.openRef} /></div>}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <footer className="stage-foot">
          <div className="stage-col">
            {!flipped ? <Button className="w-full stage-show" onClick={() => setFlipped(true)}>{t("deck.show")} {hint(t("deck.space"))}</Button>
              : <div role="group" aria-label={t("deck.rate")} className={`grid gap-2 ${cram ? "grid-cols-2" : "grid-cols-4"}`}>
                {(cram ? (["again", "good"] as const) : GRADES).map((g, i) => <button key={g} type="button" data-g={g} className="rate" onClick={() => void answer(g)}>
                  <span className="font-semibold">{t(cram ? (g === "again" ? "study.cards.cramAgain" : "study.cards.cramKnew") : `study.cards.grade.${g}`)} {hint(i + 1)}</span>
                  {!cram && <span data-when className="text-xs tabular-nums">{when(g)}</span>}
                </button>)}
              </div>}
            <p className="stage-hint">{t("deck.keys")}</p>
            <p className="stage-swipe">{flipped ? t("study.cards.swipe") : t("study.cards.tapToFlip")}</p>
          </div>
        </footer>
      </>}
      {edit && c && <CardEditor card={c} onClose={() => setEdit(false)} onSaved={edited} />}
      {cite.panel}
    </div>, document.body);
}

/** The end of a round: how it went, and one press back to what was forgotten. */
function SessionDone({ cram, answers, total, head, onDone, onMissed }: { cram: boolean; answers: Answer[]; total: number; head: React.RefObject<HTMLHeadingElement | null>; onDone: () => void; onMissed: (ids: string[]) => void }) {
  const { t, i18n } = useTranslation();
  const s = useMemo(() => sessionStats(answers), [answers]);
  const today = useLiveQuery(async () => new Set((await db.reviewLogs.where("at").aboveOrEqual(studyDay(Date.now())).toArray()).map((l) => l.cardId)).size, []);
  const pct = new Intl.NumberFormat(i18n.language === "he" ? "he-IL" : "en", { style: "percent" }).format(s.accuracy / 100);
  const stat = (n: number | undefined, label: string) => <li className="done-stat"><b className="tabular-nums">{n ?? "–"}</b><span>{label}</span></li>;
  return (
    <div className="stage-mid" data-session-done>
      <div className="stage-col done">
        <span className="done-pulse"><Duo mood="celebrate" size={84} /></span>
        <h2 ref={head} tabIndex={-1} className="text-xl font-extrabold text-slate-900">{t("deck.doneTitle")}</h2>
        <p role="status" className="text-sm text-slate-600">{t(cram ? "study.cards.cramDone" : "study.cards.srsDone", { count: total, tries: t("study.cards.tries", { count: s.tries }) })}</p>
        <p className="done-pct"><b className="tabular-nums">{pct}</b><span>{t("deck.accuracy")}</span></p>
        <ul className="done-stats">
          {stat(s.cards, t("deck.reviewed"))}
          {stat(cram ? s.firstTry : s.stronger, t(cram ? "deck.firstTry" : "deck.stronger"))}
          {stat(cram ? s.missed.length : today, t(cram ? "deck.missedCount" : "deck.today"))}
        </ul>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button onClick={onDone}><AppIcon n="check" /> {t("study.cards.back")}</Button>
          {s.missed.length > 0 && <Button variant="subtle" onClick={() => onMissed(s.missed)}><AppIcon n="refresh" /> {t("deck.missed")}</Button>}
        </div>
      </div>
    </div>
  );
}
