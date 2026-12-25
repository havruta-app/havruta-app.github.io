/** Below the landing's first screen: working samples of the app, then the full list, how to start, and staff. */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useReveal } from "../components/fx";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
import type { Tone } from "../components/ui/palette";
import { INSTITUTIONS } from "../moodle/institutions";
import { Cipher } from "./Stage";

const v = (o: Record<string, string | number>) => o as CSSProperties;
const MORE = "courses book sky,reminders alarm amber,exams target rose,ai sparkles violet,rooms headphones teal,feed chat mint,mail mail sky,cloud cloud violet".split(",").map((x) => x.split(" "));
const Tile = ({ w, title, body, children, i = 0 }: { w: string; title: string; body: string; children: ReactNode; i?: number }) => (
  <article className={`l-tile l-in reveal spot ${w}`} style={v({ "--d": `${i * 90}ms` })}><h3 className="text-xl sm:text-2xl">{title}</h3><p className="mt-1.5 max-w-lg text-base">{body}</p>{children}</article>
);

function Average() {
  const { t } = useTranslation();
  const R = 52, L = 2 * Math.PI * R;
  return (
    <div className="mt-6 grid flex-1 grid-cols-1 items-center gap-6 l-g4">
      <div className="relative mx-auto h-40 w-40">
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90 l-glow" aria-hidden><defs><linearGradient id="l-a" x1="1" y1="0" x2="0" y2="1"><stop stopColor="#fbbf24" /><stop offset=".5" stopColor="#38bdf8" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs>
          <circle cx="60" cy="60" r={R} fill="none" stroke="var(--line)" strokeWidth="8" /><circle cx="60" cy="60" r={R} fill="none" stroke="url(#l-a)" strokeWidth="8" strokeLinecap="round" strokeDasharray={L} className="l-arc" style={{ strokeDashoffset: L * (1 - 0.884) }} /></svg>
        <div className="absolute inset-0 grid place-content-center text-center"><b className="text-4xl tracking-tight l-i">88.4</b><span className="text-xs l-m">{t("welcome.bento.avg")}</span></div>
      </div>
      <div className="grid gap-3">{([["calc", 91, "#f59e0b"], ["ds", 94, "#f43f5e"], ["sig", 78, "#8b5cf6"], ["phys", 86, "#3b82f6"]] as const).map(([k, n, c], i) => (
        <div key={k} className="grid l-g6 items-center gap-x-3 text-sm"><span className="truncate font-medium l-i">{t(`welcome.course.${k}`)}</span><b className="text-end l-i">{n}</b>
          <span className="col-span-2 mt-1 h-1.5 overflow-hidden rounded-full l-bl"><i className="l-grow block h-full rounded-full" style={v({ width: `${n}%`, background: c, "--d": `${250 + i * 110}ms` })} /></span></div>))}</div>
    </div>
  );
}

function VaultTile() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <button type="button" aria-pressed={open} onClick={() => setOpen(!open)} onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(true)} onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)} className="mt-6 grid flex-1 place-items-center gap-5 rounded-2xl text-center">
      <span className="l-rings" style={v({ "--s": "11rem", "--rc": open ? "#f5b82e" : "#38bdf8" })} aria-hidden>{[0, 1, 2].map((n) => <i key={n} style={v({ "--n": n })} />)}<b><AppIcon n={open ? "key" : "lock"} /></b></span>
      <span className="max-w-full truncate rounded-xl l-bl px-4 py-2 text-sm font-medium l-i"><Cipher text={t("welcome.bento.secret")} locked={!open} /></span>
    </button>
  );
}

function Flash() {
  const { t } = useTranslation();
  const [flip, setFlip] = useState(false);
  return (
    <div className="mt-6 flex flex-1 flex-col justify-end gap-3">
      <button type="button" aria-pressed={flip} onClick={() => setFlip(!flip)} className="l-flip">
        <span className="l-navy text-white" aria-hidden={flip}><b className="text-lg">{t("welcome.bento.q")}</b><small className="l-t2">{t("welcome.bento.tap")}</small></span>
        <span className="l-bgold l-ink" aria-hidden={!flip}><b className="text-lg">{t("welcome.bento.a")}</b></span>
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

export default function Bento({ actions }: { actions: ReactNode }) {
  const { t } = useTranslation();
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className="flex flex-col gap-24 sm:gap-32">
      <section aria-labelledby="l-what" className="grid gap-8">
        <h2 id="l-what" className="reveal max-w-3xl">{t("welcome.bento.title")}</h2>
        <div className="l-bento">
          <Tile w="l-w7" title={t("welcome.bento.gradesT")} body={t("welcome.bento.gradesB")}><Average /></Tile>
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
