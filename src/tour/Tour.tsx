/**
 * Guided tour: dims the screen, lights up one part of the app at a time, and explains it in a card
 * with an arrow. Moves between pages by itself. Keys: arrows (in reading order), Enter, Esc.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { stepsFor, placeCard, topicsOf } from "./steps";
import { tourFinished, tourLeadsTo } from "./state";
import { isDemo, resetDemo } from "../demo/mode";
import { LANGUAGES, setLanguage } from "../i18n";
import { askToComputer, onPhone } from "../lib/phone";
import { db } from "../db/db";
import { AppIcon } from "../components/ui/AppIcons";

interface Rect { top: number; bottom: number; left: number; width: number; height: number }
const PAD = 8;

export default function Tour({ onClose }: { onClose: () => void }) {
  const [has, setHas] = useState<boolean | null>(null);
  useEffect(() => { void db.courses.count().then((n) => setHas(n > 0), () => setHas(false)); }, []);
  return has === null ? null : <Stops steps={stepsFor(has, isDemo())} onClose={onClose} />;
}

function Stops({ steps, onClose }: { steps: ReturnType<typeof stepsFor>; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language === "he";
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  const card = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(220);
  const step = steps[i];
  const last = i === steps.length - 1;
  const topics = topicsOf(steps), at = topics.findIndex((x) => x.id === step.topic), topic = topics[at];
  const leave = topic && i < topic.start + topic.count - 1 ? topic.start + topic.count : null; // where "next topic" goes

  /** At the start of the demo nothing was touched yet, so its sample data starts over in that language too. */
  const toLanguage = async (code: string) => { await setLanguage(code); if (isDemo() && i === 0) await resetDemo(); };
  const finish = () => { const to = tourLeadsTo(); tourFinished(); onClose(); if (to) location.hash = to; };

  // Go to the step's page, then wait for its target to appear and bring it into view.
  useEffect(() => {
    let live = true, el: Element | null = null;
    const find = () => [...document.querySelectorAll(`[data-tour="${step.target}"]`)].find((e) => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).position === "fixed") ?? null;
    setReady(false); setRect(null);
    void (async () => {
      const r = typeof step.route === "function" ? await step.route() : step.route;
      if (!live) return;
      const moved = !!r && location.hash !== r;
      if (moved) location.hash = r;
      if (step.target) {
        for (let n = 0; n < (moved ? 30 : 10) && live; n++) {
          el = find();
          if (el) break;
          await new Promise((res) => setTimeout(res, 100));
        }
        if (el && live) {
          el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          await new Promise((res) => setTimeout(res, 380));
        }
      }
      if (!live) return;
      measure(el);
      setReady(true);
    })();
    const measureAgain = () => { measure(el); setSize({ w: innerWidth, h: innerHeight }); };
    // The page may still be filling in: follow the target when it moves or grows.
    const follow = setInterval(() => { if (!live || !el) return; if (!el.isConnected) el = find() ?? el; if (el.isConnected) measure(el); }, 400);
    addEventListener("resize", measureAgain);
    addEventListener("scroll", measureAgain, true);
    return () => { live = false; clearInterval(follow); removeEventListener("resize", measureAgain); removeEventListener("scroll", measureAgain, true); };
    function measure(e: Element | null) {
      if (!e) return setRect(null);
      const b = e.getBoundingClientRect();
      const n = { top: b.top - PAD, bottom: b.bottom + PAD, left: b.left - PAD, width: b.width + PAD * 2, height: b.height + PAD * 2 };
      setRect((o) => (o && (Object.keys(n) as (keyof Rect)[]).every((k) => Math.abs(o[k] - n[k]) < 1) ? o : n));
    }
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { if (card.current) setCardH(card.current.offsetHeight); }, [i, ready, size.w, rtl]);
  useEffect(() => { if (ready) card.current?.querySelector<HTMLButtonElement>("[data-primary]")?.focus(); }, [ready, i]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); finish(); }
      const fwd = rtl ? "ArrowLeft" : "ArrowRight", back = rtl ? "ArrowRight" : "ArrowLeft";
      if (e.key === fwd) { e.preventDefault(); if (last) finish(); else setI((x) => x + 1); }
      if (e.key === back && i > 0) { e.preventDefault(); setI((x) => x - 1); }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const cardW = Math.min(352, size.w - 24);
  const phone = size.w < 640;
  const pos = rect && !phone ? placeCard(rect, size.w, size.h, cardW, cardH) : null;
  const style: React.CSSProperties = pos
    ? { top: pos.top, left: pos.left, width: cardW }
    : phone ? { left: 12, right: 12, ...(rect && rect.top > size.h / 2 ? { top: "calc(12px + env(safe-area-inset-top))" } : { bottom: "calc(12px + env(safe-area-inset-bottom))" }) }
    : { top: "50%", left: "50%", width: cardW, transform: "translate(-50%, -50%)" };

  return createPortal(
    <div className="fixed inset-0 z-[70] print:hidden" aria-live="polite">
      {/* The dimmed screen with a lit window around the target. */}
      {rect ? (
        <div aria-hidden data-tour-light className="pointer-events-none fixed rounded-2xl ring-2 ring-white/70 transition-all duration-300"
          style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height, boxShadow: "0 0 0 200vmax rgba(15, 23, 42, 0.55)" }} />
      ) : <div aria-hidden className="fixed inset-0" style={{ background: "rgba(15, 23, 42, 0.55)" }} />}
      <div className="fixed inset-0" onClick={(e) => e.stopPropagation()} />
      <div ref={card} role="dialog" aria-modal="true" aria-labelledby="tour-title" data-tour-step={`${i + 1}/${steps.length}`} dir={rtl ? "rtl" : "ltr"}
        className={`fixed rounded-2xl bg-white p-5 shadow-xl ring-1 ring-slate-200 transition-opacity duration-200 ${ready ? "opacity-100" : "opacity-0"}`} style={style}>
        {pos && (pos.side === "below" || pos.side === "above") && <span aria-hidden className="absolute h-0 w-0"
          style={{ left: pos.arrow - 9, borderLeft: "9px solid transparent", borderRight: "9px solid transparent", ...(pos.side === "below" ? { top: -9, borderBottom: "9px solid var(--color-white)" } : { bottom: -9, borderTop: "9px solid var(--color-white)" }) }} />}
        <div className="mb-1 flex min-h-8 items-center gap-2">
          <p className="min-w-0 flex-1 text-xs font-semibold text-brand-700">{topic && t(`tour.topic.${topic.id}`)}</p>
          {LANGUAGES.filter((l) => l.code !== i18n.language).map((l) => (
            <button key={l.code} type="button" lang={l.code} data-tour-lang onClick={() => void toLanguage(l.code)} className="min-h-8 shrink-0 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"><AppIcon n="globe" /> {l.label}</button>
          ))}
        </div>
        <div className="mb-1 flex items-center gap-2">
          <span aria-hidden className="text-2xl"><AppIcon n={step.icon} /></span>
          <h2 id="tour-title" className="min-w-0 flex-1 font-bold text-slate-900">{t(`tour.${step.id}.title`)}</h2>
          {topic && <span className="shrink-0 text-xs text-slate-500" dir="ltr">{i - topic.start + 1}/{topic.count}</span>}
        </div>
        <p className="text-sm leading-relaxed text-slate-600">{t(`tour.${step.id}.body`)}</p>
        <div className="mt-3 flex gap-1" aria-hidden>
          {topics.map((x) => <span key={x.id} className="h-1 flex-1 overflow-hidden rounded-full bg-slate-200"><span className="block h-full rounded-full bg-brand-600" style={{ width: `${Math.max(0, Math.min(1, (i - x.start + 1) / x.count)) * 100}%` }} /></span>)}
        </div>
        {i === 0 && (
          <div className="mt-3">
            <p className="mb-1.5 text-xs text-slate-500">{t("tour.pick")}</p>
            <div className="flex flex-wrap gap-1.5">
              {topics.map((x) => <button key={x.id} type="button" onClick={() => setI(x.start)} className="min-h-9 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">{t(`tour.topic.${x.id}`)}</button>)}
            </div>
          </div>
        )}
        {last && isDemo() && onPhone() && (
          <button type="button" onClick={() => { finish(); askToComputer(); }} className="mt-3 min-h-11 w-full rounded-lg bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800"><AppIcon n="send" /> {t("toComputer.open")}</button>
        )}
        <div className="mt-4 flex items-center gap-2">
          {!last && <button type="button" onClick={finish} className="min-h-10 rounded-lg px-1.5 text-sm text-slate-500 hover:text-slate-800">{t("tour.skip")}</button>}
          {leave != null && <button type="button" onClick={() => setI(leave)} className="min-h-10 rounded-lg px-1.5 text-sm font-medium text-brand-700 hover:underline">{t("tour.nextTopic")}</button>}
          <span className="ms-auto flex gap-2">
            {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">{t("tour.back")}</button>}
            <button type="button" data-primary onClick={() => (last ? finish() : setI(i + 1))} className="min-h-10 rounded-lg bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800">
              {last ? t("tour.finish") : t("tour.next")}
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
