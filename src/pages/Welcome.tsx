import { lazy, Suspense, useEffect } from "react";
import { grad } from "../components/ui/palette";
import { enterDemo } from "../demo/mode";
import { useTranslation } from "react-i18next";
import { AnimatedLogo, HeroBackdrop, RotatingWord } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";

const WelcomeMore = lazy(() => import("./WelcomeMore"));

/** First thing a new visitor sees: what Havruta is, why it is private, and one way in. */
export function Welcome({ onStart, started }: { onStart: () => void; started?: boolean }) {
  useEffect(() => { const d = document.documentElement.dataset; d.landing = "1"; return () => { delete d.landing; }; }, []);
  const { t } = useTranslation();
  const words = t("welcome.heroWords", { returnObjects: true }) as string[];
  const cta = (
    <button onClick={onStart} className="shine rounded-full bg-brand-700 px-7 py-3.5 text-base font-semibold text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-brand-800 active:scale-95">
      {started ? t("welcome.back") : t("welcome.cta")} <span aria-hidden className="ltr:hidden">←</span><span aria-hidden className="rtl:hidden">→</span>
    </button>
  );
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-16 pb-6">
      <section className="relative isolate pt-8 pb-4 text-center">
        <HeroBackdrop />
        <div className="mx-auto mb-5 w-fit animate-pop">
          <AnimatedLogo size={76} className="animate-float rounded-2xl shadow-xl" />
        </div>
        <h1 className="animate-fade-up text-4xl font-extrabold leading-tight tracking-tight text-brand-800 sm:text-5xl">
          {t("welcome.heroPre")}{" "}
          <RotatingWord words={words} wordClassName="pb-1" wordStyle={{ ...grad("left", "brand-600", "sky-500", "violet-500"), backgroundClip: "text", WebkitBackgroundClip: "text", color: "transparent" }} />{" "}
          {t("welcome.heroPost")}
          <br />
          <span className="relative inline-block">
            {t("welcome.heroLine2")}
            <span className="underline-grow absolute -bottom-1 inset-x-0 h-2 rounded-full bg-sun/70 -z-10" aria-hidden />
          </span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl animate-fade-up text-lg text-slate-700 [animation-delay:150ms]">{t("welcome.subtitle")}</p>
        <div className="mt-7 flex animate-fade-up flex-wrap items-center justify-center gap-4 [animation-delay:300ms]">
          {cta}
          {!started && (
            <button onClick={enterDemo} className="rounded-full border border-brand-600 bg-white/80 px-5 py-3 text-sm font-semibold text-brand-700 shadow-sm backdrop-blur-sm transition hover:-translate-y-0.5 hover:bg-brand-50">
              <AppIcon n="flask" /> {t("demo.try")}
            </button>
          )}
          <a href="#how" onClick={(e) => { e.preventDefault(); document.getElementById("how")?.scrollIntoView({ behavior: "smooth" }); }} className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline">{t("welcome.how")} ↓</a>
        </div>
        <ul className="mt-7 flex flex-wrap justify-center gap-2 text-xs text-slate-700">
          {(["free", "noServer", "languages", "moodle"] as const).map((k, i) => (
            <li key={k} className="animate-pop rounded-full bg-white/80 px-3 py-1.5 shadow-sm ring-1 ring-slate-200 backdrop-blur-sm" style={{ animationDelay: `${450 + i * 90}ms` }}>{t(`welcome.badges.${k}`)}</li>
          ))}
        </ul>
      </section>

      <Suspense fallback={<div className="min-h-screen" />}><WelcomeMore cta={cta} /></Suspense>
    </div>
  );
}
