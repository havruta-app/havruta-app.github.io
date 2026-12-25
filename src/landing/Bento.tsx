/** Below the landing's first screen: working samples of the app, then the full list, how to start, and staff. */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { reducedMotion, useReveal } from "../components/fx";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
import type { Tone } from "../components/ui/palette";
import { INSTITUTIONS } from "../moodle/institutions";
import { Compare } from "./Compare";

const v = (o: Record<string, string | number>) => o as CSSProperties;
const MORE = "courses book sky,reminders alarm amber,exams target rose,ai sparkles violet,rooms headphones teal,feed chat mint,mail mail sky,cloud cloud violet".split(",").map((x) => x.split(" "));
const Tile = ({ w, title, body, children, i = 0 }: { w: string; title: string; body: string; children: ReactNode; i?: number }) => (
  <article className={`l-tile l-kin l-in reveal spot ${w}`} style={v({ "--d": `${i * 90}ms` })}><h3 className="text-xl sm:text-2xl">{title}</h3><p className="mt-1.5 max-w-lg text-base">{body}</p>{children}</article>
);

const HW = 72, W = 0.3, R = 70, L = 2 * Math.PI * R;
/** The Israeli "magen" rule, live: homework counts only when it lifts the grade. */
function Grades() {
  const { t } = useTranslation();
  const [exam, setExam] = useState(88), [magen, setMagen] = useState(true);
  const plain = exam * (1 - W) + HW * W, final = magen ? Math.max(plain, exam) : plain, up = final - plain;
  return (
    <div className="mt-4 grid flex-1 grid-cols-1 items-center gap-4 l-g3 sm:gap-8" data-magen>
      <div className="relative mx-auto h-40 w-40 l-big">
        <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90 l-glow" aria-hidden><defs><linearGradient id="l-g" x1="1" y1="0" x2="0" y2="1"><stop stopColor="#fbbf24" /><stop offset=".5" stopColor="#38bdf8" /><stop offset="1" stopColor="#8b5cf6" /></linearGradient></defs>
          <circle cx="80" cy="80" r={R} fill="none" stroke="var(--line)" strokeWidth="10" /><circle className="l-arc" cx="80" cy="80" r={R} fill="none" stroke="url(#l-g)" strokeWidth="10" strokeLinecap="round" strokeDasharray={L} strokeDashoffset={L * (1 - final / 100)} /></svg>
        <div className="absolute inset-0 grid place-content-center text-center"><output className="text-4xl font-extrabold tracking-tight l-num l-i">{final.toFixed(1)}</output><span className="text-xs l-m">{t("welcome.stage.final")}</span></div>
      </div>
      <div className="min-w-0">
        <div className="flex items-baseline justify-between text-sm l-m"><span>{t("welcome.stage.exam")}</span><b className="text-2xl l-i">{exam}</b></div>
        <input type="range" min={40} max={100} value={exam} aria-label={t("welcome.stage.exam")} onChange={(e) => setExam(+e.target.value)} className="l-range" style={v({ "--v": `${((exam - 40) / 60) * 100}%`, "--end": document.documentElement.dir === "rtl" ? "left" : "right" })} />
        <div className="mt-1 flex justify-between border-t l-hl py-3 text-sm l-m"><span>{t("welcome.stage.homework")}</span><b className="l-i">{HW}</b></div>
        <button type="button" role="switch" aria-checked={magen} onClick={() => setMagen(!magen)} className="flex min-h-12 w-full items-center gap-3 border-t l-hl text-start text-sm l-i"><span className="flex-1">{t("welcome.stage.magen")}</span><i className={`h-6 w-11 shrink-0 rounded-full p-0.5 transition ${magen ? "l-bgold" : "l-off"}`}><i className={`block h-5 w-5 rounded-full l-bw shadow transition ${magen ? "l-knob" : ""}`} /></i></button>
        <p className="mt-1 min-h-10 text-sm" aria-live="polite">{magen && up >= 0.05 ? <span className="font-semibold l-ok">{t("welcome.stage.saved", { n: up.toFixed(1) })}</span> : t(magen ? "welcome.stage.helps" : "welcome.stage.off")}</p>
      </div>
    </div>
  );
}

