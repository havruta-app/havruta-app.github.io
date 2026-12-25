/**
 * The stage of the front door, the same on a phone and on a computer: a spinning core of light at the back, the
 * two study partners in front of it, rings that pass around them, and three small facts floating nearest to you.
 * A finger or a mouse spins it sideways; up and down stays the page's own scroll (touch-action: pan-y).
 * It is never hidden on a small screen: most students first open Havruta on a phone.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as Ptr } from "react";
import { useTranslation } from "react-i18next";
import { reducedMotion } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";
import { HavrutaOrbit3DCanvas } from "./HavrutaOrbit3DCanvas";
import type { Orbit } from "./orbit";

const RING = 2 * Math.PI * 9;

export function HeroMascotStage() {
  const { t } = useTranslation();
  const [broken, setBroken] = useState(false), [touched, setTouched] = useState(false);
  const orbit = useRef<Orbit | null>(null), planes = useRef<HTMLDivElement>(null), over = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), at = useRef<{ x: number; y: number; id: number } | null>(null);
  const tilt = useCallback((rx: number, ry: number) => { for (const p of [planes.current, over.current]) if (p) p.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`; }, []);
  const [finger] = useState(() => matchMedia("(pointer: coarse)").matches);

  useEffect(() => {
    if (finger || reducedMotion()) return;
    const move = (e: PointerEvent) => orbit.current?.hover((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    addEventListener("pointermove", move, { passive: true });
    return () => removeEventListener("pointermove", move);
  }, [finger]);

  const down = (e: Ptr) => { if (e.button) return; at.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: Ptr) => {
    const p = at.current; if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    orbit.current?.drag(dx, e.pointerType === "touch" ? 0 : dy);
    if (stage.current) stage.current.dataset.yaw = orbit.current?.yaw.toFixed(3) ?? "";
    if (!touched && Math.abs(dx) > 1) setTouched(true);
  };
  const up = () => { at.current = null; orbit.current?.release(); };

  return (
    <div ref={stage} data-mascot className="l-hold" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <HavrutaOrbit3DCanvas orbit={orbit} onTilt={tilt}>
        <div className="l-planes" ref={planes}>
          <div className="l-bloom" aria-hidden /><div className="l-energy" aria-hidden />
          <div className="l-duo">
            {broken
              ? <div className="l-pair" role="img" aria-label={t("app.name")}><i /><i /></div>
              : <img src={`${import.meta.env.BASE_URL}assets/havruta-mascot-3d.webp`} srcSet={`${import.meta.env.BASE_URL}assets/havruta-mascot-3d-480.webp 480w, ${import.meta.env.BASE_URL}assets/havruta-mascot-3d.webp 800w`} sizes="(max-width: 639px) 160px, 560px" alt={t("welcome.duoAlt")} width={800} height={769} fetchPriority="high" decoding="async" draggable={false} onError={() => setBroken(true)} />}
          </div>
        </div>
      </HavrutaOrbit3DCanvas>
      {/* In front of the rings, so a ring never crosses a word. */}
      <div className="l-planes l-over" ref={over}>
        <div className="l-chips" aria-hidden>
          <span className="l-chip" style={{ "--n": 0 } as CSSProperties}><svg viewBox="0 0 24 24" className="h-5 w-5 -rotate-90"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".18" strokeWidth="3.4" /><circle className="l-chip-arc" cx="12" cy="12" r="9" fill="none" stroke="var(--gold-ink)" strokeWidth="3.4" strokeLinecap="round" strokeDasharray={RING} style={{ "--full": RING, strokeDashoffset: RING * 0.086 } as CSSProperties} /></svg><b>91.4</b> {t("welcome.chip.avg")}</span>
          <span className="l-chip" style={{ "--n": 1 } as CSSProperties}><AppIcon n="lock" className="l-c4" /><span className="max-sm:hidden">AES-256 ·</span> {t("welcome.proof.server")}</span>
          <span className="l-chip" style={{ "--n": 2 } as CSSProperties}><AppIcon n="check" className="l-c5" />{t("welcome.chip.miluim")}</span>
        </div>
      </div>
      <p className="l-hint" data-gone={touched || undefined} aria-hidden><AppIcon n="refresh" /> {t(finger ? "welcome.spin.touch" : "welcome.spin.mouse")}</p>
    </div>
  );
}
