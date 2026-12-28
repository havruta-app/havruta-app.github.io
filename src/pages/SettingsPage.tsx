/** Settings: six categories beside one column of rows that open (settings/map.ts says where everything is), and a search over all of it. */
import { typed } from "../components/secret";
import { useLiveQuery } from "dexie-react-hooks";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CloudSettings, providerLabel } from "../components/CloudSettings";
import { CoursePrefsCard } from "../components/CourseNameEdit";
import { DebugLogCard } from "../components/DebugLogCard";
import { AnimatedLogo } from "../components/fx";
import { HiddenCourses, RemovedCourses } from "../components/HiddenCourses";
import { LiveCalendar } from "../components/LiveCalendar";
import { LocalBackupCard } from "../components/LocalBackup";
import { LookSettings } from "../components/LookSettings";
import { MoodleCheck } from "../components/MoodleCheck";
import { NetworkCheck } from "../components/NetworkCheck";
import { OutboxCard } from "../components/OutboxCard";
import { PairPhoneCard } from "../components/Pairing";
import { ProfileCard } from "../components/ProfileCard";
import { ReminderSettings } from "../components/Reminders";
import { StorageCard } from "../components/StorageCard";
import { StuckHelp } from "../components/StuckHelp";
import { toSetting } from "../components/toSetting";
import { Field, formatDate, Input, PageTitle, Select } from "../components/ui";
import { AppIcon, IconBadge, type IconName } from "../components/ui/AppIcons";
import type { Tone } from "../components/ui/palette";
import { UsageCard } from "../components/UsageCard";
import { vault } from "../crypto/vault";
import { PROVIDERS } from "../cloud";
import { db, getKV } from "../db/db";
import { isDemo } from "../demo/mode";
import { LANGUAGES, setLanguage } from "../i18n";
import { getLlmSettings, keyName } from "../llm/client";
import { MODULES, setModule, useModulesOff } from "../modules";
import { Advanced } from "../settings/Advanced";
import { AiSettings } from "../settings/AiSettings";
import { AppSettings } from "../settings/AppSettings";
import { Danger, LearnedCard, PlainFile } from "../settings/Data";
import { Institutions } from "../settings/Institutions";
import { askedBy, CATS, find, placeOf, type FoldDef } from "../settings/map";
import "../settings/settings.css";
import { VaultSettings } from "../settings/VaultSettings";
import { getMeta } from "../sync/device";
import type { Manifest } from "../sync/manifest";
import { startTour } from "../tour/state";
import { usePane } from "../workspace/pane";

const SessionSettings = lazy(() => import("../components/SessionMode").then((m) => ({ default: m.SessionSettings })));
const GoogleSync = lazy(() => import("../components/GoogleSync"));
const NotifyCenter = lazy(() => import("../components/NotifyCenter"));
const WhatsNewDialog = lazy(() => import("../version/WhatsNew").then((m) => ({ default: m.WhatsNewDialog })));
const NotesAppsCard = lazy(() => import("../components/NotesApps").then((m) => ({ default: m.NotesAppsCard })));
const MyDevices = lazy(() => import("../sync/MyDevices"));

const CAT_KEY = "havruta.settings.cat", FOLDS_KEY = "havruta.settings.folds";
const keep = (s: Storage | undefined, k: string, v: string) => { try { s?.setItem(k, v); } catch { /* storage is blocked: remembered only while the page is open */ } };
const read = (f: () => string | null) => { try { return f(); } catch { return null; } };
const BIG = 28;