const ABC = "0123456789ABCDEF";
/** Text that turns into cipher and back. */
function Cipher({ text, locked }: { text: string; locked: boolean }) {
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

function VaultTile() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4 grid flex-1 content-center justify-items-center gap-4">
      <button type="button" aria-pressed={open} onClick={() => setOpen(!open)} className="grid justify-items-center gap-3 rounded-2xl">
        <span className="l-rings" style={v({ "--s": "10.5rem", "--rc": open ? "var(--gold-ink)" : "var(--c-sky)" })} aria-hidden>{[0, 1, 2, 3].map((n) => <i key={n} style={v({ "--n": n })} />)}<b><AppIcon n={open ? "key" : "lock"} /></b></span>
        <span className="text-sm font-semibold l-i underline l-u">{t(open ? "welcome.stage.lock" : "welcome.stage.unlock")}</span>
      </button>
      <div className="w-full">{(["v1", "v2", "v4"] as const).map((k) => <div key={k} className="grid l-g5 gap-3 border-t l-hl py-2.5 text-sm"><span className="l-m">{t(`welcome.stage.${k}k`)}</span><span className="truncate font-medium l-i"><Cipher text={t(`welcome.stage.${k}`)} locked={!open} /></span></div>)}</div>
    </div>
  );
}

function Flash() {
  const { t } = useTranslation();
  const [flip, setFlip] = useState(false);
  return (
    <div className="mt-6 flex flex-1 flex-col justify-end gap-3">
      <button type="button" aria-pressed={flip} onClick={() => setFlip(!flip)} className="l-flip">
        <span className="l-navy text-white" aria-hidden={flip}><b className="text-xl">{t("welcome.bento.q")}</b><small className="l-t2">{t("welcome.bento.tap")}</small></span>
        <span className="l-bgold l-ink" aria-hidden={!flip}><b className="text-3xl" dir="ltr">{t("welcome.bento.a")}</b><small>{t("welcome.bento.tap")}</small></span>
      </button>
      <div className="flex items-center gap-2.5 rounded-2xl l-tail l-wa px-4 py-2.5 text-sm l-i"><AppIcon n="link" className="l-c5" /><bdi dir="ltr" className="min-w-0 flex-1 truncate">havruta-app.github.io/#/s/…</bdi><span className="text-xs l-m">{t("welcome.bento.noSign")}</span></div>
    </div>
  );
}

