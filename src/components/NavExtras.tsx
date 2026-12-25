/** Parts of the navigation that load right after the first screen: the bottom of the sidebar and the phone's "More" drawer. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV } from "../db/db";
import { accountLabel } from "../moodle/institutions";
import { mmss, pauseFocus, resumeFocus, startFocus, useFocusRun } from "../planner/focusRun";
import { courseName } from "../courses/prefs";
import { getProfile } from "../profile";
import { toSetting } from "./toSetting";
import { ProfileAvatar } from "./ProfileAvatar";
import { getTheme, setTheme, type ThemeChoice } from "../theme";
import { useFocusTrap } from "./useFocusTrap";
import { AppIcon, IconBadge, type IconName } from "./ui/AppIcons";
import { FocusPill, LangSelect, NAV_GROUP, type NavProps } from "./AppNav";

function ThemeSwitch({ rail }: { rail?: boolean }) {
  const { t } = useTranslation();
  const [v, setV] = useState<ThemeChoice>(getTheme);
  const opts: { v: ThemeChoice; icon: IconName }[] = [{ v: "light", icon: "sun" }, { v: "dark", icon: "moon" }, { v: "system", icon: "monitor" }];
  if (rail) {
    const next = opts[(opts.findIndex((o) => o.v === v) + 1) % opts.length];
    return <button type="button" onClick={() => { setTheme(next.v); setV(next.v); }} title={`${t("look.theme")}: ${t(`look.${v}`)}`} aria-label={`${t("look.theme")}: ${t(`look.${v}`)}`}
      className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-slate-100"><AppIcon n={opts.find((o) => o.v === v)?.icon ?? "sun"} /></button>;
  }
  return (
    <div role="radiogroup" aria-label={t("look.theme")} className="flex rounded-lg bg-slate-100 p-0.5">
      {opts.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={v === o.v} title={t(`look.${o.v}`)} aria-label={t(`look.${o.v}`)}
          onClick={() => { setTheme(o.v); setV(o.v); }}
          className={`flex h-8 flex-1 items-center justify-center rounded-md text-sm transition ${v === o.v ? "bg-white shadow-sm" : "opacity-70 hover:opacity-100"}`}><AppIcon n={o.icon} /></button>
      ))}
    </div>
  );
}

/** The focus session at the bottom of the sidebar: start, pause and go on from any screen. */
function FocusCard() {
  const { t } = useTranslation();
  const { run, left } = useFocusRun();
  const course = useLiveQuery(async () => (run?.courseId ? db.courses.get(run.courseId) : undefined), [run?.courseId]);
  const on = !!run?.endsAt, act = t(!run ? "focus.start" : on ? "focus.pause" : "focus.resume");
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
        <span className="truncate">{t(!run ? "focus.idle" : !on ? "focus.paused" : run.phase === "rest" ? "focus.phase.rest" : "focus.active")}</span>
        {run && <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${run.phase === "rest" ? "bg-emerald-500" : "bg-sun"} ${on ? "animate-pulse" : "opacity-50"}`} />}
      </div>
      <div className="flex items-center justify-between gap-2">
        <a href="#/focus" title={t("focus.title")} className="flex items-center gap-2 rounded-full bg-navy px-3.5 py-1 text-sm font-semibold text-white"><AppIcon n="timer" className="text-sun" /><bdi dir="ltr" className="tabular-nums">{run ? mmss(left) : "25:00"}</bdi></a>
        <button type="button" title={act} aria-label={act} onClick={() => (!run ? startFocus({ workMin: 25, restMin: 5 }) : on ? pauseFocus() : resumeFocus())}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-700 transition hover:border-slate-300 hover:text-brand-700"><AppIcon n={on ? "pause" : "play"} /></button>
      </div>
      {course && <p className="truncate text-xs text-slate-500">{courseName(course)}</p>}
    </div>
  );
}

/** Only while a session is on: starting one is the Focus screen's job. */
const RunningFocus = () => (useFocusRun().run ? <FocusCard /> : null);

function useMe() {
  const { i18n } = useTranslation();
  return useLiveQuery(async () => {
    const [name, accounts, card] = await Promise.all([getKV<string>("settings.displayName", ""), db.accounts.toArray(), getProfile()]);
    const full = card.nick || name || accounts[0]?.fullname || "";
    return { name: full, card, place: card.status || accounts.map((a) => accountLabel(a, i18n.language)).join(", ") };
  }, [i18n.language]);
}

const EditProfile = ({ onClick }: { onClick?: () => void }) => { const { t } = useTranslation(); return <button type="button" data-edit-profile onClick={() => { onClick?.(); toSetting("profile"); }} className="flex min-h-10 w-full items-center gap-3 rounded-xl px-2 text-sm text-slate-600 transition hover:bg-slate-100"><IconBadge n="user" tone="sky" size={28} />{t("profile.edit")}</button>; };

/** The focus session, then who is signed in; the row opens the look, language and sign-out options. */
const Avatar = ({ me }: { me: ReturnType<typeof useMe> }) => <ProfileAvatar card={me?.card} name={me?.name ?? ""} />;

export default function SidebarFoot({ rail, active, status, attention, onLogout }: Pick<NavProps, "active" | "status" | "attention" | "onLogout"> & { rail: boolean }) {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const me = useMe();
  return (
    <div className="space-y-2 border-t border-slate-200 px-3 py-3">
      <button type="button" data-tour="assistant" onClick={() => dispatchEvent(new Event("havruta:feedback-open"))} aria-label={t("feedback.open")} title={t("feedback.open")}
        className={`flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-sm text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 ${rail ? "justify-center" : ""}`}><AppIcon n="help" className="text-lg" />{!rail && t("feedback.short")}</button>
      <div className={rail ? "space-y-2" : "flex gap-1"}>
        {([["settings", "gear"], ["news", "megaphone"]] as const).map(([id, icon]) => (
          <a key={id} href={`#/${id}`} aria-current={active(id) ? "page" : undefined} aria-label={t(`nav.${id}`)} title={rail ? t(`nav.${id}`) : undefined}
            className={`flex min-h-10 min-w-0 items-center gap-2 rounded-xl px-2 text-sm transition ${active(id) ? "nav-on font-semibold" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"} ${rail ? "justify-center" : ""}`}><AppIcon n={icon} className="shrink-0 text-lg" />{!rail && <span className="truncate">{t(`nav.${id}`)}</span>}</a>
        ))}
      </div>
      {!rail && <RunningFocus />}
      {attention && !rail && !more && <div className="flex items-center justify-between gap-2 px-1 text-xs">{status}</div>}
      {more && (
        <div id="nav-profile" className="space-y-2">
          {!rail && <div className="flex items-center justify-between gap-2 px-1 text-xs">{status}</div>}
          {!rail && <EditProfile />}
          <ThemeSwitch rail={rail} />
          {!rail && <LangSelect className="w-full" />}
          {onLogout && (
            <button type="button" onClick={onLogout} title={t("nav.lockHint")}
              className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-2 text-sm text-slate-600 transition hover:bg-slate-100 ${rail ? "justify-center" : ""}`}>
              <IconBadge n="logout" tone="rose" size={28} />{rail ? <span className="sr-only">{t("nav.lock")}</span> : t("nav.lock")}
            </button>
          )}
        </div>
      )}
      <button type="button" onClick={() => setMore(!more)} aria-expanded={more} title={t("nav.profile")} aria-label={`${me?.name ? `${me.name}. ` : ""}${t("nav.profile")}`}
        className={`flex w-full items-center gap-2.5 rounded-xl p-1 text-start transition hover:bg-slate-100 ${rail ? "justify-center" : ""}`}>
        <Avatar me={me} />
        {!rail && <><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{me?.name || t("app.name")}</span>{me?.place && <span className="block truncate text-xs text-slate-500">{me.place}</span>}</span>
          <AppIcon n="chevron" className={`me-1 text-slate-400 transition ${more ? "" : "rotate-180"}`} /></>}
      </button>
    </div>
  );
}

export function MoreDrawer({ items, active, badge, onSearch, onLogout, status, onClose }: NavProps & { onClose: () => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null), me = useMe();
  useFocusTrap(box, true, onClose);
  useEffect(() => {
    const close = () => onClose();
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 md:hidden" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={t("nav.more")} tabIndex={-1}
        className="max-h-[85dvh] w-full animate-fade-up space-y-3 overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl [animation-duration:.2s]" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div className="mx-auto h-1 w-10 rounded-full bg-slate-300" aria-hidden />
        <div className="flex items-center gap-2.5">
          <Avatar me={me} />
          {me?.name && <span className="min-w-0 max-w-[40%]"><span className="block truncate text-sm font-semibold text-slate-900">{me.name}</span>{me.place && <span className="block truncate text-xs text-slate-500">{me.place}</span>}</span>}
          <button type="button" onClick={() => { onClose(); onSearch(); }} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm text-slate-500"><AppIcon n="search" /> <span className="truncate">{t("nav.search")}</span></button>
        </div>
        {(["main", "tools", "degree"] as const).map((g) => {
          const list = items.filter((n) => n.group === g); if (!list.length) return null;
          return <div key={g} role="group" aria-label={g === "main" ? undefined : t(NAV_GROUP[g])}>
            {g !== "main" && <div className="px-1 pb-1 text-xs font-semibold text-slate-500">{t(NAV_GROUP[g])}</div>}
            {/* Four in a row, like the bar below; three fill the row by themselves. */}
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${list.length === 3 ? 3 : 4}, minmax(0, 1fr))` }}>
              {list.map((n) => (
                <a key={n.id} href={`#/${n.id}`} aria-current={active(n.id) ? "page" : undefined}
                  className={`relative flex min-h-[4.25rem] flex-col items-center gap-1 rounded-xl px-0.5 pb-1 pt-2 text-center text-[11px] leading-tight transition ${active(n.id) ? "bg-brand-50 font-semibold text-brand-700 ring-1 ring-brand-200" : "bg-slate-50 text-slate-700 hover:bg-slate-100"}`}>
                  <IconBadge n={n.icon} tone={n.tone} size={30} className="text-base" />{n.label}
                  {n.id === "focus" ? <FocusPill compact /> : badge(n.id) ? <span className="absolute end-1.5 top-1.5">{badge(n.id)}</span> : null}
                </a>
              ))}
            </div></div>;
        })}
        <div className="flex gap-1">
          <EditProfile onClick={onClose} />
          <a href="#/news" aria-current={active("news") ? "page" : undefined} className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-2 text-sm transition hover:bg-slate-100 ${active("news") ? "font-semibold text-brand-700" : "text-slate-600"}`}><IconBadge n="megaphone" tone="rose" size={28} />{t("nav.news")}</a>
          {items.filter((n) => n.group === "end").map((n) => <a key={n.id} href={`#/${n.id}`} aria-current={active(n.id) ? "page" : undefined} className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-2 text-sm transition hover:bg-slate-100 ${active(n.id) ? "font-semibold text-brand-700" : "text-slate-600"}`}><IconBadge n={n.icon} tone={n.tone} size={28} /><span className="min-w-0 truncate">{n.label}</span></a>)}
        </div>
        <div className="flex items-center gap-2"><div className="flex-1"><ThemeSwitch /></div><LangSelect /></div>
        <div className="flex items-center justify-between gap-2 text-xs">{status}</div>
        {onLogout && <button type="button" onClick={() => { onClose(); onLogout(); }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-100 text-sm text-slate-700"><AppIcon n="logout" /> {t("nav.lock")}</button>}
      </div>
    </div>,
    document.body,
  );
}
