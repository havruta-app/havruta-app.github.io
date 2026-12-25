/** The product on stage: three working panels around the viewer. The chosen one turns to the front. */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { reducedMotion } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";

const TABS = [["today", "calendar"], ["grades", "chart"], ["vault", "lock"]] as const;
const C = { sky: "#3b82f6", violet: "#8b5cf6", mint: "#10b981", amber: "#f59e0b", rose: "#f43f5e", teal: "#14b8a6" };
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function Stage() {
  const { t } = useTranslation();
  const [sel, setSel] = useState(0);
  const deck = useRef<HTMLDivElement>(null), tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reducedMotion() || !matchMedia("(hover: hover) and (min-width: 768px)").matches) return;
    let e: PointerEvent | null = null;
    const move = (ev: PointerEvent) => {
      if (!e) requestAnimationFrame(() => {
        const el = deck.current, r = el?.getBoundingClientRect(), at = e!; e = null;
        if (!el || !r || r.bottom < 0) return;
        const x = (at.clientX - r.left) / r.width, y = (at.clientY - r.top) / r.height, lim = (n: number) => Math.max(-1, Math.min(1, n * 2 - 1));
        el.style.setProperty("--ry", `${(lim(x) * 7).toFixed(2)}deg`); el.style.setProperty("--rx", `${(5 - lim(y) * 5).toFixed(2)}deg`);
        el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`); el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
      });
      e = ev;
    };
    addEventListener("pointermove", move, { passive: true });
    return () => removeEventListener("pointermove", move);
  }, []);
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: 1, ArrowRight: -1 }[e.key]; if (!step) return;
    const n = (sel + (document.documentElement.dir === "rtl" ? step : -step) + 3) % 3;
    setSel(n); tabs.current?.querySelectorAll<HTMLElement>("[role=tab]")[n]?.focus();
  };
  const panels = [<Today key="t" on={sel === 0} />, <Grades key="g" />, <Vault key="v" on={sel === 2} />];
  return (
    <>
      <div className="l-up relative z-10 mt-5" style={{ "--d": "320ms" } as CSSProperties}>
        <div ref={tabs} role="tablist" aria-label={t("welcome.stage.label")} className="l-tabs" onKeyDown={keys}>
          {TABS.map(([id, icon], i) => <button key={id} type="button" role="tab" id={`stage-${id}`} aria-controls={`panel-${id}`} aria-selected={sel === i} tabIndex={sel === i ? 0 : -1} onClick={() => setSel(i)} className="l-tab"><AppIcon n={icon} className="max-sm:hidden" />{t(`welcome.stage.${id}`)}</button>)}
        </div>
      </div>
      <div className="l-bleed"><div className="l-cone" aria-hidden /><div className="l-stage">
        <div className="l-pad" aria-hidden />
        <div ref={deck} className="l-deck">
          {TABS.map(([id], i) => {
            const at = (i - sel + 3) % 3;
            return (
              <div key={id} id={`panel-${id}`} role="tabpanel" aria-labelledby={`stage-${id}`} data-at={at} className="l-panel" onClick={at ? () => setSel(i) : undefined}>
                <div className="l-screen" inert={at !== 0}>{panels[i]}</div>
              </div>
            );
          })}
        </div>
      </div></div>
    </>
  );
}

const Head = ({ title, sub, end }: { title: string; sub: string; end?: ReactNode }) => (
  <div className="flex items-center gap-3 px-5 pb-3 pt-5 sm:px-6"><div className="min-w-0 flex-1"><div className="truncate text-lg font-bold">{title}</div><div className="truncate text-xs l-t2">{sub}</div></div>{end}</div>
);

const DAY: [string, string, number, number, string][] = [["calc", "lecture", 540, 660, C.amber], ["ds", "tutorial", 690, 780, C.rose], ["sig", "lecture", 840, 960, C.violet], ["phys", "lab", 990, 1050, C.sky]];
const FROM = 530, TO = 1060, H = 262;
/** A whole day in under a minute: the beam moves down and the classes light up as it reaches them. */
function Today({ on }: { on: boolean }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(715);
  useEffect(() => {
    if (!on || reducedMotion()) return;
    const id = setInterval(() => setNow((n) => (n >= TO - 6 ? FROM : n + 3)), 300);
    return () => clearInterval(id);
  }, [on]);
  const y = (m: number) => ((m - FROM) / (TO - FROM)) * H;
  return (
    <>
      <Head title={t(now < 720 ? "welcome.stage.hello" : "welcome.stage.noon")} sub={t("welcome.stage.date")} end={<span className="flex items-center gap-2 rounded-full l-now-p px-3 py-1 text-sm font-semibold "><i className="h-2 w-2 rounded-full l-bsky animate-pulse" /><bdi>{hm(now)}</bdi></span>} />
      <div className="grid grid-cols-1 gap-5 px-5 pb-6 l-g1 sm:px-6">
        <div className="relative l-rail" style={{ height: H }} aria-hidden>
          {[540, 660, 780, 900, 1020].map((m) => <div key={m} className="absolute inset-x-0 border-t l-hr" style={{ top: y(m) }}><span className="absolute -top-2 l-hour text-[11px] l-t3"><bdi>{hm(m)}</bdi></span></div>)}
          <div className="l-now" style={{ transform: `translateY(${y(now)}px)` }}><i className="absolute -top-1 start-0 h-2.5 w-2.5 rounded-full l-bsky" /></div>
          {DAY.map(([c, kind, a, b, color]) => <div key={c} className="l-block" data-s={now >= b ? "past" : now >= a ? "live" : "next"} style={{ top: y(a), height: y(b) - y(a) - 3, "--c": color, "--p": `${((now - a) / (b - a)) * 100}%` } as CSSProperties}><div className="truncate text-sm leading-tight"><span className="l-t1 text-xs">{t(`welcome.kind.${kind}`)}</span> <b className="font-semibold">{t(`welcome.course.${c}`)}</b><span className="ms-2 l-t1 text-xs"><bdi>{hm(a)}</bdi></span></div></div>)}
        </div>
        <div className="hidden min-w-0 border-s l-hr ps-5 sm:block">
          <div className="mb-1 text-xs font-medium l-t2">{t("welcome.stage.due")}</div>
          {([["hw", C.amber, "d1"], ["lab", C.sky, "d2"], ["proj", C.violet, "d3"]] as const).map(([k, color, d], i) => (
            <div key={k} className="flex items-center gap-2.5 border-t l-hr py-3 l-f0"><i className="h-8 w-1 rounded-full" style={{ background: color }} /><span className="min-w-0 flex-1 truncate text-sm">{t(`welcome.stage.${k}`)}</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${i ? "l-w1 l-t1" : "l-soon "}`}>{t(`welcome.stage.${d}`)}</span></div>
          ))}
          <div className="mt-3 flex items-end gap-1.5" aria-hidden>{[35, 60, 20, 80, 55, 100, 45].map((h, i) => <i key={i} className="flex-1 rounded-t" style={{ height: h * 0.44, background: i === 5 ? "linear-gradient(#fbbf24,#38bdf8)" : "rgb(255 255 255 / .12)" }} />)}</div>
          <div className="mt-1.5 text-[11px] l-t2">{t("welcome.stage.week")}</div>
        </div>
      </div>
    </>
  );
}

