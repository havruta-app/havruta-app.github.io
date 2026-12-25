/** The same week twice: a course page as it looked in 2009, and Havruta. The blade between them slides under a thumb. */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as Ptr } from "react";
import { useTranslation } from "react-i18next";
import { reducedMotion } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";

const REST = 44, v = (o: Record<string, string | number>) => o as CSSProperties;

export function Compare() {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null), at = useRef(REST), drag = useRef(false), mine = useRef(false), raf = useRef(0);
  const [now, setNow] = useState(REST); // for screen readers; the picture itself moves without React
  const put = (n: number) => { at.current = Math.max(4, Math.min(96, n)); box.current?.style.setProperty("--x", `${at.current}%`); };
  /** From the side where the line starts, so it reads the same in Hebrew and in English. */
  const from = (x: number) => { const r = box.current!.getBoundingClientRect(), p = ((x - r.left) / r.width) * 100; return document.documentElement.dir === "rtl" ? 100 - p : p; };
  const take = () => { mine.current = true; cancelAnimationFrame(raf.current); };

  // One inviting sweep, the first time it is on screen.
  useEffect(() => {
    if (reducedMotion() || !box.current) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      let start = 0;
      const step = (ms: number) => {
        if (mine.current) return;
        start ||= ms; const p = Math.min(1, (ms - start) / 2800);
        put(REST + Math.sin(p * Math.PI * 2) * 32 * (1 - p * 0.25)); if (p < 1) raf.current = requestAnimationFrame(step); else put(REST);
      };
      raf.current = requestAnimationFrame(step);
    }, { threshold: 0.5 });
    io.observe(box.current);
    return () => { io.disconnect(); cancelAnimationFrame(raf.current); };
  }, []);

  const down = (e: Ptr) => { if (e.button) return; take(); drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); if (e.pointerType !== "touch") put(from(e.clientX)); };
  const move = (e: Ptr) => { if (drag.current) put(from(e.clientX)); };
  const up = () => { drag.current = false; setNow(Math.round(at.current)); };
  const keys = (e: KeyboardEvent) => {
    const rtl = document.documentElement.dir === "rtl", d = ({ ArrowLeft: rtl ? 5 : -5, ArrowRight: rtl ? -5 : 5, ArrowUp: 5, ArrowDown: -5, Home: -100, End: 100 } as Record<string, number>)[e.key];
    if (!d) return;
    e.preventDefault(); take(); put(at.current + d); setNow(Math.round(at.current));
  };
  return (
    <section aria-labelledby="l-cmp">
      <h2 id="l-cmp" className="reveal text-center">{t("welcome.cmp.title")}</h2>
      <div ref={box} data-compare className="l-cmp l-kin" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="l-new" aria-hidden><After /></div>
        <div className="l-old" aria-hidden><Before /></div>
        <span className="l-tag l-tag-old" aria-hidden>{t("welcome.cmp.before")}</span><span className="l-tag l-tag-new" aria-hidden>{t("app.name")}</span>
        <div className="l-blade"><div role="slider" tabIndex={0} aria-label={t("welcome.cmp.handle")} aria-valuemin={4} aria-valuemax={96} aria-valuenow={now} onKeyDown={keys} className="l-handle"><svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 6l-6 6 6 6M15 6l6 6-6 6" /></svg></div></div>
      </div>
    </section>
  );
}

function Before() {
  const { t } = useTranslation();
  const list = (k: string) => t(`welcome.cmp.old.${k}`, { returnObjects: true }) as string[];
  const box = (k: string) => <div className="o-box"><b>{list(k)[0]}</b>{list(k).slice(1).map((x) => <a key={x}>{x}</a>)}</div>;
  return (
    <div className="o">
      <div className="o-top"><b>{t("welcome.cmp.old.site")}</b><span>{t("welcome.cmp.old.user")} (<a>{t("welcome.cmp.old.out")}</a>)</span></div>
      <div className="o-path">{list("path").map((x, i) => <span key={x}>{i > 0 && " » "}<a>{x}</a></span>)}</div>
      <div className="o-cols">
        <div className="o-side">{box("people")}{box("activities")}{box("admin")}</div>
        <div className="o-main">
          <div className="o-h">{t("welcome.cmp.old.outline")}</div>
          {[6, 7, 8].map((w, n) => (
            <div key={w} className="o-week"><span>{w}</span><div>
              {list(`w${n + 1}`).map((x, i) => <div key={x}><i data-k={i % 3} /><a>{x}</a></div>)}
              {n < 2 && <em>{t(n ? "welcome.cmp.old.late" : "welcome.cmp.old.closed")}</em>}
            </div></div>
          ))}
        </div>
        <div className="o-side o-end">{box("news")}{box("events")}</div>
      </div>
    </div>
  );
}

const DAY = [["calc", "lecture", "08:30", "past", "--c-amber"], ["ds", "tutorial", "10:30", "live", "--c-rose"], ["sig", "lecture", "12:30", "", "--c-violet"], ["phys", "lab", "14:30", "", "--c-sky"]] as const;
const R = 30, L = 2 * Math.PI * R;
function After() {
  const { t } = useTranslation();
  return (
    <div className="n">
      <div className="n-head">
        <div className="min-w-0"><b>{t("welcome.stage.hello")}</b><small>{t("welcome.stage.date")}</small></div>
        <div className="n-ring"><svg viewBox="0 0 72 72" className="-rotate-90"><defs><linearGradient id="n-g" x1="1" y1="0" x2="0" y2="1"><stop stopColor="#fbbf24" /><stop offset=".5" stopColor="#38bdf8" /><stop offset="1" stopColor="#8b5cf6" /></linearGradient></defs><circle cx="36" cy="36" r={R} fill="none" stroke="var(--line)" strokeWidth="6" /><circle className="n-arc" cx="36" cy="36" r={R} fill="none" stroke="url(#n-g)" strokeWidth="6" strokeLinecap="round" strokeDasharray={L} style={v({ "--full": L, strokeDashoffset: L * 0.086 })} /></svg><b>91.4</b></div>
      </div>
      <div className="n-day">
        {DAY.map(([c, kind, at, s, color]) => <div key={c} className="n-row" data-s={s || undefined} style={v({ "--c": `var(${color})` })}><b>{t(`welcome.course.${c}`)}</b><span>{t(`welcome.kind.${kind}`)}</span><em>{s === "live" ? <><i />{t("welcome.cmp.now")}</> : <bdi>{at}</bdi>}</em></div>)}
      </div>
      <div className="n-due">
        <small>{t("welcome.stage.due")}</small>
        {([["hw", "d1", "--c-amber"], ["lab", "d2", "--c-sky"], ["proj", "d3", "--c-violet"]] as const).map(([k, d, c]) => <div key={k} style={v({ "--c": `var(${c})` })}><i /><span>{t(`welcome.stage.${k}`)}</span><em data-soon={k === "hw" || undefined}>{t(`welcome.stage.${d}`)}</em></div>)}
      </div>
      <div className="n-pills">{(["ds", "calc", "sig", "phys"] as const).map((k, i) => <span key={k} style={v({ "--c": `var(${["--c-rose", "--c-amber", "--c-violet", "--c-sky"][i]})` })}><AppIcon n="book" />{t(`welcome.course.${k}`)}</span>)}</div>
    </div>
  );
}
