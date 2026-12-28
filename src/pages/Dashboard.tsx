import { usePane } from "../workspace/pane";
import { courseName, isHidden, setHidden, useCoursePrefs } from "../courses/prefs";
import { HiddenCourses } from "../components/HiddenCourses";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Hold, Settle } from "../components/settle";
import { FIRST_SYNC, type FirstSync } from "../moodle/firstSync";
import { isDemo } from "../demo/mode";
import { SemesterFolds } from "../components/SemesterFolds";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, dropOrphanCourses, getKV, setKV } from "../db/db";
import { accountLabel } from "../moodle/institutions";
import { removeAccount, syncAccount } from "../moodle/sync";
import { Alert, Button, Card, formatDate, PageTitle } from "../components/ui";
import { go } from "../components/hooks";
import { RoleBadge } from "../components/RoleBadge";
import { useOverrides } from "../components/Reminders";
import { CourseAvatar, courseLook, greetingKey } from "../components/look";
import { ColorButton, colorTarget } from "../components/CourseColor";
import { getProfile } from "../profile";
import { toast } from "../components/fx";
import { AuthExpiredError } from "../moodle/client";
import { startReconnect, syncErrorText } from "../components/syncErrors";
import { timeLeftText, upcoming, type DueItem } from "../reminders";
import type { Account, Course } from "../db/db";
import { isLocalCourse } from "../courses/local";
import { AddLocalCourse, ImportFileButton } from "../components/PersonalCourses";
import { track } from "../usageLazy";
import { AppIcon } from "../components/ui/AppIcons";
import { Duo } from "../components/ui/Duo";
import { useLens } from "../grades/degreeStore";
import { DegreeSwitch, DegreeTag, DegreesButton, SemestersButton } from "../components/Degrees";
import { Greeting } from "../greeting/Greeting";
import { currentSemester, semLabel, teachingWeek } from "../util/semester";
import "../components/touches.css";

const FirstSyncCard = lazy(() => import("../components/FirstSyncCard"));
const SessionPill = lazy(() => import("../components/SessionMode").then((m) => ({ default: m.SessionPill })));
const CalendarNudge = lazy(() => import("../components/NotifyCenter").then((m) => ({ default: m.CalendarNudge })));
const ResumePill = lazy(() => import("../sync/ResumePill"));
const CloudNudge = lazy(() => import("../components/CloudNudge"));
const Briefing = lazy(() => import("../components/Briefing"));