/** One line about the state of each fold, so most visits end without opening anything. */
function useStates(): Record<string, string | undefined> {
  const { t, i18n } = useTranslation();
  const d = useLiveQuery(async () => {
    const [accounts, courses, active, last, m, me, outbox, learned, llm, pin] = await Promise.all([db.accounts.toArray(), db.courses.count(), getKV<string | null>("cloud.active", null), getKV("cloud.lastSync", 0), getMeta<Manifest | null>("manifest", null), getMeta("officeMode", false), db.outbox.count(), db.algoFeedback.count(), getLlmSettings(), db.kv.get("vault.meta")]);
    return { accounts, courses, active, last, devices: m ? Object.values(m.devices).filter((x) => !x.revokedAt && !x.leftAt).length : 0, office: me, outbox, learned, provider: llm.provider, key: !!(await vault.get(keyName(llm.provider)).catch(() => null)), pin: !!pin, recovery: await vault.hasRecovery() };
  }, []);
  if (!d) return {};
  const p = PROVIDERS.find((x) => x.id === d.active), s = (k: string, o: Record<string, unknown> = {}) => t(`settings.state.${k}`, o) as string;
  return {
    moodle: d.accounts.length ? d.accounts.some((a) => a.status === "expired" && !a.authMode) ? s("expired") : s("accounts", { count: d.accounts.length }) : s("noAccounts"),
    courses: d.courses ? s("courses", { count: d.courses }) : undefined,
    cloud: p ? [providerLabel(p, t), d.last ? t("settings.lastSync", { date: formatDate(d.last, i18n.language) }) : ""].filter(Boolean).join(" · ") : s("noCloud"),
    devices: d.devices ? [s("devices", { count: d.devices }), d.office && t("devices.office")].filter(Boolean).join(" · ") : undefined,
    outbox: s(d.outbox ? "outbox" : "outboxNone", { count: d.outbox }), ai: s(d.key ? "aiOn" : "aiOff", { name: { anthropic: "Claude", openai: "OpenAI", gemini: "Gemini" }[d.provider] }),
    learned: d.learned ? t("learned.count", { count: d.learned }) : undefined, recovery: d.pin ? s(d.recovery ? "recoveryOn" : "recoveryOff") : undefined,
  };
}

function Fold({ f, open, state, onToggle, own = true, children }: { f: FoldDef; open: boolean; state?: string; onToggle: () => void; /** Holds one card, whose title is the fold's own. */ own?: boolean; children: ReactNode }) {
  const { t } = useTranslation(), at = `set-${f.id}`;
  return (
    <section id={at} aria-labelledby={`${at}-h`} className="scroll-mt-28">
      <h2 id={`${at}-h`} className="m-0">
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={`${at}-body`} className="row flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-start">
          <span className={`text-lg ${f.id === "data" ? "text-red-700" : "text-slate-500"}`}><AppIcon n={f.icon} /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-slate-900">{t(`settings.folds.${f.id}.title`)}</span>
            <span data-fold-state className="block truncate text-xs font-normal text-slate-500 tabular-nums">{state ?? t(`settings.folds.${f.id}.desc`)}</span>
          </span>
          <span aria-hidden className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}><AppIcon n="chevron" /></span>
        </button>
      </h2>
      {open && <div id={`${at}-body`} data-own={own || undefined} className="set-body">{children}</div>}
    </section>
  );
}

function Courses() {
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [], { t } = useTranslation();
  return <>{courses.length ? <CoursePrefsCard courses={courses} /> : <p className="text-sm text-slate-500">{t("dash.noCourses")}</p>}<HiddenCourses courses={courses} /><RemovedCourses /></>;
}
function Modules() {
  const { t } = useTranslation(), off = useModulesOff();
  const link = (href: string, icon: IconName, title: string, sub: string) => <a href={href} className="row flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5 text-sm"><AppIcon n={icon} /><span className="min-w-0 flex-1"><span className="block font-medium text-slate-900">{title}</span><span className="block text-xs text-slate-500">{sub}</span></span></a>;
  return <>
    <div className="space-y-2"><p className="text-xs text-slate-500">{t("modules.hint")}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2">{MODULES.map((m) => <label key={m} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={!off.includes(m)} onChange={(e) => void setModule(m, e.target.checked)} />{t(`modules.${m}`)}</label>)}</div></div>
    <div>{link("#/campus", "building", t("campus.title"), t("campus.settings"))}{!off.includes("hours") && link("#/hours", "users", t("hours.title"), t("hours.setSub"))}{!off.includes("miluim") && link("#/miluim", "medal", t("miluim.title"), t("miluim.setSub"))}</div>
  </>;
}
/** To a setting that lives elsewhere: said once, quietly, instead of being there twice. */
const See = ({ to, k }: { to: string; k: string }) => { const { t } = useTranslation(); return <p className="text-xs text-slate-500">{t(`settings.see.${k}`)} <button type="button" className="act" onClick={() => toSetting(to)}>{t(`settings.folds.${to}.title`)}</button></p>; };

