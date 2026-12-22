import type { CSSProperties } from "react";
import { grad, ld } from "../components/ui/palette";
import { enterDemo } from "../demo/mode";
import { useTranslation } from "react-i18next";
import { AnimatedLogo, HeroBackdrop, RotatingWord, useReveal } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";

const FEATURES = ["courses", "reminders", "feed", "rooms", "cloud", "ai"] as const;
const ICONS: Record<(typeof FEATURES)[number], string> = { courses: "book", reminders: "alarm", feed: "chat", rooms: "headphones", ai: "sparkles", cloud: "cloud" };
const TINTS: Record<(typeof FEATURES)[number], string> = {
  courses: "sky-100", reminders: "amber-100", feed: "emerald-100", rooms: "violet-100", ai: "rose-50", cloud: "brand-50",
};
const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** First thing a new visitor sees: what Havruta is, why it is private, and one way in. */
export function Welcome({ onStart, started }: { onStart: () => void; started?: boolean }) {
  const { t } = useTranslation();
  const ref = useReveal<HTMLDivElement>();
  const words = t("welcome.heroWords", { returnObjects: true }) as string[];
  const cta = (
    <button onClick={onStart} className="shine rounded-full bg-brand-700 px-7 py-3.5 text-base font-semibold text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-brand-800 active:scale-95">
      {started ? t("welcome.back") : t("welcome.cta")} <span aria-hidden className="ltr:hidden">←</span><span aria-hidden className="rtl:hidden">→</span>
    </button>
  );
  return (
    <div ref={ref} className="mx-auto flex max-w-4xl flex-col gap-16 pb-6">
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

      <section aria-labelledby="features">
        <h2 id="features" className="sr-only">{t("welcome.featuresTitle")}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <article key={f} className="reveal lift rounded-2xl p-5 shadow-sm ring-1 ring-slate-200" style={{ ...delay((i % 3) * 110), ...grad("bottom", TINTS[f], "white 60%") }}>
              <div className="wiggle-on-hover mb-3 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-white text-2xl shadow-sm" aria-hidden><AppIcon n={ICONS[f]} /></div>
              <h3 className="font-bold">{t(`welcome.features.${f}.title`)}</h3>
              <p className="mt-1 text-sm text-slate-600">{t(`welcome.features.${f}.body`)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="reveal relative overflow-hidden rounded-3xl p-6 text-white shadow-xl sm:p-9" style={grad("bottom right", ld("#1c3f7c", "#16274a"), ld("#22509f", "#1f3a6b"), ld("#2f66d0", "#2a4d8f"))}>
        <div className="pointer-events-none absolute -top-16 -end-16 h-56 w-56 rounded-full bg-sky/20 blur-2xl" aria-hidden />
        <h2 className="relative text-2xl font-bold"><span className="me-2 inline-block animate-float" aria-hidden><AppIcon n="lock" /></span>{t("welcome.privacyTitle")}</h2>
        <p className="relative mt-2 text-white">{t("welcome.privacyBody")}</p>
        <ul className="relative mt-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          {(["p1", "p2", "p3", "p4"] as const).map((k, i) => (
            <li key={k} className="reveal flex items-start gap-2 rounded-xl bg-white/10 p-3" style={delay(150 + i * 120)}>
              <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-xs font-bold text-brand-800"><AppIcon n="check" /></span>
              {t(`welcome.privacy.${k}`)}
            </li>
          ))}
        </ul>
      </section>

      <section id="how" className="scroll-mt-20">
        <h2 className="reveal mb-5 text-center text-2xl font-bold">{t("welcome.howTitle")}</h2>
        <ol className="relative grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="pointer-events-none absolute top-9 hidden h-0.5 w-full sm:block" style={grad("left", "brand-100", "sky-200", "brand-100")} aria-hidden />
          {(["s1", "s2", "s3"] as const).map((k, i) => (
            <li key={k} className="reveal lift relative rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200" style={delay(i * 160)}>
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-full bg-brand-700 font-bold text-white shadow-sm">{i + 1}</div>
              <h3 className="font-bold">{t(`welcome.steps.${k}.title`)}</h3>
              <p className="mt-1 text-sm text-slate-600">{t(`welcome.steps.${k}.body`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="reveal lift rounded-2xl p-6 ring-1 ring-violet-200" style={grad("left", "violet-50", "white")}>
        <h2 className="font-bold text-violet-900"><span className="wiggle-on-hover me-1 inline-block" aria-hidden><AppIcon n="cap" /></span>{t("welcome.staffTitle")}</h2>
        <p className="mt-1 text-sm text-violet-900">{t("welcome.staffBody")}</p>
      </section>

      <section className="reveal text-center">
        <h2 className="mb-2 text-2xl font-bold">{t("welcome.finalTitle")}</h2>
        <p className="mx-auto mb-5 max-w-xl text-sm text-slate-600">{t("welcome.install")}</p>
        {cta}
      </section>
    </div>
  );
}
