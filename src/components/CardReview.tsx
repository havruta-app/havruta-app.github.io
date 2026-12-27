/**
 * Going through cards. "srs": each grade sets when the card comes back, and a card graded "again" returns in this session.
 * "cram" (exam tomorrow): until each card is known once; the long-term schedule is not changed.
 * Keyboard: space or Enter turns, 1–4 grade, Z takes the last one back. On a phone, a swipe answers a turned card.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { cramNext, cramQueue, type Card as FlashCard, type Grade } from "../study/srs";
import { intervals, review } from "../flashcards/fsrs";
import { getPrefs, logAnswer, personalize, settingsOf } from "../flashcards/store";
import { Markdown } from "./Markdown";
import { Button, Card } from "./ui";
import { AppIcon } from "./ui/AppIcons";
import { Duo } from "./ui/Duo";

const GRADES: Grade[] = ["again", "hard", "good", "easy"];
interface Step { queue: FlashCard[]; done: number; before: FlashCard; log?: string }

export function CardReview({ mode: startMode, queue: start, onDone, source }: { mode: "srs" | "cram"; queue: FlashCard[]; onDone: () => void; source?: (text: string) => React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const plan = useRef(settingsOf({})), shown = useRef(Date.now()), answered = useRef(0);
  useEffect(() => { void getPrefs().then((p) => { plan.current = settingsOf(p); }); return () => { if (answered.current) void personalize(); }; }, []);
  const [mode, setMode] = useState(startMode);
  const [total, setTotal] = useState(start.length);
  const [queue, setQueue] = useState(start);
  const [done, setDone] = useState(0);
  const [tries, setTries] = useState(0);
  const [turn, setTurn] = useState(0);
  const [past, setPast] = useState<Step[]>([]);
  const [flipped, setFlipped] = useState(false);
  const busy = useRef(false);
  const c = queue[0], finished = !c;
  useEffect(() => { shown.current = Date.now(); }, [turn]);
  useEffect(() => { if (finished) void import("./fx").then((m) => m.confetti({ count: 70 })); }, [finished]);

  async function answer(g: Grade) {
    if (!c || !flipped || busy.current) return;
    busy.current = true;
    try {
      const again = g === "again";
      let next = c, log: string | undefined;
      if (mode === "srs") { log = (await logAnswer(c, g, Date.now() - shown.current)).id; answered.current++; next = review(c, g, Date.now(), plan.current); await db.flashcards.put(next); }
      setPast((p) => [...p.slice(-19), { queue, done, before: c, log }]);
      setTries((n) => n + 1); setTurn((n) => n + 1); setFlipped(false);
      setQueue(mode === "cram" ? cramNext(queue, !again) : again ? [...queue.slice(1), next] : queue.slice(1));
      if (!again) setDone((n) => n + 1);
    } finally { busy.current = false; }
  }
  async function back() {
    const p = past[past.length - 1];
    if (!p || busy.current) return;
    if (p.log) await db.reviewLogs.delete(p.log);
    if (mode === "srs") await db.flashcards.put({ ...p.before, updatedAt: Date.now() }); // the earlier schedule, as the newest edit so a sync keeps it
    setPast(past.slice(0, -1)); setTries((n) => n - 1); setTurn((n) => n + 1); setQueue(p.queue); setDone(p.done); setFlipped(true);
  }
  function toCram() { const q = cramQueue(queue, "all"); setMode("cram"); setQueue(q); setTotal(q.length); setDone(0); setPast([]); setFlipped(false); }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[aria-modal="true"]') || (e.target as HTMLElement).closest?.("input,textarea,select,[role=dialog]")) return;
    const onButton = (e.target as HTMLElement).closest?.("button,a,[role=button]");
    if ((e.key === " " || e.key === "Enter") && !onButton) { e.preventDefault(); setFlipped((f) => !f); }
    else if (/^[1-4]$/.test(e.key) && flipped) { e.preventDefault(); if (mode === "srs") void answer(GRADES[Number(e.key) - 1]); else if (e.key < "3") void answer(e.key === "1" ? "again" : "good"); }
    else if (e.code === "KeyZ" && past.length) { e.preventDefault(); void back(); }
  };
  useEffect(() => { const on = (e: KeyboardEvent) => keys.current(e); addEventListener("keydown", on); return () => removeEventListener("keydown", on); }, []);

  // Swipe right = knew it, left = again, in both languages (the hint says so). Wide formulas scroll instead.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [dx, setDx] = useState(0);
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => { touch.current = flipped && e.touches.length === 1 && !(e.target as HTMLElement).closest(".overflow-x-auto") ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; },
    onTouchMove: (e: React.TouchEvent) => {
      const s = touch.current; if (!s) return;
      const x = e.touches[0].clientX - s.x, y = e.touches[0].clientY - s.y;
      if (Math.abs(y) > 24 && Math.abs(y) > Math.abs(x)) { touch.current = null; setDx(0); } else setDx(x);
    },
    onTouchEnd: () => { const go = touch.current ? dx : 0; touch.current = null; setDx(0); if (Math.abs(go) > 80) void answer(go > 0 ? "good" : "again"); },
    onTouchCancel: () => { touch.current = null; setDx(0); },
  };

  if (!c) return (
    <Card className="space-y-3 text-center">
      <Duo mood="celebrate" size={72} />
      <p className="font-semibold" role="status">{t(mode === "cram" ? "study.cards.cramDone" : "study.cards.srsDone", { count: total, tries: t("study.cards.tries", { count: tries }) })}</p>
      <Button onClick={onDone}>{t("study.cards.back")}</Button>
    </Card>
  );
  const cram = mode === "cram", face = `flex min-h-48 flex-col items-center justify-center rounded-2xl border bg-white p-5 text-center shadow-sm ${cram ? "border-amber-200" : "border-slate-200"}`;
  const edge = { borderTop: "4px solid var(--course-accent, var(--color-slate-200))" };
  const days = cram ? null : intervals(c, Date.now(), plan.current);
  const unit = (n: number, u: "day" | "month") => new Intl.NumberFormat(i18n.language === "he" ? "he-IL" : "en", { style: "unit", unit: u, unitDisplay: "short", maximumFractionDigits: n < 10 ? 1 : 0 }).format(n);
  const when = (g: Grade) => (g === "again" ? t("study.cards.soon") : days![g] === 1 ? t("study.cards.tomorrow") : days![g] < 31 ? unit(days![g], "day") : unit(days![g] / 30.4, "month"));
  const key = (n: number) => <kbd className="hidden text-[11px] opacity-60 lg:inline">{n}</kbd>;
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
        <span aria-live="polite" className="min-w-0 flex-1 tabular-nums">{cram && <AppIcon n="flame" />} {t("study.cards.left", { left: queue.length, done })}</span>
        {past.length > 0 && <button type="button" className="min-h-9 rounded-lg px-2 hover:bg-slate-100" onClick={() => void back()}><AppIcon n="undo" /> {t("study.cards.undoGrade")}</button>}
        {!cram && queue.length > 1 && <button type="button" className="min-h-9 rounded-lg px-2 hover:bg-slate-100" title={t("study.cards.cramHint")} onClick={toCram}><AppIcon n="flame" /> {t("study.cards.cram")}</button>}
        <button type="button" className="min-h-9 rounded-lg px-2 hover:bg-slate-100" onClick={onDone}>{t("study.cards.stop")}</button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(done, total)} aria-label={t("study.cards.left", { left: queue.length, done })}><div className={`h-full transition-all ${cram ? "bg-amber-500" : "bg-brand-600"}`} style={{ width: `${Math.min(100, (done / total) * 100)}%` }} /></div>
      <div {...swipe} style={dx ? { transform: `translateX(${dx * 0.6}px) rotate(${dx * 0.02}deg)` } : { transition: "transform .2s" }}>
        <div key={`${c.id}-${turn}`} className={`flip ${flipped ? "on" : ""}`}>
          <div role="button" tabIndex={0} aria-label={t("study.cards.flip")} aria-pressed={flipped} onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) setFlipped(!flipped); }}
            onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setFlipped(!flipped); } }} className="flip-in cursor-pointer rounded-2xl">
            <div className={face} style={edge} aria-hidden={flipped}><Markdown text={c.front} className="text-base" /><p className="mt-3 text-xs text-slate-500">{t("study.cards.tapToFlip")}</p></div>
            <div className={`${face} bg-brand-50`} style={edge} aria-hidden={!flipped}><Markdown text={c.back} className="text-base" />{c.source && source && <div className="mt-2 text-xs text-slate-500">{source(c.source)}</div>}</div>
          </div>
        </div>
      </div>
      {/* The row keeps its place before the turn, so nothing jumps under the finger. */}
      <div className={`grid gap-2 ${cram ? "grid-cols-2" : "grid-cols-4"} ${flipped ? "" : "invisible"}`}>
        {cram ? <>
          <Button variant="subtle" className="min-h-11" onClick={() => void answer("again")}><AppIcon n="refresh" /> {t("study.cards.cramAgain")} {key(1)}</Button>
          <Button className="min-h-11" onClick={() => void answer("good")}><AppIcon n="check" /> {t("study.cards.cramKnew")} {key(2)}</Button>
        </> : GRADES.map((g, i) => <Button key={g} className="min-h-11 !px-1" style={{ flexDirection: "column", gap: 0 }} variant={g === "good" ? "primary" : "subtle"} onClick={() => void answer(g)}><span>{t(`study.cards.grade.${g}`)} {key(i + 1)}</span><span data-when className="text-[11px] opacity-60">{when(g)}</span></Button>)}
      </div>
      <p className="hidden text-center text-[11px] text-slate-500 lg:block">{t("study.cards.keys")}</p>
      <p className={`text-center text-[11px] text-slate-500 lg:hidden ${flipped ? "" : "invisible"}`}>{t("study.cards.swipe")}</p>
    </Card>
  );
}