function Inside({ id }: { id: string }) {
  const { t, i18n } = useTranslation(), wait = (x: ReactNode) => <Suspense fallback={<p role="status" className="text-sm text-slate-500">{t("common.loading")}</p>}>{x}</Suspense>;
  switch (id) {
    case "profile": return <ProfileCard />;
    case "look": return <div className="space-y-4">
      <Field label={<><AppIcon n="globe" /> {t("settings.language")}</>}><Select value={i18n.language} onChange={(e) => void setLanguage(e.target.value)}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</Select></Field>
      <LookSettings /></div>;
    case "app": return <AppSettings />;
    case "moodle": return <><Institutions />{wait(<SessionSettings />)}</>;
    case "courses": return <Courses />;
    case "modules": return <Modules />;
    case "checks": return <><MoodleCheck /><NetworkCheck /><DebugLogCard /></>;
    case "outbox": return <OutboxCard />;
    case "advanced": return <Advanced />;
    case "cloud": return <><CloudSettings /><See to="localbackup" k="backup" /></>;
    case "google": return wait(<GoogleSync compact />);
    case "devices": return <>{wait(<MyDevices />)}<See to="recovery" k="code" /><See to="data" k="leave" /></>;
    case "pair": return <PairPhoneCard />;
    case "reminders": return wait(<NotifyCenter />);
    case "remindtimes": return <ReminderSettings />;
    case "livecal": return <LiveCalendar />;
    case "ai": return <AiSettings />;
    case "notesapps": return wait(<NotesAppsCard />);
    case "learned": return <><div data-learned-card><LearnedCard /></div><a href="#/cards" className="row flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm font-medium text-slate-900"><AppIcon n="layers" />{t("settings.cardsLink")}</a></>;
    case "recovery": return <VaultSettings />;
    case "localbackup": return <><LocalBackupCard /><PlainFile /></>;
    case "storage": return <StorageCard />;
    case "usage": return <UsageCard />;
    case "data": return <Danger />;
  }
  return null;
}
/** Folds that hold one card, whose title would only repeat the fold's. */
const MANY = ["moodle", "courses", "checks", "localbackup", "recovery"];

