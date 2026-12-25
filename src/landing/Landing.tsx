/**
 * The front door: what a new visitor sees first. A lazy chunk of its own (with landing.css),
 * so people who already use Havruta never download it. The look is described in DESIGN.md.
 */
import { useAllTexts } from "../i18n";
import "./landing.css";
import { lazy, Suspense, useEffect, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { enterDemo } from "../demo/mode";
import { AppIcon, loadIcons } from "../components/ui/AppIcons";
import { reducedMotion } from "../components/fx";
import { watchSpotlight } from "../components/spotlight";
import { whenIdle } from "./idle";
import { HeroMascotStage } from "./HeroMascotStage";
import { pickOnMap } from "../moodle/institutions";

const Bento = lazy(() => import("./Bento"));
export type Way = "moodle" | "solo";
const PROOF = ["server", "aes", "open", "free"] as const;
const wait = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** With a mouse, the two main buttons lean towards it. */
function magnet() {
  if (reducedMotion() || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  const move = (e: PointerEvent) => document.querySelectorAll<HTMLElement>(".l-btn").forEach((b) => {
    const r = b.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2, near = Math.abs(x) < r.width / 2 + 40 && Math.abs(y) < r.height / 2 + 40;
    b.style.translate = near ? `${(x * 0.07).toFixed(1)}px ${(y * 0.16).toFixed(1)}px` : "";
  });
  addEventListener("pointermove", move, { passive: true });
  return () => removeEventListener("pointermove", move);
}

export default function Landing({ onStart, started }: { onStart: (way?: Way) => void; started?: boolean }) {
  const { t } = useTranslation();
  useEffect(magnet, []);
  // Everything below the fold is built once the first screen stands.
  const [idle, setBelow] = useState(false), texts = useAllTexts(), below = idle && texts;
  useEffect(() => whenIdle(() => setBelow(true)), []);
  useEffect(() => { const d = document.documentElement.dataset; d.landing = "1"; watchSpotlight(); void loadIcons(); return () => { delete d.landing; }; }, []);
  const actions = started ? (
    <button type="button" onClick={() => onStart()} className="l-btn l-gold">{t("welcome.back")}</button>
  ) : (
    <>
      <button type="button" onClick={enterDemo} className="l-btn l-gold"><AppIcon n="play" /> {t("demo.try")}</button>
      <button type="button" onClick={() => onStart("moodle")} className="l-btn l-ghost"><AppIcon n="cap" /> {t("welcome.cta")}</button>
    </>
  );
  return (
    <div className="l flex flex-col gap-16 pb-10 sm:gap-24">
      <div className="l-sky" aria-hidden><i /><i /><i /><div className="l-dots" /></div>
      <section className="l-hero">
        <h1 className="l-h1 l-up"><span>{t("welcome.heroA")}</span><span className="l-spectrum l-shimmer">{t("welcome.heroB")}</span></h1>
        <HeroMascotStage />
        <div className="l-up l-acts" style={wait(120)}>{actions}</div>
        <p className="l-up l-sub l-m" style={wait(200)}>{t("welcome.subtitle")}</p>
        <ul className="l-up l-proof l-m" style={wait(260)}>
          {PROOF.map((k) => <li key={k} className="flex items-center gap-1.5"><AppIcon n="check" className="l-c5" />{t(`welcome.proof.${k}`)}</li>)}
          {!started && <li><button type="button" onClick={() => onStart("solo")} className="min-h-9 font-semibold l-i underline l-u">{t("welcome.solo")}</button></li>}
        </ul>
      </section>
      {!below ? <div className="min-h-screen" /> : <Suspense fallback={<div className="min-h-screen" />}><Bento actions={actions} onPick={started ? undefined : (id) => { pickOnMap(id); onStart("moodle"); }} /></Suspense>}
    </div>
  );
}
