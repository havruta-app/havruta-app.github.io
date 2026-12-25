/**
 * The front door: what a new visitor sees first. A lazy chunk of its own (with landing.css),
 * so people who already use Havruta never download it. The look is described in DESIGN.md.
 */
import "./landing.css";
import { lazy, Suspense, useEffect, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { enterDemo } from "../demo/mode";
import { AppIcon, loadIcons } from "../components/ui/AppIcons";
import { watchSpotlight } from "../components/spotlight";
import { Stage } from "./Stage";
import { HeroMascotStage } from "./HeroMascotStage";

const Bento = lazy(() => import("./Bento"));
export type Way = "moodle" | "solo";
const PROOF = ["server", "aes", "open", "free"] as const;
const wait = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

export default function Landing({ onStart, started }: { onStart: (way?: Way) => void; started?: boolean }) {
  const { t } = useTranslation();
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
    <div className="l flex flex-col gap-24 pb-10 sm:gap-32">
      <div className="l-sky" aria-hidden><i /><i /><i /><div className="l-dots" /><div className="l-planet" /></div>
      <section className="l-hero">
        <div className="l-top">
        <div className="l-copy">
        <h1 className="l-h1 l-up"><span>{t("welcome.heroA")}</span><span className="l-spectrum">{t("welcome.heroB")}</span></h1>
        <p className="l-up mt-4 max-w-2xl text-balance text-base l-m sm:text-xl" style={wait(90)}>{t("welcome.subtitle")}</p>
        <div className="l-up l-acts mt-6 flex flex-col items-center gap-3 sm:flex-row" style={wait(170)}>{actions}</div>
        <ul className="l-up l-acts mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium l-m" style={wait(240)}>
          {PROOF.map((k) => <li key={k} className="flex items-center gap-1.5"><AppIcon n="check" className="l-c5" />{t(`welcome.proof.${k}`)}</li>)}
          {!started && <li><button type="button" onClick={() => onStart("solo")} className="min-h-9 font-semibold l-i underline l-u">{t("welcome.solo")}</button></li>}
        </ul>
        </div>
        <HeroMascotStage />
        </div>
        <Stage />
      </section>
      <Suspense fallback={<div className="min-h-screen" />}><Bento actions={actions} /></Suspense>
    </div>
  );
}
