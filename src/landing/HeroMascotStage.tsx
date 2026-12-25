/**
 * The two study partners who greet a new visitor. One transparent picture that floats above its own light;
 * on a computer it also turns slightly towards the pointer. If the picture can't load, a glowing pair stands in.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { reducedMotion } from "../components/fx";

export function HeroMascotStage() {
  const { t } = useTranslation();
  const [broken, setBroken] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reducedMotion() || !matchMedia("(hover: hover) and (min-width: 1024px)").matches) return;
    const move = (e: PointerEvent) => {
      box.current?.style.setProperty("--tx", `${((e.clientX / innerWidth - 0.5) * 12).toFixed(1)}deg`);
      box.current?.style.setProperty("--ty", `${((0.5 - e.clientY / innerHeight) * 6).toFixed(1)}deg`);
    };
    addEventListener("pointermove", move, { passive: true });
    return () => removeEventListener("pointermove", move);
  }, []);
  return (
    <div ref={box} data-mascot className="l-duo l-up">
      <div className="l-floor" aria-hidden />
      {broken
        ? <div className="l-pair" role="img" aria-label={t("app.name")}><i /><i /></div>
        : <img src={`${import.meta.env.BASE_URL}assets/havruta-mascot-3d.webp`} alt={t("welcome.duoAlt")} width={800} height={769} fetchPriority="high" decoding="async" draggable={false} onError={() => setBroken(true)} />}
      <p className="l-say">{t("welcome.duoSay")}</p>
    </div>
  );
}
