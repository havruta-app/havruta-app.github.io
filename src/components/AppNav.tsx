/**
 * The app's navigation.
 * - Desktop: a sidebar on the start edge (right in Hebrew), collapsible to an icon rail.
 * - Phone: a bottom bar with the four main places and "More", which opens a drawer with the rest.
 * The focus timer shows a small live countdown next to its item while a session runs.
 */
import { Fragment, Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage } from "../i18n";
import { mmss, useFocusRun } from "../planner/focusRun";
import { AnimatedLogo } from "./fx";
import { AppIcon, type IconName } from "./ui/AppIcons";
import { toneVars, type Tone } from "./ui/palette";

const SidebarFoot = lazy(() => import("./NavExtras"));
const MoreDrawer = lazy(() => import("./NavExtras").then((m) => ({ default: m.MoreDrawer })));

export interface NavItem { id: string; label: string; icon: IconName; tone: Tone; group: "main" | "tools" | "degree" | "end" }

/** The icon of a menu item: a plain colored stroke, and a lit square once its screen is open. */
const NavIcon = ({ n, tone }: { n: IconName; tone: Tone }) => <span aria-hidden className="nav-i" style={toneVars(tone)}><AppIcon n={n} /></span>;

export const NAV_GROUP = { tools: "nav.tools", degree: "nav.degreeGroup" } as const;
const COLLAPSE_KEY = "havruta.sidebar.collapsed";
export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** The live countdown pill, e.g. 18:42 (green during a break). */
/** The running focus timer. With `link`, also the way to it; nothing at all is drawn (or reached with Tab) while no timer runs. */
export function FocusPill({ compact = false, link = false }: { compact?: boolean; link?: boolean }) {
  const { t } = useTranslation();
  const { run, left } = useFocusRun();
  if (!run) return null;
  const pill = (
    <span dir="ltr" title={t(`focus.phase.${run.phase}`)}
      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${run.phase === "rest" ? "bg-emerald-50 text-emerald-700" : "bg-brand-50 text-brand-700"} ${run.endsAt ? "" : "opacity-60"}`}>
      {!compact && <span aria-hidden>{run.endsAt ? <AppIcon n="timer" /> : <AppIcon n="pause" />}</span>}{mmss(left)}
    </span>
  );
  return link ? <a href="#/focus" className="no-underline" aria-label={`${t("focus.title")}: ${t(`focus.phase.${run.phase}`)}`}>{pill}</a> : pill;
}

function RailDot() {
  const { run } = useFocusRun();
  return run ? <span className={`absolute end-1.5 top-1.5 h-2.5 w-2.5 rounded-full ${run.phase === "rest" ? "bg-emerald-500" : "bg-brand-600"} ${run.endsAt ? "animate-pulse" : ""}`} aria-hidden /> : null;
}

/** Choosing the language, always with the globe, so it is recognised in any language. */
function LangSelect({ className = "" }: { className?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <span className={`relative inline-flex items-center ${className}`}>
      <AppIcon n="globe" className="pointer-events-none absolute start-2 text-base text-slate-500" />
      <select aria-label={t("settings.language")} title={t("settings.language")} value={i18n.language} onChange={(e) => void setLanguage(e.target.value)}
        className="min-h-10 w-full rounded-lg border border-slate-200 bg-white pe-2 ps-8 text-sm">
        {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
    </span>
  );
}

export interface NavProps {
  items: NavItem[];
  active: (id: string) => boolean;
  badge: (id: string) => ReactNode;
  onSearch: () => void;
  onLogout?: () => void;
  status: ReactNode;
  /** Offline, or something is waiting to be sent: the status shows without opening the profile. */
  attention?: boolean;
  /** Split view: the sidebar folds to icons on windows under 1600px, and opens again afterwards. */
  narrow?: boolean;
}

export function Sidebar({ items, active, badge, onLogout, status, attention, narrow }: NavProps) {
  const { t } = useTranslation();
  const [folded, setFolded] = useState(() => localStorage.getItem(COLLAPSE_KEY) === "1");
  const [opened, setOpened] = useState(false); // opened by hand during split view
  useEffect(() => { if (!narrow) setOpened(false); }, [narrow]);
  const tight = !!narrow && innerWidth < 1600, rail = tight ? !opened : folded;
  const toggle = () => { if (tight) { setOpened(!opened); return; } setFolded(!folded); localStorage.setItem(COLLAPSE_KEY, folded ? "0" : "1"); };
  const link = (n: NavItem) => {
    const on = active(n.id), b = badge(n.id);
    return (
      <a key={n.id} href={`#/${n.id}`} aria-current={on ? "page" : undefined} title={rail ? n.label : undefined}
        className={`relative flex min-h-9 [@media(max-height:860px)]:min-h-8 items-center gap-2.5 rounded-xl px-2.5 text-sm transition ${on ? "nav-on font-semibold" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"} ${rail ? "justify-center" : ""}`}>
        <NavIcon n={n.icon} tone={n.tone} />
        {rail ? <span className="sr-only">{n.label}</span> : <span className="min-w-0 flex-1 truncate">{n.label}</span>}
        {n.id === "focus" && rail ? <RailDot /> : rail ? (b ? <span className="absolute end-1 top-0.5">{b}</span> : null) : b}
      </a>
    );
  };
  const iconBtn = "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800";
  return (
    <aside className={`sticky top-0 hidden h-dvh shrink-0 flex-col glass border-e border-slate-200/70 transition-[width] duration-200 md:flex ${rail ? "w-[68px]" : "w-60"}`}>
      <div className={`flex items-center gap-0.5 px-3 pb-3 pt-4 ${rail ? "flex-col gap-2" : ""}`}>
        <a href="#/" className="group flex min-h-10 min-w-0 flex-1 items-center gap-2.5">
          <AnimatedLogo size={34} animate={false} className="shrink-0 transition group-hover:scale-105" />
          {!rail && <span className="min-w-0"><span className="block truncate text-lg font-extrabold leading-tight text-slate-900">{t("app.name")}</span><span className="block truncate text-xs text-slate-500">{t("nav.space")}</span></span>}
        </a>
        <button type="button" onClick={toggle} aria-label={rail ? t("nav.expand") : t("nav.collapse")} title={rail ? t("nav.expand") : t("nav.collapse")} className={iconBtn}>
          <AppIcon n={rail ? "next" : "prev"} />
        </button>
      </div>
      <nav aria-label={t("nav.main")} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 py-1 [scrollbar-width:thin]">
        {(["main", "tools", "degree", "end"] as const).map((g) => {
          const list = items.filter((n) => n.group === g); if (!list.length) return null;
          return <Fragment key={g}>
            {g !== "main" && g !== "end" && <div className="px-2 pb-0.5 pt-2 text-[11px] font-semibold text-slate-400">{rail ? <span className="block border-t border-slate-200" aria-hidden /> : t(NAV_GROUP[g])}</div>}
            {list.map(link)}
          </Fragment>;
        })}
      </nav>
      <Suspense fallback={<div className="h-[208px] border-t border-slate-200" />}><SidebarFoot rail={rail} active={active} status={status} attention={attention} onLogout={onLogout} /></Suspense>
    </aside>
  );
}