const HW = 72, W = 0.3;
/** The Israeli "magen" rule, live: homework counts only when it lifts the grade. */
function Grades() {
  const { t } = useTranslation();
  const [exam, setExam] = useState(88), [magen, setMagen] = useState(true);
  const plain = exam * (1 - W) + HW * W, final = magen ? Math.max(plain, exam) : plain, up = final - plain, R = 70, L = 2 * Math.PI * R;
  return (
    <>
      <Head title={t("welcome.stage.calc")} sub={t("welcome.course.ds")} />
      <div className="grid grid-cols-1 items-center gap-4 px-5 pb-6 l-g3 sm:gap-8 sm:px-6">
        <div className="relative mx-auto h-40 w-40 l-big ">
          <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90" aria-hidden><defs><linearGradient id="l-g" x1="1" y1="0" x2="0" y2="1"><stop stopColor="#fbbf24" /><stop offset=".5" stopColor="#38bdf8" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs>
            <circle cx="80" cy="80" r={R} fill="none" stroke="rgb(255 255 255 / .08)" strokeWidth="9" /><circle className="l-arc" cx="80" cy="80" r={R} fill="none" stroke="url(#l-g)" strokeWidth="9" strokeLinecap="round" strokeDasharray={L} strokeDashoffset={L * (1 - final / 100)} /></svg>
          <div className="absolute inset-0 grid place-content-center text-center"><output className="text-4xl font-extrabold tracking-tight l-num">{final.toFixed(1)}</output><span className="text-xs l-t2">{t("welcome.stage.final")}</span></div>
        </div>
        <div className="min-w-0">
          <div className="flex items-baseline justify-between text-sm l-t1"><span>{t("welcome.stage.exam")}</span><b className="text-2xl text-white">{exam}</b></div>
          <input type="range" min={40} max={100} value={exam} aria-label={t("welcome.stage.exam")} onChange={(e) => setExam(+e.target.value)} className="l-range" style={{ "--v": `${((exam - 40) / 60) * 100}%`, "--end": document.documentElement.dir === "rtl" ? "left" : "right" } as CSSProperties} />
          <div className="mt-1 flex justify-between border-t l-hr py-3 text-sm l-t1"><span>{t("welcome.stage.homework")}</span><b className="text-white">{HW}</b></div>
          <button type="button" role="switch" aria-checked={magen} onClick={() => setMagen(!magen)} className="flex min-h-12 w-full items-center gap-3 border-t l-hr text-start text-sm l-t1"><span className="flex-1">{t("welcome.stage.magen")}</span><i className={`h-6 w-11 shrink-0 rounded-full p-0.5 transition ${magen ? "l-bgold" : "l-w2"}`}><i className={`block h-5 w-5 rounded-full l-bw shadow transition ${magen ? "l-knob " : ""}`} /></i></button>
          <p className="mt-2 min-h-10 text-sm" aria-live="polite">{magen && up >= 0.05 ? <span className="font-semibold l-ok">{t("welcome.stage.saved", { n: up.toFixed(1) })}</span> : <span className="l-t2">{t(magen ? "welcome.stage.helps" : "welcome.stage.off")}</span>}</p>
        </div>
      </div>
    </>
  );
}