const NO_COURSES: Course[] = [];
export function Dashboard({ mode = "home" }: { mode?: "home" | "courses" }) {
  const coursesMode = mode === "courses";
  const { t, i18n } = useTranslation();
  const lang = i18n.language as "he" | "en";
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const courses = useLiveQuery(() => db.courses.toArray(), []);
  const prefs = useCoursePrefs();
  const lens = useLens(), { tracks, multi, view, setView, sees } = lens;
  const newGradeCourses = useLiveQuery(async () => new Set((await db.grades.filter((g) => !!g.isNew && g.itemtype !== "course" && g.itemtype !== "category").toArray()).map((g) => g.courseId)), []) ?? new Set<string>();
  const week = useLiveQuery(async () => teachingWeek(await db.classes.toArray()), []);
  const name = useLiveQuery(async () => (await getProfile()).nick || getKV<string>("settings.displayName", ""), []);
  const collapsed = useLiveQuery(() => getKV<string[]>("dash.collapsed", []), []) ?? [];
  const recoveryNudge = useLiveQuery(async () => !isDemo() && !(await getKV<boolean>("recovery.nudgeDismissed", false)) && !(await (await import("../crypto/vault")).vault.hasRecovery()), []);
  const toggleCollapsed = (id: string) => setKV("dash.collapsed", collapsed.includes(id) ? collapsed.filter((x) => x !== id) : [...collapsed, id]);
  const [due, setDue] = useState<DueItem[]>([]);
  /** "" idle, "all", or the one institution being synced. */
  const [syncing, setSyncing] = useState("");
  const busy = !!syncing;
  const [err, setErr] = useState("");
  const overrides = useOverrides();
  const stamp = `${courses?.map((c) => c.lastSync).join()}:${JSON.stringify(overrides)}`;
  useEffect(() => { void upcoming(30).then(setDue); }, [stamp]);

  useEffect(() => { void dropOrphanCourses(); }, [accounts?.length]);

  async function syncAll(quiet = false, only?: Account) {
    setSyncing(only?.id ?? "all"); setErr("");
    try {
      let n = 0, failed: unknown = null;
      // One account failing (an expired token, say) must not stop the others.
      for (const a of only ? [only] : accounts ?? []) {
        try { n += await syncAccount(a); }
        catch (e) { if (only || !(e instanceof AuthExpiredError)) failed = e; }
      }
      if (!only) await setKV("app.syncedVersion", __APP_VERSION__);
      if (failed) throw failed;
      if (!quiet) track("sync");
      if (only) toast(t("dash.syncedOne", { site: accountLabel(only, lang), count: n }));
      else if (!quiet && n) toast(t("dash.synced", { count: n }));
    } catch (e) { if (!quiet) setErr(`${only ? `${accountLabel(only, lang)}: ` : ""}${syncErrorText(e, t)}`); }
    finally { setSyncing(""); }
  }

  const first = useLiveQuery(async () => { const f = isDemo() ? null : await getKV<FirstSync | null>(FIRST_SYNC, null); return !!f && !f.closed; }, []);
  const pane = usePane();
  // #/?sync=1 (the Ctrl+K "sync with Moodle" action): sync once, then drop the flag from the address.
  useEffect(() => {
    if (!accounts || !/[?&]sync=1/.test(pane.hash())) return;
    pane.replace("#/");
    if (accounts.length && !isDemo()) void syncAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts]);

  // Sync on its own when it matters: roles never detected, a new version of Havruta, or data older than 6 hours.
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || !accounts?.length || !courses || !navigator.onLine) return;
    autoRan.current = true;
    void (async () => {
      const moodle = courses.filter((c) => !isLocalCourse(c)); // personal courses never sync
      const undetected = moodle.some((c) => !c.role || c.role === "unknown");
      const stale = moodle.length === 0 || moodle.every((c) => Date.now() - c.lastSync > 6 * 3600_000)
        || accounts.some((a) => !!a.tokenRef && !a.lastSyncOk && a.status !== "expired"); // came from a backup, never read here
      const newVersion = (await getKV<string>("app.syncedVersion", "")) !== __APP_VERSION__;
      if (undetected || stale || newVersion) { const { quietly } = await import("../moodle/extensionBridge"); await quietly(() => syncAll(true)); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, courses]);

  if (!accounts || !lens.ready) return coursesMode ? null : <div className="min-h-dvh" />;
  const hello = name ? t(`dash.greeting.${greetingKey()}`, { name }) : t(`dash.greetingNoName.${greetingKey()}`);
  const today = new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

  const visible = (courses ?? []).filter((c) => !isHidden(c.id, prefs));
  const shown = visible.filter((c) => sees(c.id));
  const local = shown.filter(isLocalCourse);
  // An institution with nothing in the chosen degree stays out; a new one with no courses yet is always there.
  const places = accounts.filter((a) => lens.all || shown.some((c) => c.accountId === a.id) || !courses?.some((c) => c.accountId === a.id));
  if (accounts.length === 0 && !visible.some(isLocalCourse)) {
    return (
      <div className="mx-auto max-w-xl space-y-5 text-center">
        <div>
          <p className="text-sm text-slate-500">{today}</p>
          <h1 className="text-2xl font-extrabold text-slate-900">{hello}</h1>
        </div>
        <Card className="space-y-4 p-8">
          <Duo mood="welcome" size={84} />
          <h2 className="text-lg font-bold">{t("dash.emptyTitle")}</h2>
          <p className="text-slate-600">{t("dash.noAccounts")}</p>
          <Button onClick={() => go("connect")} className="shine !rounded-full !px-6 !py-3 text-base">{t("dash.connect")}</Button>
          <p className="text-xs text-slate-500">{t("dash.emptyHint")}</p>
        </Card>
        <Card className="space-y-3 text-start">
          <h2 className="font-bold"><AppIcon n="notebook" /> {t("local.withoutTitle")}</h2>
          <p className="text-sm text-slate-600">{t("local.withoutBody")}</p>
          <AddLocalCourse primary />
          <ImportFileButton />
        </Card>
      </div>
    );
  }

  const nowSec = Date.now() / 1000;
  const nextFor = (courseId: string) => due.find((d) => d.courseId === courseId);

  const sem = currentSemester(shown);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const ago = (at: number) => { const m = Math.round((Date.now() - at) / 60000); return !at ? "" : m < 60 ? rtf.format(-m, "minute") : m < 48 * 60 ? rtf.format(-Math.round(m / 60), "hour") : rtf.format(-Math.round(m / 1440), "day"); };
  const newestOf = (list: Course[]) => Math.max(0, ...list.filter((c) => !isLocalCourse(c)).map((c) => c.lastSync || 0));
  const lastSync = ago(newestOf(shown));
  const syncedAt = (account: string) => { const w = ago(newestOf(shown.filter((c) => c.accountId === account))); return w ? t("brief.synced", { when: w }) : undefined; };

  const hideCourse = (c: Course) => {
    void setHidden(c.id, true);
    toast(t("cprefs.hiddenShort", { name: courseName(c) }), 4500, { label: t("dnd.undo"), run: () => void setHidden(c.id, false) });
  };

  const grid = (items: Course[]) => (
    <div data-tour="course-list" className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${coursesMode ? "xl:grid-cols-3" : ""}`}>
      {items.map((c, i) => {
        const look = courseLook(c);
        const next = nextFor(c.id);
        return (
          <div key={c.id} className="group/card relative animate-fade-up" style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}>
          <a href={`#/course/${encodeURIComponent(c.id)}`} style={look.vars}
            className="card lift group block h-full rounded-2xl bg-white p-4 shadow-sm">
            <div className="h-[3px] rounded-full" style={{ background: "var(--course-accent)" }} aria-hidden />
            <div className="flex items-start gap-3 pt-3 pe-8">
              <CourseAvatar course={c} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-bold leading-snug text-slate-900 group-hover:text-brand-700">{courseName(c)}</div>
                  {!isLocalCourse(c) && <RoleBadge role={c.role} names={c.roleNames} />}
                </div>
                {newGradeCourses.has(c.id) && <div className="mt-1 inline-flex animate-pop items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-[#3d2c05]"><AppIcon n="chart" /> {t("grades.newOnCard")}</div>}
                {!isLocalCourse(c) && <div className="mt-0.5 text-xs" style={{ color: "var(--course-text)" }}><bdi>{c.shortname}</bdi></div>}
                {lens.all && multi && <div className="mt-1"><DegreeTag of={{ degreeId: lens.homes.get(c.id) }} tracks={tracks} /></div>}
                {next ? (
                  <div className={`mt-2 inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs ${next.due - nowSec < 86400 ? "pill-urgent" : next.due - nowSec < 3 * 86400 ? "pill-warn" : "pill-quiet"}`}>
                    <AppIcon n="alarm" /> <span className="truncate">{next.name}</span><span className="shrink-0 whitespace-nowrap">· {timeLeftText(next.due - nowSec, lang)}</span>
                  </div>
                ) : isLocalCourse(c) ? <div className="mt-2 text-xs text-slate-400"><AppIcon n="notebook" /> {t("local.badge")}</div> : (
                  <div className="mt-2 text-xs text-slate-400">{t("dash.lastSync", { date: formatDate(c.lastSync, lang) })}</div>
                )}
              </div>
            </div>
          </a>
          <ColorButton target={colorTarget(c)} className="absolute bottom-2 end-12 max-sm:hidden bg-white/95 shadow-sm ring-1 ring-slate-200 transition focus:opacity-100 sm:opacity-0 sm:group-hover/card:opacity-100" />
          <button type="button" onClick={() => hideCourse(c)} title={t("cprefs.hide")} aria-label={`${t("cprefs.hide")}: ${courseName(c)}`}
            className="absolute bottom-2.5 end-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-white/95 text-sm text-slate-400 shadow-sm ring-1 ring-slate-200 transition hover:text-slate-900 focus:opacity-100 sm:opacity-0 sm:group-hover/card:opacity-100"><AppIcon n="eyeOff" /></button>
          </div>
        );
      })}
    </div>
  );

  // The home screen appears whole (Settle); the list of courses has nothing to wait for.
  const whole = (x: ReactNode) => (coursesMode ? <>{x}</> : <Settle className="space-y-3 sm:space-y-4">{x}</Settle>);
  return (
    <div className={coursesMode ? "space-y-4" : "space-y-3 sm:space-y-4"}>
      <section className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:flex">
        {coursesMode ? (
          <div className="min-w-0 flex-1">
            <PageTitle n="book" tone="sky">{t("nav.courses")}</PageTitle>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-600"><span>{t("courses.sub", { count: shown.length })}</span>{shown.length > 0 && <SemestersButton />}</div>
          </div>
        ) : (
          <Greeting name={name} week={week} accounts={accounts} courses={courses ?? NO_COURSES} meta={[today, week && t("brief.week", { n: week }), sem && semLabel(sem, t)].filter(Boolean).join(" · ")} />
        )}
        {coursesMode ? (
        <div className="flex gap-2">
          <Button variant="subtle" onClick={() => go("connect")} title={t("dash.connectShort")}><AppIcon n="plus" /> <span className="max-sm:sr-only">{t("dash.connectShort")}</span></Button>
          {accounts.length > 0 && <Button onClick={() => syncAll()} disabled={busy}>
            <span aria-hidden className={busy ? "inline-block animate-spin" : ""}><AppIcon n="refresh" /></span><span className="max-sm:sr-only">{busy ? t("common.syncing") : t("dash.syncAll")}</span>
          </Button>}
        </div>
        ) : (
        <div className="col-start-2 row-start-1 flex items-center gap-2">
          {accounts.length > 0 && <button type="button" onClick={() => syncAll()} disabled={busy} title={t("brief.sync")} aria-label={t("brief.sync")}
            className="relative flex h-10 min-w-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-600 transition hover:border-slate-300 hover:text-brand-700 disabled:opacity-70 sm:px-3 sm:text-xs">
            <AppIcon n="refresh" className={busy ? "animate-spin" : ""} />
            <span aria-hidden className={`h-2 w-2 rounded-full max-sm:absolute max-sm:end-1.5 max-sm:top-1.5 ${busy ? "invisible" : Date.now() - newestOf(shown) < 86_400_000 ? "bg-emerald-500" : "bg-amber-400"}`} />
            <span className="max-sm:sr-only sm:min-w-24 sm:text-center">{busy ? t("common.syncing") : lastSync ? t("brief.synced", { when: lastSync }) : t("dash.syncAll")}</span>
          </button>}
          <Button onClick={() => window.dispatchEvent(new Event("havruta:add-task"))} className="!h-10 !rounded-xl !px-3 !font-semibold sm:!px-5"><AppIcon n="plus" /> <span className="max-[400px]:sr-only">{t("brief.addTask")}</span></Button>
        </div>
        )}
      </section>

      {whole(<>
      {!coursesMode && first && <Suspense fallback={<Hold />}><FirstSyncCard courses={shown.filter((c) => !isLocalCourse(c))} /></Suspense>}
      {!coursesMode && <Suspense fallback={<Hold />}>{!isDemo() && <ResumePill />}<CloudNudge /><CalendarNudge /></Suspense>}
      {!coursesMode && recoveryNudge && (
        <div className="flex animate-fade-up flex-wrap items-center gap-3 card rounded-2xl bg-white p-4 shadow-sm">
          <span className="text-2xl" aria-hidden><AppIcon n="key" /></span>
          <p className="min-w-0 flex-1 basis-56 text-sm text-slate-700">{t("recovery.nudge")}</p>
          <a href="#/settings" onClick={() => sessionStorage.setItem("havruta.scrollTo", "set-recovery")} className="rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-800">{t("recovery.create")}</a>
          <button className="text-xs text-slate-500 hover:underline" onClick={() => setKV("recovery.nudgeDismissed", true)}>{t("pwa.later")}</button>
        </div>
      )}
      {multi && <div className="flex flex-wrap items-center gap-2"><DegreeSwitch tracks={tracks} view={view} onView={(v) => void setView(v)} />{coursesMode && <DegreesButton multi />}</div>}
      {places.filter((a) => a.status === "expired" && !a.authMode).map((a) => (
        <div key={a.id} role="alert" className="flex animate-fade-up flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <span className="text-2xl" aria-hidden><AppIcon n="key" /></span>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-amber-900">{t("sync.expiredTitle", { site: accountLabel(a, lang) })}</div>
            <div className="text-sm text-amber-900">{t("sync.expiredBody")}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { startReconnect(a.institutionId, a.siteUrl); go("connect"); }}>{t("sync.reconnect")}</Button>
            <Button variant="subtle" onClick={async () => {
              if (confirm(t("dash.disconnectConfirm", { site: accountLabel(a, lang) }))) { await removeAccount(a.id); toast(t("dash.disconnected")); }
            }}>{t("dash.disconnect")}</Button>
          </div>
        </div>
      ))}
      {!coursesMode && !isDemo() && places.filter((a) => a.authMode).map((a) => <Suspense key={a.id} fallback={null}><SessionPill account={a} name /></Suspense>)}
      {err && <Alert tone="error">{err}</Alert>}

      {!coursesMode ? <Suspense fallback={<Hold />}><Briefing lens={lens} courses={shown.filter((c) => c.role !== "staff").concat(shown.filter((c) => c.role === "staff"))} /></Suspense> : (
      <div className="space-y-6">
        <div className="space-y-6">
          {!lens.all && !shown.length && <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{t("degrees.emptyView")}</p>}
          {places.map((a) => {
            const list = shown.filter((c) => c.accountId === a.id);
            const teaching = list.filter((c) => c.role === "staff");
            const learning = list.filter((c) => c.role !== "staff");
            return (
              <section key={a.id} className="space-y-3">
                <div className="flex items-center gap-2">
                  <button onClick={() => toggleCollapsed(a.id)} aria-expanded={!collapsed.includes(a.id)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 text-start text-sm font-semibold text-slate-600 hover:text-brand-700">
                    <span aria-hidden className={`inline-block text-slate-400 transition ${collapsed.includes(a.id) ? "ltr:-rotate-90 rtl:rotate-90" : ""}`}><AppIcon n="chevron" /></span>
                    <span aria-hidden><AppIcon n="building" /></span>
                    <span className="truncate">{accountLabel(a, lang)} · {a.fullname}</span>
                    <span className="hidden shrink-0 whitespace-nowrap sm:inline rounded-full bg-slate-100 px-2 text-xs font-normal text-slate-500">{t("dash.courseCount", { count: list.length })}</span>
                  </button>
                  {(a.status !== "expired" || a.authMode) && <button type="button" disabled={busy} onClick={() => void syncAll(false, a)} title={syncedAt(a.id)} aria-label={t("dash.syncOne", { site: accountLabel(a, lang) })}
                    className="act flex disabled:opacity-60">
                    <span aria-hidden className={syncing === a.id || syncing === "all" ? "inline-block animate-spin" : ""}><AppIcon n="refresh" /></span>{syncing === a.id ? t("common.syncing") : t("dash.syncShort")}</button>}
                  <button className="min-h-9 shrink-0 rounded-lg px-2 text-xs text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={async () => {
                    if (confirm(t("dash.disconnectConfirm", { site: accountLabel(a, lang) }))) { await removeAccount(a.id); toast(t("dash.disconnected")); }
                  }}>{t("dash.disconnect")}</button>
                </div>
                {a.authMode && <Suspense fallback={null}><SessionPill account={a} /></Suspense>}
                {a.status !== "expired" && !!a.partial?.length && <p className="text-xs text-slate-500"><AppIcon n="alert" /> {t("sync.partial", { parts: a.partial.map((p) => t(`sync.parts.${p}`)).join(", ") })}</p>}
                {collapsed.includes(a.id) ? null : list.length === 0 ? <p className="text-sm text-slate-500">{t("dash.noCourses")}</p> : (
                  <>
                    {teaching.length > 0 && <div className="space-y-2"><h3 className="text-sm font-medium text-violet-800"><AppIcon n="cap" /> {t("roles.teaching")}</h3><SemesterFolds place={`${a.id}|t`} courses={teaching}>{grid}</SemesterFolds></div>}
                    {learning.length > 0 && <div className="space-y-2">{teaching.length > 0 && <h3 className="text-sm font-medium text-slate-700"><AppIcon n="book" /> {t("roles.learning")}</h3>}<SemesterFolds place={a.id} courses={learning}>{grid}</SemesterFolds></div>}
                  </>
                )}
              </section>
            );
          })}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-600"><span aria-hidden><AppIcon n="notebook" /></span>{t("local.title")}<span className="rounded-full bg-slate-100 px-2 text-xs font-normal text-slate-500">{t("dash.courseCount", { count: local.length })}</span></h2>
            {local.length > 0 && grid(local)}
            <div className="flex flex-wrap items-center gap-2"><AddLocalCourse /><ImportFileButton /></div>
            <HiddenCourses courses={(courses ?? []).filter((c) => sees(c.id))} />
            {accounts.length === 0 && (
              <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600"><AppIcon n="link" /> {t("local.connectLater")} <a href="#/connect" className="font-medium text-brand-700 hover:underline">{t("local.connectLink")}</a></p>
            )}
          </section>
        </div>
      </div>
      )}
      </>)}
    </div>
  );
}