/** Phone: four main places and "More". */
export function BottomNav({ items, active, badge, onSearch, onLogout, status }: NavProps) {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const first = ["", "courses", "calendar", "grades"];
  const main = first.map((id) => items.find((n) => n.id === id)).filter(Boolean) as NavItem[];
  const rest = items.filter((n) => !first.includes(n.id));
  const here = rest.find((n) => active(n.id)), moreActive = !!here || active("news"); // a screen from the menu shows its own icon there
  const { run } = useFocusRun();
  const tab = "relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] transition";
  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-20 glass border-t border-slate-200/70 pb-[env(safe-area-inset-bottom)] md:hidden print:hidden" aria-label={t("nav.main")}>
        <div className="mx-auto flex max-w-md justify-around">
          {main.map((n) => (
            <a key={n.id} href={`#/${n.id}`} aria-current={active(n.id) ? "page" : undefined} className={`${tab} ${active(n.id) ? "font-semibold text-brand-700" : "text-slate-500"}`}>
              <span className={`relative rounded-xl px-2.5 py-0.5 transition ${active(n.id) ? "nav-on nav-tab" : ""}`}><NavIcon n={n.icon} tone={n.tone} />
                {badge(n.id) ? <span className="absolute end-0 -top-1">{badge(n.id)}</span> : null}</span>
              {n.label}
            </a>
          ))}
          <button type="button" onClick={() => setMore(true)} aria-expanded={more} aria-haspopup="dialog" className={`${tab} ${moreActive ? "font-semibold text-brand-700" : "text-slate-500"}`}>
            <span className={`relative rounded-xl px-2.5 py-0.5 ${moreActive ? "nav-on nav-tab" : ""}`} aria-hidden><NavIcon n={here?.icon ?? "menu"} tone={here?.tone ?? "slate"} />{run && <span className="absolute end-0 -top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-brand-600" />}</span>
            {t("nav.more")}
          </button>
        </div>
      </nav>
      {more && <Suspense fallback={null}><MoreDrawer items={rest} active={active} badge={badge} onSearch={onSearch} onLogout={onLogout} status={status} onClose={() => setMore(false)} /></Suspense>}
    </>
  );
}

export { LangSelect };
