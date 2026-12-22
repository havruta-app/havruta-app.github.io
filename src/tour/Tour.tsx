/**
 * Guided tour: dims the screen, lights up one part of the app at a time, and explains it in a card
 * with an arrow. Moves between pages by itself. Keys: arrows (in reading order), Enter, Esc.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { stepsFor, placeCard } from "./steps";
import { tourFinished } from "./state";
import { isDemo } from "../demo/mode";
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

  const finish = () => { tourFinished(); onClose(); };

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

  useLayoutEffect(() => { if (card.current) setCardH(card.current.offsetHeight); }, [i, ready, size.w]);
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
      ) : <div aria-hidden className="fixed inset-0 bg-slate-900/55 transition-opacity" />}
      <div className="fixed inset-0" onClick={(e) => e.stopPropagation()} />
      <div ref={card} role="dialog" aria-modal="true" aria-labelledby="tour-title" dir={rtl ? "rtl" : "ltr"}
        className={`fixed rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-slate-200 transition-opacity duration-200 ${ready ? "opacity-100" : "opacity-0"}`} style={style}>
        {pos && (pos.side === "below" || pos.side === "above") && <span aria-hidden className="absolute h-0 w-0"
          style={{ left: pos.arrow - 9, borderLeft: "9px solid transparent", borderRight: "9px solid transparent", ...(pos.side === "below" ? { top: -9, borderBottom: "9px solid white" } : { bottom: -9, borderTop: "9px solid white" }) }} />}
        <div className="mb-1 flex items-center gap-2">
          <span aria-hidden className="text-2xl"><AppIcon n={step.icon} /></span>
          <h2 id="tour-title" className="min-w-0 flex-1 font-bold text-slate-900">{t(`tour.${step.id}.title`)}</h2>
          <span className="shrink-0 text-xs text-slate-500">{t("tour.counter", { n: i + 1, total: steps.length })}</span>
        </div>
        <p className="text-sm leading-relaxed text-slate-600">{t(`tour.${step.id}.body`)}</p>
        <div className="mt-3 flex gap-1" aria-hidden>
          {steps.map((s, n) => <span key={s.id} className={`h-1 flex-1 rounded-full ${n <= i ? "bg-brand-600" : "bg-slate-200"}`} />)}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {!last && <button type="button" onClick={finish} className="min-h-10 rounded-lg px-2 text-sm text-slate-500 hover:text-slate-800">{t("tour.skip")}</button>}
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