export function SettingsPage() {
  const { t } = useTranslation(), pane = usePane(), states = useStates(), top = useRef<HTMLDivElement>(null), rail = useRef<HTMLElement>(null), [news, setNews] = useState(false), [q, setQ] = useState("");
  const [cat, setCat] = useState(() => askedBy(pane.hash())?.cat ?? read(() => sessionStorage.getItem(CAT_KEY)) ?? CATS[0].id);
  const [folds, setFolds] = useState<Record<string, boolean>>(() => { try { const v: unknown = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, boolean> : {}; } catch { return {}; } });
  const now = CATS.find((c) => c.id === cat) ?? CATS[0], isOpen = (f: FoldDef) => folds[f.id] ?? !!f.open;
  const show = (id: string) => { setCat(id); keep(globalThis.sessionStorage, CAT_KEY, id); };
  const set = (id: string, open: boolean) => setFolds((cur) => { const next = { ...cur, [id]: open }; keep(globalThis.localStorage, FOLDS_KEY, JSON.stringify(next)); return next; });
  const reach = (to: { cat: string; fold?: string }) => {
    setQ(""); show(to.cat); if (!to.fold) return; const id = to.fold; set(id, true);
    setTimeout(() => { const el = document.getElementById(`set-${id}`); el?.scrollIntoView({ behavior: "smooth", block: "start" }); el?.classList.add("set-flash"); setTimeout(() => el?.classList.remove("set-flash"), 1700); }, 250);
  };
  // Other screens ask for a setting ("set-cloud", or a link to #/settings#set-cloud): its category and its fold open, and it scrolls into view.
  useEffect(() => {
    const jump = () => {
      const id = read(() => sessionStorage.getItem("havruta.scrollTo")), to = id ? placeOf(id) : askedBy(pane.hash()); if (id) sessionStorage.removeItem("havruta.scrollTo");
      if (to) reach(to);
    };
    jump(); addEventListener("havruta:settings-jump", jump); const off = pane.listen(jump);
    return () => { removeEventListener("havruta:settings-jump", jump); off(); };
  }, []);
  useEffect(() => { const el = rail.current?.querySelector<HTMLElement>("[aria-current]"), box = rail.current; if (el && box && box.scrollWidth > box.clientWidth) { const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(); box.scrollBy({ left: a.left + a.width / 2 - b.left - b.width / 2 }); } }, [cat]);
  const pick = (id: string) => { setQ(""); show(id); const y = top.current?.getBoundingClientRect().top ?? 0; if (y < 0) top.current?.scrollIntoView({ block: "start" }); };

  const hits = q.trim() ? find(q, t) : null, fold = (f: FoldDef) => (f.id === "devices" && isDemo() ? null : <Fold key={f.id} f={f} open={isOpen(f)} state={states[f.id]} own={!MANY.includes(f.id)} onToggle={() => set(f.id, !isOpen(f))}><Inside id={f.id} /></Fold>);
  const box = (list: ReactNode, id?: string) => <div key={id} id={id} className="rows">{list}</div>, by = (...ids: string[]) => now.folds.filter((f) => ids.includes(f.id)).map(fold), rest = (...ids: string[]) => now.folds.filter((f) => !ids.includes(f.id)).map(fold);
  return (
    <div className="set space-y-4">
      <div ref={top} className="flex scroll-mt-28 flex-wrap items-center gap-3">
        <PageTitle n="gear" tone="slate" className="flex-1">{t("settings.title")}</PageTitle>
        <Input type="search" data-settings-search autoComplete="off" value={q} onChange={(e) => { if (typed(e)) setQ(e.target.value); }} onKeyDown={(e) => { if (e.key === "Escape") setQ(""); if (e.key === "Enter" && hits?.[0]) reach(hits[0]); }} placeholder={t("settings.search")} aria-label={t("settings.search")} className="!w-full sm:!w-64" />
      </div>
      <div className="set-grid">
        <nav ref={rail} aria-label={t("settings.title")} className="set-rail">
          {CATS.map((c) => <button key={c.id} type="button" data-cat={c.id} aria-current={!hits && c.id === now.id ? "true" : undefined} onClick={() => pick(c.id)}><IconBadge n={c.icon as IconName} tone={c.tone as Tone} size={BIG} /><span>{t(`settings.cats.${c.id}`)}</span></button>)}
        </nav>
        <div className="min-w-0 space-y-4">
          {hits ? <section data-settings-hits aria-live="polite" className="card overflow-hidden rounded-2xl bg-white shadow-sm">
            {hits.length ? <ul className="rows">{hits.map((h) => <li key={`${h.fold} ${h.label}`} className="row"><button type="button" onClick={() => reach(h)} className="flex min-h-14 w-full flex-col justify-center px-4 py-2 text-start"><span className="font-medium text-slate-900">{h.label}</span><span className="text-xs text-slate-500">{[t(`settings.cats.${h.cat}`), h.in].filter(Boolean).join(" · ")}</span></button></li>)}</ul> : <p className="p-4 text-sm text-slate-600">{t("settings.noHits")}</p>}
          </section> : <div className="card rows overflow-hidden rounded-2xl bg-white shadow-sm" data-settings-cat={now.id}>
            {now.id === "general" ? <>{box(by("profile"), "grp-profile")}{rest("profile")}</> : now.id === "moodle" ? <>{by("moodle")}{box(by("courses", "modules"), "grp-courses")}{rest("moodle", "courses", "modules")}</> : now.folds.map(fold)}
          </div>}
          {!hits && now.id === "general" && <About onNews={() => setNews(true)} />}
        </div>
      </div>
      {news && <Suspense fallback={null}><WhatsNewDialog onClose={() => setNews(false)} /></Suspense>}
    </div>
  );
}

function About({ onNews }: { onNews: () => void }) {
  const { t } = useTranslation();
  return (
    <section className="space-y-2 px-4 py-6 text-center">
      <AnimatedLogo size={40} className="mx-auto" />
      <h2 className="font-semibold">{t("settings.about")}</h2>
      <p className="text-sm text-slate-600">{t("settings.aboutBody")}</p>
      <p className="text-xs text-slate-500" dir="ltr">{t("settings.version")}: {__RELEASE__} ({__APP_VERSION__})</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => { location.hash = "#/"; setTimeout(startTour, 300); }} className="act"><AppIcon n="compass" /> {t("tour.replay")}</button>
        <button type="button" onClick={onNews} className="act"><AppIcon n="sparkles" /> {t("whatsNew.title")}</button>
      </div>
      <StuckHelp className="mt-2" />
    </section>
  );
}