const ABC = "0123456789ABCDEF";
/** Text that turns into cipher and back. */
export function Cipher({ text, locked }: { text: string; locked: boolean }) {
  const [step, setStep] = useState(locked ? 99 : 0);
  useEffect(() => {
    if (reducedMotion()) { setStep(locked ? 99 : 0); return; }
    const id = setInterval(() => setStep((s) => { const n = locked ? s + 1 : s - 1; if (n <= 0 || n >= text.length) clearInterval(id); return Math.max(0, Math.min(text.length, n)); }), 28);
    return () => clearInterval(id);
  }, [locked, text]);
  if (!step) return <>{text}</>;
  const code = Array.from({ length: Math.min(step, text.length) }, (_, i) => ABC[(text.charCodeAt(i) * 7 + i * 5 + step * (step < text.length ? i + 1 : 1)) % 16]).join("");
  return <><bdi dir="ltr" className="l-code font-mono">{code}</bdi>{text.slice(step)}</>;
}

function Vault({ on }: { on: boolean }) {
  const { t } = useTranslation();
  const [locked, setLocked] = useState(false);
  useEffect(() => { if (!on) { setLocked(false); return; } const id = setTimeout(() => setLocked(true), 1100); return () => clearTimeout(id); }, [on]);
  return (
    <>
      <Head title={t("welcome.stage.dossier")} sub={t("welcome.stage.dossierSub")} />
      <div className="grid grid-cols-1 items-center gap-4 px-5 pb-6 l-g2 sm:gap-8 sm:px-6">
        <div className="min-w-0">{(["v1", "v2", "v3", "v4"] as const).map((k) => <div key={k} className="grid l-g5 gap-3 border-t l-hr py-3 text-sm l-f0"><span className="l-t2">{t(`welcome.stage.${k}k`)}</span><span className="truncate font-medium"><Cipher text={t(`welcome.stage.${k}`)} locked={locked} /></span></div>)}
          <p className="mt-2 text-xs l-t2">{t("welcome.stage.vaultNote")}</p></div>
        <div className="grid justify-items-center gap-3">
          <div className="l-rings max-sm:hidden" style={{ "--rc": locked ? "#34d399" : "#38bdf8" } as CSSProperties} aria-hidden>{[0, 1, 2].map((n) => <i key={n} style={{ "--n": n } as CSSProperties} />)}<b><AppIcon n={locked ? "lock" : "key"} /></b></div>
          <button type="button" onClick={() => setLocked(!locked)} className="min-h-11 rounded-xl l-w1 px-5 text-sm font-semibold transition l-wh">{t(locked ? "welcome.stage.unlock" : "welcome.stage.lock")}</button>
        </div>
      </div>
    </>
  );
}
