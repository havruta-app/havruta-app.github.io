/** The landing page below its first screen: features, privacy, how to start. Loads right after the first screen. */
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useReveal } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";
import { grad, ld } from "../components/ui/palette";

/** text key, icon, tint */
const FEATURES = "courses book sky-100,reminders alarm amber-100,schedule grid emerald-100,exams target rose-50,ai sparkles violet-100,rooms headphones sky-100,feed chat emerald-100,mail mail brand-50,cloud cloud amber-100".split(",").map((x) => x.split(" "));
const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

export default function WelcomeMore({ cta }: { cta: ReactNode }) {
  const { t } = useTranslation();
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className="flex flex-col gap-16">
      <section aria-labelledby="features">
        <h2 id="features" className="sr-only">{t("welcome.featuresTitle")}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([f, icon, tint], i) => (
            <article key={f} className="reveal lift flex items-start gap-3 rounded-2xl p-4 shadow-sm ring-1 ring-slate-200 sm:block sm:p-5" style={{ ...delay((i % 3) * 110), ...grad("bottom", tint, "white 60%") }}>
              <div className="wiggle-on-hover inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-2xl shadow-sm" aria-hidden><AppIcon n={icon} /></div>
              <div className="min-w-0 sm:mt-3">
                <h3 className="font-bold">{t(`welcome.features.${f}.title`)}</h3>
                <p className="mt-1 text-sm text-slate-600">{t(`welcome.features.${f}.body`)}</p>
              </div>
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