const GO = ["calendar violet", "chart amber", "file sky", "layers mint", "timer rose", "users teal"].map((x) => x.split(" ") as [string, Tone]);
function Spotlight() {
  const { t, i18n } = useTranslation();
  const list = t("welcome.bento.cmd", { returnObjects: true }) as string[], typed = t("welcome.bento.typed");
  const [q, setQ] = useState(""), [mine, setMine] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { setQ(""); setMine(false); }, [i18n.language]);
  useEffect(() => {
    if (mine || !box.current) return;
    let id = 0;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); let n = 0; id = window.setInterval(() => { setQ(typed.slice(0, ++n)); if (n >= typed.length) clearInterval(id); }, 130); } }, { threshold: 0.6 });
    io.observe(box.current);
    return () => { io.disconnect(); clearInterval(id); };
  }, [mine, typed]);
  const rows = list.map((text, i) => ({ text, i })).filter((r) => r.text.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div ref={box} className="mt-6 flex-1 rounded-2xl l-pal p-2 text-white ">
      <label className="flex items-center gap-3 px-3 l-t2"><AppIcon n="search" /><input value={q} onFocus={() => { setMine(true); setQ(""); }} onChange={(e) => setQ(e.target.value)} aria-label={t("welcome.bento.search")} placeholder={t("welcome.bento.search")} className="min-h-12 min-w-0 flex-1 bg-transparent text-base text-white outline-none l-ph" /><kbd dir="ltr" className="rounded-md l-w1 px-2 py-0.5 text-xs">⌘K</kbd></label>
      <ul className="l-h44 border-t l-hr pt-1.5">
        {rows.slice(0, 4).map((r, n) => <li key={r.i} className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm ${n ? "l-t1" : "l-w1 font-medium"}`}><AppIcon n={GO[r.i][0]} className="l-t4" /><span className="min-w-0 flex-1 truncate">{r.text}</span>{!n && <span className="text-xs l-t2">Enter</span>}</li>)}
        {!rows.length && <li className="px-3 py-4 text-sm l-t2">{t("welcome.bento.none")}</li>}
      </ul>
    </div>
  );
}

// [day, first hour, hours] for the same four classes in three timetables
const PLANS = [[[0, 0, 2], [1, 2, 2], [2, 0, 3], [3, 1, 2], [1, 0, 1]], [[0, 1, 2], [2, 3, 2], [2, 0, 3], [0, 3, 2], [3, 0, 1]], [[1, 0, 2], [3, 0, 2], [1, 2, 3], [3, 3, 2], [0, 4, 1]]];
const WHAT = ["calc", "ds", "sig", "phys"];
const HUE = ["#f59e0b", "#f43f5e", "#8b5cf6", "#3b82f6", "#14b8a6"];
function Timetable() {
  const { t } = useTranslation();
  const [n, setN] = useState(0);
  return (
    <div className="mt-6 flex flex-1 flex-col gap-3">
      <div className="relative l-h56 flex-1 overflow-hidden rounded-2xl l-cells l-ring" style={{ backgroundImage: "linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px)" }} aria-hidden>
        {PLANS[n].map(([d, h, len], i) => <i key={i} className="l-slot absolute w-1/4 p-1" style={{ insetInlineStart: `${d * 25}%`, insetBlockStart: `${h * 20}%`, height: `${len * 20}%` }}><i className="l-bs block h-full overflow-hidden rounded-lg px-2 py-1 text-xs font-semibold not-italic leading-tight l-i" style={{ borderColor: HUE[i], background: `color-mix(in srgb, ${HUE[i]} 24%, transparent)` }}>{t(i < 4 ? `welcome.course.${WHAT[i]}` : "welcome.kind.lab")}{len > 1 && <span className="mt-0.5 block font-normal opacity-80"><bdi>{`${8 + h * 2}:30`}</bdi></span>}</i></i>)}
      </div>
      <div className="flex items-center justify-between gap-3"><span className="text-sm l-m" aria-live="polite">{t(`welcome.bento.plan${n}`)}</span><button type="button" onClick={() => setN((n + 1) % 3)} className="l-ghost min-h-11 rounded-xl px-4 text-sm font-semibold"><AppIcon n="refresh" /> {t("welcome.bento.next")}</button></div>
    </div>
  );
}

function Campuses() {
  const { i18n } = useTranslation();
  const names = useMemo(() => INSTITUTIONS.filter((x) => x.country === "IL").slice(0, 14).map((x) => x.name[i18n.language === "he" ? "he" : "en"]), [i18n.language]);
  const row = (hidden?: boolean) => <ul className="flex shrink-0 gap-3 pe-3 l-inh" aria-hidden={hidden || undefined}>{names.map((n) => <li key={n} className="flex min-h-12 items-center gap-2.5 whitespace-nowrap rounded-full px-5 font-medium l-i l-ring"><AppIcon n="building" className="l-c4" />{n}</li>)}</ul>;
  return <div className="l-bleed2 mt-6 overflow-hidden l-fade"><div className="l-marquee">{row()}{row(true)}</div></div>;
}

/** Everything marked .l-kin lies back in space and stands up as it is scrolled in: --p goes from 0 to 1. */
function kinetic(root: HTMLElement | null) {
  if (!root || reducedMotion()) return;
  const all = [...root.querySelectorAll<HTMLElement>(".l-kin")]; let id = 0;
  const set = () => { id = 0; const vh = innerHeight, tops = all.map((el) => { let y = -scrollY, n: HTMLElement | null = el; while (n) { y += n.offsetTop; n = n.offsetParent as HTMLElement | null; } return y; }); all.forEach((el, i) => el.style.setProperty("--p", Math.max(0, Math.min(1, (vh - tops[i]) / (vh * 0.42))).toFixed(3))); };
  const ask = () => { id ||= requestAnimationFrame(set); };
  set(); addEventListener("scroll", ask, { passive: true }); addEventListener("resize", ask);
  return () => { cancelAnimationFrame(id); removeEventListener("scroll", ask); removeEventListener("resize", ask); };
}

export default function Bento({ actions }: { actions: ReactNode }) {
  const { t } = useTranslation();
  const ref = useReveal<HTMLDivElement>();
  useEffect(() => kinetic(ref.current), [ref]);
  return (
    <div ref={ref} className="flex flex-col gap-20 sm:gap-28">
      <Compare />
      <section aria-labelledby="l-what" className="grid gap-8">
        <h2 id="l-what" className="reveal max-w-3xl">{t("welcome.bento.title")}</h2>
        <div className="l-bento">
          <Tile w="l-w7" title={t("welcome.bento.gradesT")} body={t("welcome.bento.gradesB")}><Grades /></Tile>
          <Tile w="l-w5" i={1} title={t("welcome.privacyTitle")} body={t("welcome.bento.vaultB")}><VaultTile /></Tile>
          <Tile w="l-w5" title={t("welcome.bento.shareT")} body={t("welcome.bento.shareB")}><Flash /></Tile>
          <Tile w="l-w7" i={1} title={t("welcome.bento.cmdT")} body={t("welcome.bento.cmdB")}><Spotlight /></Tile>
          <Tile w="l-w7" title={t("welcome.features.schedule.title")} body={t("welcome.features.schedule.body")}><Timetable /></Tile>
          <Tile w="l-w5" i={1} title={t("welcome.features.rooms.title")} body={t("welcome.features.rooms.body")}><Room /></Tile>
          <Tile w="l-w12" title={t("welcome.bento.campusT")} body={t("welcome.bento.campusB")}><Campuses /></Tile>
        </div>
      </section>

      <section aria-labelledby="l-all">
        <h2 id="l-all" className="reveal">{t("welcome.featuresTitle")}</h2>
        <dl className="mt-6 grid grid-cols-1 gap-x-12 md:grid-cols-2">{MORE.filter(([k]) => k !== "rooms").map(([k, icon, tone]) => (
          <div key={k} className="reveal flex gap-4 border-t l-hl py-5"><IconBadge n={icon} tone={tone as Tone} size={42} /><div className="min-w-0"><dt className="font-bold l-i">{t(`welcome.features.${k}.title`)}</dt><dd className="mt-1 text-sm l-m">{t(`welcome.features.${k}.body`)}</dd></div></div>))}
          <div className="reveal flex gap-4 border-t l-hl py-5"><IconBadge n="cap" tone="violet" size={42} /><div className="min-w-0"><dt className="font-bold l-i">{t("welcome.staffTitle")}</dt><dd className="mt-1 text-sm l-m">{t("welcome.staffBody")}</dd></div></div>
        </dl>
      </section>

      <section id="how" className="scroll-mt-20">
        <h2 className="reveal">{t("welcome.howTitle")}</h2>
        <ol className="l-steps mt-8 grid grid-cols-1 gap-8 sm:grid-cols-3 sm:gap-0">{(["s1", "s2", "s3"] as const).map((k, i) => (
          <li key={k} className="reveal pt-5 sm:pe-8" style={v({ "--d": `${i * 120}ms` })}><span className="l-spectrum l-fd l-num font-extrabold" aria-hidden>{i + 1}</span><h3 className="mt-2 text-lg">{t(`welcome.steps.${k}.title`)}</h3><p className="mt-1 text-sm l-m">{t(`welcome.steps.${k}.body`)}</p></li>))}</ol>
      </section>

      <section className="reveal grid justify-items-center gap-6 pb-6 text-center">
        <h2>{t("welcome.finalTitle")}</h2>
        <div className="flex w-full flex-col items-center justify-center gap-3 sm:flex-row">{actions}</div>
        <p className="max-w-xl text-sm l-m">{t("welcome.install")}</p>
      </section>
    </div>
  );
}

/** Two cursors on one board. */
function Room() {
  const { t } = useTranslation();
  return (
    <div className="relative mt-6 l-h56 flex-1 overflow-hidden rounded-2xl l-board" aria-hidden>
      <svg viewBox="0 0 320 210" className="absolute inset-0 h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M40 172V34M40 172H286" stroke="rgb(255 255 255/.3)" strokeWidth="1.5" /><path d="M46 158C96 150 112 60 156 58s62 78 122 70" stroke="rgb(56 189 248/.3)" strokeWidth="3" /><path className="l-draw" pathLength="1" d="M46 158C96 150 112 60 156 58s62 78 122 70" stroke="#38bdf8" strokeWidth="3" /><path className="l-draw l-late" pathLength="1" d="M108 172V94M210 172V96" stroke="#fbbf24" strokeWidth="2.5" /></svg>
      <span className="l-cur" style={v({ "--cc": "#38bdf8" })}>{t("welcome.bento.p1")}</span><span className="l-cur l-cur2" style={v({ "--cc": "#fbbf24" })}>{t("welcome.bento.p2")}</span>
    </div>
  );
}
