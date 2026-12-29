import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, useMemo, useSyncExternalStore } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { setNames, useCoursePrefs } from "./courses/prefsCache";
import { COLORS_KEY, db, getKV } from "./db/db";
import { useTranslation } from "react-i18next";
import { BottomNav, FocusPill, LangSelect, Sidebar, isMac, type NavItem } from "./components/AppNav";
import { useAllTexts } from "./i18n";
import { setFocusWords } from "./planner/focusRun";
import { vault } from "./crypto/vault";
import { resolvedDark, setTheme } from "./theme";
import { watchSpotlight } from "./components/spotlight";
import { go, useOnline, useUnlocked, fromUrl, usePageTitle } from "./components/hooks";
import { useView } from "./workspace/useView";
import { WorkspaceViewport } from "./workspace/WorkspaceViewport";
import { closeSplit, getState, hashOf, isSplit, setEnabled, subscribe } from "./workspace/workspaceStore";
import { parseInvite } from "./social/invite";
import type { Group } from "./db/db";
import { Landing, LockScreen } from "./pages/LockScreen";

// Pages load on demand, so the first screen downloads less.
const SyncPill = lazy(() => import("./sync/SyncPill"));
const DemoOpening = lazy(() => import("./demo/DemoOpening"));
const Dashboard = lazy(() => import("./pages/Dashboard").then((m) => ({ default: m.Dashboard })));
const Connect = lazy(() => import("./pages/Connect").then((m) => ({ default: m.Connect })));
const CoursePage = lazy(() => import("./pages/CoursePage").then((m) => ({ default: m.CoursePage })));
const GroupsPage = lazy(() => import("./pages/GroupsPage").then((m) => ({ default: m.GroupsPage })));
const CalendarPage = lazy(() => import("./pages/CalendarPage").then((m) => ({ default: m.CalendarPage })));
const GradesPage = lazy(() => import("./pages/GradesPage").then((m) => ({ default: m.GradesPage })));
const RecordingsPage = lazy(() => import("./pages/RecordingsPage").then((m) => ({ default: m.RecordingsPage })));
const ToolsPage = lazy(() => import("./pages/ToolsPage").then((m) => ({ default: m.ToolsPage })));
const NewsPage = lazy(() => import("./pages/NewsPage").then((m) => ({ default: m.NewsPage })));
const Announcements = lazy(() => import("./components/Announcements"));
const NotebooksPage = lazy(() => import("./pages/NotebooksPage").then((m) => ({ default: m.NotebooksPage })));
const StudyToolsPage = lazy(() => import("./pages/StudyToolsPage").then((m) => ({ default: m.StudyToolsPage })));
const FeedbackBubble = lazy(() => import("./components/FeedbackBubble"));
const SchedulePage = lazy(() => import("./pages/SchedulePage").then((m) => ({ default: m.SchedulePage })));
const MailPage = lazy(() => import("./pages/MailPage").then((m) => ({ default: m.MailPage })));
const FreePage = lazy(() => import("./pages/FreePage"));
const CampusPage = lazy(() => import("./pages/CampusPage"));
const MiluimPage = lazy(() => import("./pages/MiluimPage"));
const DegreePage = lazy(() => import("./pages/DegreePage"));
const HoursPage = lazy(() => import("./pages/HoursPage"));
const PdfPage = lazy(() => import("./pages/PdfPage"));
const FocusPage = lazy(() => import("./pages/FocusPage").then((m) => ({ default: m.FocusPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const JoinGroup = lazy(() => import("./pages/JoinGroup").then((m) => ({ default: m.JoinGroup })));
// The owner panel is its own chunk: students never download it.
const AdminPage = lazy(() => import("./pages/AdminPage").then((m) => ({ default: m.AdminPage })));
// A shared study item (#/s/...): its own chunk, opened with no PIN and no Moodle.
const GuestView = lazy(() => import("./share/GuestView"));
const ImportDialog = lazy(() => import("./share/ImportDialog"));
const AdminSetup = lazy(() => import("./pages/AdminPage").then((m) => ({ default: m.AdminSetup })));
// The footer ad loads after unlock, never with the first screen.
const AdSlot = lazy(() => import("./ads/AdSlot").then((m) => ({ default: m.AdSlot })));
import { AnimatedLogo } from "./components/fx";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { UpdateBanner } from "./components/UpdateBanner";
const InstallBanner = lazy(() => import("./components/InstallBanner").then((m) => ({ default: m.InstallBanner })));
// Only the sample data shows it.
const DemoBanner = lazy(() => import("./components/DemoBanner").then((m) => ({ default: m.DemoBanner })));
import { useModulesOff } from "./modules";
import { useQueueAway } from "./staff/liveFlag";
import { isDemo } from "./demo/mode";
import { unseenSince } from "./version/seen";
const AnnouncementBanner = lazy(() => import("./components/ModerationUI").then((m) => ({ default: m.AnnouncementBanner })));
const LockNotice = lazy(() => import("./components/ModerationUI").then((m) => ({ default: m.LockNotice })));
import { ADMIN_PUBKEY, ownerEnabled } from "./config/owner";
const ADMIN_PK = () => ADMIN_PUBKEY as string;
import { setCountedHere, startAnalytics } from "./analytics";
import { screenOf, trackScreen } from "./usageLazy";
const Shortcuts = lazy(() => import("./components/Shortcuts").then((m) => ({ default: m.Shortcuts })));
const CommandPalette = lazy(() => import("./components/CommandPalette"));
const WorkspaceTabBar = lazy(() => import("./workspace/WorkspaceTabBar"));
const Launcher = lazy(() => import("./workspace/Launcher"));
const Tour = lazy(() => import("./tour/Tour"));
const WhatsNew = lazy(() => import("./version/WhatsNew").then((m) => ({ default: m.WhatsNewOnce })));
const LiveDock = lazy(() => import("./components/LiveDock"));
const RoomDock = lazy(() => import("./components/RoomDock"));
import { useActiveRoom } from "./social/activeRoom";
import { tourIsDue } from "./tour/state";
const PairReceive = lazy(() => import("./components/Pairing").then((m) => ({ default: m.PairReceive })));
import { Alert, PageTitle } from "./components/ui";
import { capturePairLink, pendingPair } from "./moodle/pairLink";
import { pendingPayload } from "./share/pending";
import { AppIcon, loadIcons } from "./components/ui/AppIcons";
import { setCourseTones, type CourseColors } from "./components/ui/palette";

const NO_COLORS: CourseColors = {};

// A #pair= link from another device's QR code: keep it for this tab and clean the address bar.
capturePairLink();

const TITLED = ["calendar", "campus", "cards", "courses", "degree", "focus", "free", "grades", "groups", "hours", "mail", "miluim", "news", "notebooks", "recordings", "schedule", "settings", "guides"] as const;

export default function App() {
  const { t, i18n } = useTranslation();
  const unlocked = useUnlocked();
  const texts = useAllTexts(); // everything past the landing page and lock screen needs all the texts
  const online = useOnline();
  const queued = useLiveQuery(() => db.outbox.count(), []) ?? 0;
  // Every screen gives a course the same color.
  const all = useLiveQuery(() => (unlocked ? db.courses.toArray() : []), [unlocked]);
  const colors = useLiveQuery(() => getKV<CourseColors>(COLORS_KEY, NO_COLORS), []) ?? NO_COLORS;
  useMemo(() => { setCourseTones(all ?? [], colors); setNames(all ?? []); }, [all, colors]);
  useEffect(watchSpotlight, []);
  useEffect(() => { const id = setTimeout(() => void loadIcons(), 1500); return () => clearTimeout(id); }, []);
  useCoursePrefs(); // keeps course names of your own and hidden courses fresh across the app
  const view = useView(), route = view.route;
  const pageName = !unlocked || !texts ? "" : t(`nav.${(TITLED as readonly string[]).includes(route[0] ?? "") ? route[0] : route[0] === "course" ? "courses" : route.length ? "main" : "dashboard"}`);
  usePageTitle(unlocked && route[0] === "course" ? null : route.length && !(TITLED as readonly string[]).includes(route[0]) ? "" : pageName, t("app.name"));
  // For returning to a scroll position (scroll.ts): which page is really on the screen.
  useEffect(() => { document.documentElement.dataset.page = unlocked || route[0] === "s" ? route.join("/") : "locked"; });
  const liveRoom = useActiveRoom(), queueAway = useQueueAway();
  // A shared item waiting to be saved ("Save to my Havruta"): offered once the app is unlocked.
  const [importing, setImporting] = useState(false);
  useEffect(() => { if (unlocked && route[0] !== "s" && pendingPayload()) setImporting(true); }, [unlocked, route[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  // A shared timetable link opened before signing in: keep it and open it once the app is unlocked.
  useEffect(() => {
    if (!unlocked && route[0] === "schedule" && location.hash.includes("plan=")) localStorage.setItem("havruta.pendingPlan", location.hash);
    if (unlocked) { const h = localStorage.getItem("havruta.pendingPlan"); if (h) { localStorage.removeItem("havruta.pendingPlan"); if (location.hash !== h) setTimeout(() => { location.hash = h; }, 400); } } // after the start screen's own navigation
  }, [unlocked, route[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  const [invite, setInvite] = useState<Group | null>(() => parseInvite(location.hash));
  const [pair, setPair] = useState(() => pendingPair());

  // The demo sends nothing: an invitation opened in it goes to the real Havruta.
  useEffect(() => { if (invite && isDemo()) void import("./demo/mode").then((m) => m.exitDemo(location.hash)); }, [invite]);
  useEffect(() => {
    const h = () => { const g = parseInvite(location.hash); if (g) setInvite(g); };
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);

  // The owner's moderation list loads after the first screen, from cache, the site and the relays.
  useEffect(() => {
    if (!ownerEnabled()) return;
    const id = setTimeout(() => {
      void Promise.all([import("./social/moderation"), import("./social/nostr")]).then(async ([m, n]) => {
        const rs = await n.relays();
        await m.loadModeration({ relays: rs, query: (r) => n.getPool().querySync(r, { kinds: [m.MOD_KIND], authors: [ADMIN_PK()], "#d": [m.MOD_D] }, { maxWait: 4000 }) });
      }).catch(() => {});
    }, 1200);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => { startAnalytics(); }, []);
  // Anonymous feature counts: which screen (never its id), and once a day what is set up (after the owner check).
  useEffect(() => { trackScreen(screenOf(route)); }, [route[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!unlocked) return;
    const id = setTimeout(() => { void import("./usageSetup").then((m) => m.reportSetup()).catch(() => {}); }, 8000);
    return () => clearTimeout(id);
  }, [unlocked]);

  // The guided tour: started from the demo banner, Settings or the help bubble, and by itself (below).
  const [tour, setTour] = useState(false);
  useEffect(() => {
    const h = () => { if (isSplit()) closeSplit(); setTour(true); }; // it points at things across the whole window
    window.addEventListener("havruta:tour", h);
    return () => window.removeEventListener("havruta:tour", h);
  }, []);

  // After an update to a new release: what changed, once, on the home screen. Checked before a new vault can be made.
  const [since, setSince] = useState<string | null>(null);
  useEffect(() => { void unseenSince().then(setSince); }, []);

  // Once the first screen has settled, the screens people open most are made ready one by one, so a tap shows them at once.
  useEffect(() => {
    if (!unlocked || !texts || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const next = [() => import("./pages/CoursePage"), () => import("./pages/CalendarPage"), () => import("./pages/GradesPage"), () => import("./pages/SchedulePage"), () => import("./pages/GroupsPage")];
    const idle = (f: () => void) => { if ("requestIdleCallback" in window) requestIdleCallback(f, { timeout: 4000 }); else setTimeout(f, 300); };
    let on = true;
    const step = () => { const load = next.shift(); if (on && load) void load().then(() => idle(step), () => {}); };
    const id = setTimeout(() => idle(step), 3000);
    return () => { on = false; clearTimeout(id); };
  }, [unlocked, texts]);

  // A shared computer locks by itself (Settings, my devices).
  useEffect(() => {
    if (!unlocked || isDemo()) return;
    let stop: (() => void) | undefined, gone = false;
    void import("./sync/office").then((m) => { if (!gone) stop = m.startOffice(); }).catch(() => {});
    return () => { gone = true; stop?.(); };
  }, [unlocked]);

  // Timetable classes from older versions could run past the semester.
  useEffect(() => { if (unlocked) void import("./schedule/cleanup").then((m) => m.trimTimetable()).catch(() => {}); }, [unlocked]);

  // Ctrl/Cmd+K opens quick search anywhere once the vault is open.
  const [palette, setPalette] = useState(false);
  useEffect(() => {
    if (!unlocked) { setPalette(false); return; }
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k" && !document.getElementById("root")!.inert) { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [unlocked]);
  const paletteOpener = useRef<HTMLElement | null>(null);
  const openPalette = () => { paletteOpener.current = document.activeElement as HTMLElement; setPalette(true); };
  const closePalette = () => { setPalette(false); setTimeout(() => paletteOpener.current?.focus?.(), 0); };

  // Deadline reminders run while the app is open and unlocked.
  useEffect(() => { setFocusWords((k, o) => i18n.t(k, o ?? {}) as string); }, [i18n]);
  useEffect(() => {
    if (!unlocked || !texts) return;
    let stop: (() => void) | undefined, gone = false;
    void import("./reminders").then(({ startReminders }) => {
      if (!gone) stop = startReminders((k, o) => i18n.t(k, o ?? {}) as string, () => i18n.language);
    });
    void import("./moodle/recordingHosts").catch(() => {});
    void import("./pwa/badge").then((m) => m.startBadge());
    return () => { gone = true; stop?.(); };
  }, [unlocked, texts, i18n]);

  // The "Admin" menu item shows only on a device whose vault holds the owner's key (saved with
  // "remember on this device" in the panel), checked against ADMIN_PUBKEY. Nostr loads only then.
  const [ownerDevice, setOwnerDevice] = useState(false);
  useEffect(() => {
    if (!unlocked || !ownerEnabled()) { setOwnerDevice(false); return; }
    let live = true;
    void vault.get("admin-nostr-sk").then(async (hex) => {
      if (!hex) return live && setOwnerDevice(false);
      const { getPublicKey } = await import("nostr-tools");
      const bytes = Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
      const owner = bytes.length === 32 && getPublicKey(bytes) === ADMIN_PUBKEY;
      if (owner) setCountedHere(false); // don't count the owner's own visits
      if (live) setOwnerDevice(owner);
    }).catch(() => live && setOwnerDevice(false));
    return () => { live = false; };
  }, [unlocked, route[0]]);

  const off = useModulesOff();

  // For universities and colleges that have a Campus Pack, for the site's owner, and in demo mode.
  const hasCampus = useLiveQuery(async () => {
    const accounts = unlocked && !isDemo() ? await db.accounts.toArray() : [];
    return accounts.length ? import("./campus/registry").then((m) => accounts.some((a) => m.campusOf(a.institutionId, a.siteUrl)), () => false) : unlocked && isDemo();
  }, [unlocked]) ?? (unlocked && isDemo());

  const nav: NavItem[] = [
    { id: "", label: t("nav.dashboard"), icon: "sun", tone: "amber", group: "main" },
    { id: "courses", label: t("nav.courses"), icon: "book", tone: "sky", group: "main" },
    { id: "calendar", label: t("nav.calendar"), icon: "calendar", tone: "violet", group: "main" },
    { id: "schedule", label: t("nav.schedule"), icon: "grid", tone: "mint", group: "main" },
    { id: "grades", label: t("nav.grades"), icon: "chart", tone: "amber", group: "main" },
    { id: "recordings", label: t("nav.recordings"), icon: "video", tone: "rose", group: "main" },
    { id: "mail", label: t("nav.mail"), icon: "mail", tone: "sky", group: "main" },
    ...(hasCampus || ownerDevice ? [{ id: "campus", label: t("nav.campus"), icon: "building" as const, tone: "teal" as const, group: "main" as const }] : []),
    { id: "groups", label: t("nav.groups"), icon: "users", tone: "teal", group: "tools" },
    { id: "cards", label: t("nav.cards"), icon: "layers", tone: "violet", group: "tools" },
    { id: "notebooks", label: t("nav.notebooks"), icon: "notebook", tone: "mint", group: "tools" },
    { id: "focus", label: t("nav.focus"), icon: "timer", tone: "slate", group: "tools" },
    ...([
      { id: "degree", label: t("nav.degree"), icon: "nodes", tone: "violet", group: "degree" },
      { id: "free", label: t("nav.free"), icon: "users", tone: "teal", group: "degree" },
      { id: "miluim", label: t("nav.miluim"), icon: "medal", tone: "mint", group: "degree" },
      { id: "hours", label: t("nav.hours"), icon: "heart", tone: "rose", group: "degree" },
    ] satisfies NavItem[]).filter((n) => !(off as string[]).includes(n.id)),
    ...(ownerDevice ? [{ id: "admin", label: t("nav.admin"), icon: "shield" as const, tone: "slate" as const, group: "end" as const }] : []),
  ];
  // Small counters on the menu: deadlines in the next 24 hours, grades not seen yet.
  const badges = useLiveQuery(async () => {
    if (!unlocked) return {} as Record<string, number>;
    const { upcoming } = await import("./reminders");
    const [due, fresh] = await Promise.all([upcoming(1), db.grades.filter((g) => !!g.isNew).count()]);
    return { "": due.length, grades: fresh } as Record<string, number>;
  }, [unlocked]) ?? {};
  const badge = (id: string) => (badges[id] ? <span className="ms-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white" aria-label={t("nav.badge", { count: badges[id] })}>{badges[id] > 9 ? "9+" : badges[id]}</span> : null);
  const active = (id: string) => (route[0] ?? "") === id || (id === "courses" && route[0] === "course");

  // On the home screen, by itself: at every entry to the demo and once in a new Havruta. A shared item, invite or pairing goes first.
  const home = unlocked && !(route[0] ?? "") && !pair && !invite && !importing;
  useEffect(() => {
    if (!home || !tourIsDue()) return;
    const id = setTimeout(() => setTour(true), 700);
    return () => clearTimeout(id);
  }, [home]);

  const shell = unlocked && route[0] !== "s" && route[0] !== "about";
  // Tabs and split view: on wide screens, once unlocked, and never over an invitation or a pairing.
  const wide = useSyncExternalStore((f) => { const m = matchMedia("(min-width: 1024px)"); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => matchMedia("(min-width: 1024px)").matches);
  const tabbed = shell && wide && texts && !pair && !invite;
  useEffect(() => { if (unlocked && !isDemo()) try { localStorage.setItem("havruta.account", "1"); } catch { /* storage is blocked */ } }, [unlocked]); // for the public pages (public/tools/frame.js) and the demo bar
  useLayoutEffect(() => setEnabled(tabbed), [tabbed]);
  const bar = useSyncExternalStore(subscribe, () => getState().tabs.length > 1) && tabbed || view.split;

  const firstScreen = !unlocked && (route[0] === "about" || (!isDemo() && route[0] !== "s" && route[0] !== "news" && route[0] !== "admin"));
  if (!texts && !firstScreen) return <WaitForTexts />;

  const render = (route: string[], id: string) => {
    let page;
    // The admin key setup needs no vault and no Moodle: it only makes a key pair in this browser.
    if (route[0] === "admin" && !ownerEnabled()) page = <AdminSetup />;
    else if (route[0] === "s") page = <GuestView route={route} />;
    else if (route[0] === "about") page = <Landing started onStart={() => go("")} />;
    else if (route[0] === "news") page = <NewsPage />;
    else if (!unlocked && isDemo()) page = <DemoOpening />;
    else if (!unlocked) page = <>{pair && <div className="mx-auto mb-4 max-w-md"><Alert tone="info"><AppIcon n="phone" /> {t("pair.unlockFirst")}</Alert></div>}<LockScreen /></>;
    else if (pair) page = <PairReceive blob={pair.blob} onDone={() => setPair(null)} />;
    else if (invite) page = <JoinGroup group={invite} onDone={() => { setInvite(null); go("groups"); }} />;
    else if (route[0] === "new") page = <Launcher />;
    else if (route[0] === "connect") page = <Connect />;
    else if (route[0] === "course" && route[1]) page = <CoursePage key={route[1]} courseId={fromUrl(route[1])} />;
    else if (route[0] === "groups") page = <GroupsPage groupId={route[1]} />;
    else if (route[0] === "settings") page = <SettingsPage />;
    else if (route[0] === "grades") page = <GradesPage />;
    else if (route[0] === "calendar") page = <CalendarPage />;
    else if (route[0] === "focus") page = <FocusPage />;
    else if (route[0] === "mail") page = <MailPage />;
    else if (route[0] === "pdf") page = <PdfPage />;
    else if (route[0] === "degree" || (route[0] === "schedule" && /[?&]tree=1/.test(hashOf(id)))) page = <DegreePage />; // the tree used to be part of the timetable
    else if (route[0] === "schedule") page = <SchedulePage />;
    else if (route[0] === "guides") page = <ToolsPage id={route[1]} />;
    else if (route[0] === "free") page = <FreePage />;
    else if (route[0] === "campus") page = <CampusPage />;
    else if (route[0] === "miluim") page = <MiluimPage />;
    else if (route[0] === "hours") page = <HoursPage />;
    else if (route[0] === "courses") page = <Dashboard mode="courses" />;
    else if (route[0] === "messages") page = <div className="mx-auto max-w-4xl space-y-4"><PageTitle n="megaphone" tone="violet">{t("forums.allTitle")}</PageTitle><Announcements initialOpen={new URLSearchParams(hashOf(id).split("?")[1] ?? "").get("d") ?? undefined} /></div>;
    else if (route[0] === "recordings") page = <RecordingsPage />;
    else if (route[0] === "cards") page = <StudyToolsPage />;
    else if (route[0] === "notebooks" || route[0] === "notes") page = <NotebooksPage />;
    else if (route[0] === "admin") page = <AdminPage />;
    else page = <Dashboard />;
    return page;
  };

  // The dot, and in its place how the sync between devices is doing, once a cloud is connected.
  const dot = (compact?: boolean) => {
    const plain = <span className={`flex items-center gap-1 ${online ? "text-emerald-700" : "text-amber-700"}`} title={online ? t("nav.online") : t("nav.offline")}>
      <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-500" : "animate-pulse bg-amber-500"}`} />{compact && online ? <span className="sr-only">{t("nav.online")}</span> : online ? t("nav.online") : t("nav.offline")}
    </span>;
    return isDemo() || !unlocked ? plain : <Suspense fallback={plain}><SyncPill compact={compact}>{plain}</SyncPill></Suspense>;
  };
  const status = (
    <>
      {dot()}
      {queued > 0 && (
        <a href="#/settings" onClick={() => sessionStorage.setItem("havruta.scrollTo", "set-outbox")} className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900" title={t("outbox.title")}><AppIcon n="upload" /> {queued}</a>
      )}
    </>
  );
  const logout = unlocked && !isDemo() ? () => vault.lock() : undefined;
  const navProps = { items: nav, active, badge, onSearch: openPalette, onLogout: logout, status, attention: !online || queued > 0 };

  return (
    <div className="flex min-h-dvh">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }} className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-brand-700 focus:px-4 focus:py-2 focus:text-white">{t("a11y.skip")}</a>
      {shell && <Sidebar {...navProps} narrow={view.split} />}
      <div className={`flex min-w-0 flex-1 flex-col ${bar ? "ws-bar" : ""} ${view.split ? "ws-split" : ""}`}>
        <header className={`glass sticky top-0 z-20 border-b border-slate-200/70 ${shell ? "md:hidden" : ""}`}>
          <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2.5 sm:gap-3">
            <a href="#/" className="group flex min-h-11 min-w-0 items-center gap-2 font-extrabold text-slate-900">
              <AnimatedLogo size={30} animate={false} className="transition group-hover:scale-110 group-hover:-rotate-6" />
              <span className="truncate text-lg">{t("app.name")}</span>
            </a>
            <div className="ms-auto flex shrink-0 items-center gap-1 text-xs sm:gap-2">
              {shell ? (
                <>
                  {dot(true)}
                  <FocusPill compact link />
                  <span id="ask-slot" />
                  <button type="button" data-tour="assistant" onClick={() => dispatchEvent(new Event("havruta:feedback-open"))} className="grid h-11 w-10 place-items-center rounded-xl text-lg text-slate-600 transition hover:bg-slate-100" title={t("feedback.open")} aria-label={t("feedback.open")}><AppIcon n="help" /></button>
                  <a href="#/settings" aria-current={active("settings") ? "page" : undefined} className={`grid h-11 w-10 place-items-center rounded-xl text-lg transition hover:bg-slate-100 ${active("settings") ? "text-brand-700" : "text-slate-600"}`} title={t("nav.settings")} aria-label={t("nav.settings")}><AppIcon n="gear" /></a>
                  <button onClick={openPalette} className="flex h-11 w-10 items-center justify-center rounded-xl text-lg text-slate-500 transition hover:bg-slate-100" title={t("palette.open")} aria-label={t("palette.open")}><AppIcon n="search" /></button>
                </>
              ) : (
                <>
                  {!online && <span className="flex items-center gap-1 text-amber-700"><span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />{t("nav.offline")}</span>}
                  <button type="button" onClick={() => setTheme(resolvedDark() ? "light" : "dark")} aria-label={t("look.theme")} title={t("look.theme")} className="grid h-10 w-10 place-items-center rounded-xl text-base text-slate-600 transition hover:bg-slate-100"><AppIcon n="moon" className="only-light" /><AppIcon n="sun" className="only-dark" /></button>
                  <LangSelect />
                </>
              )}
            </div>
          </div>
        </header>
        {shell && (
          <div className="glass no-print sticky top-0 z-20 hidden border-b border-slate-200/70 md:block">
            <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-8 text-xs">
              <button type="button" onClick={openPalette} aria-label={t("palette.open")} className="flex h-9 w-full max-w-sm items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-500 transition hover:border-slate-300 hover:text-slate-800">
                <AppIcon n="search" /><span className="min-w-0 flex-1 truncate text-start">{t("palette.placeholder")}</span><kbd dir="ltr" className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">{isMac() ? "⌘K" : "Ctrl K"}</kbd>
              </button>
              <span className="ms-auto flex items-center gap-3"><FocusPill link />{status}{tabbed && <Suspense fallback={<span className="w-16" />}><WorkspaceTabBar part="buttons" /></Suspense>}</span>
            </div>
            {tabbed && bar && <Suspense fallback={<div className="h-9" />}><WorkspaceTabBar part="bar" /></Suspense>}
          </div>
        )}
        {isDemo() && <Suspense fallback={<div className="h-[50px] md:h-[53px]" />}><DemoBanner /></Suspense>}
        {palette && <Suspense fallback={null}><CommandPalette onClose={closePalette} /></Suspense>}
        {importing && unlocked && <Suspense fallback={null}><ImportDialog onDone={() => setImporting(false)} /></Suspense>}
        {unlocked && <Suspense fallback={null}><Shortcuts /></Suspense>}
        {unlocked && !tour && route[0] !== "connect" && <Suspense fallback={null}><div className="has-[div]:pt-4"><InstallBanner /></div></Suspense>}
        <UpdateBanner />
        {home && since && !tour && <Suspense fallback={null}><WhatsNew since={since} onDone={() => setSince(null)} /></Suspense>}
        {unlocked && <Suspense fallback={null}><AnnouncementBanner /><LockNotice /></Suspense>}
        <p className="sr-only" aria-live="polite">{unlocked && (!route.length || route[0] === "course" || (TITLED as readonly string[]).includes(route[0])) ? pageName : ""}</p>
        {/* The column is at least as tall as the screen and main takes what is left, so the footer of a short screen rests at the bottom.
            While the home screen is still filling it holds a whole screen (here and in Settle), so the footer is not pushed down in sight. */}
        <main id="main" tabIndex={-1} className={view.split ? "min-h-0 flex-1 outline-none" : "mx-auto w-full max-w-6xl flex-1 px-4 pb-6 pt-3 outline-none sm:pt-5 md:px-8"}>
          <WorkspaceViewport view={view}>{(p) => (
            <ErrorBoundary resetKey={p.route.join("/")}>
              <Suspense fallback={<div className={p.route.length ? "" : "min-h-dvh"}><PageSkeleton /></div>}>
                {/* Going from one note to the next stays on the same screen: the notebook reads its own address. */}
                <div key={(p.route[0] === "notebooks" ? p.route.slice(0, 2) : p.route).join("/")} className="animate-fade-up [animation-duration:.35s]">{render(p.route, p.id)}</div>
              </Suspense>
            </ErrorBoundary>
          )}</WorkspaceViewport>
        </main>
        <footer hidden={view.split} className={`mx-auto mt-auto w-full max-w-6xl shrink-0 space-y-4 px-4 md:px-8 md:pb-8 ${!shell ? "pb-8" : queueAway || liveRoom ? "pb-24" : "pb-4"}`}>
          {unlocked && <Suspense fallback={null}><AdSlot variant="banner" context="general" seed={new Date().getDate()} /></Suspense>}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-slate-200 pt-4 text-xs text-slate-500">
            <a href="#/about" className="hover:underline">{t("footer.about")}</a>
            <a href={`./privacy.html${i18n.language === "en" ? "#en" : ""}`} className="hover:underline">{t("footer.privacy")}</a>
            <a href={`./terms.html${i18n.language === "en" ? "#en" : ""}`} className="hover:underline">{t("footer.terms")}</a>
            <a href={shell ? "#/guides" : "./tools/"} onClick={(e) => { if (tabbed && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); void import("./workspace/actions").then((m) => m.openTab("#/guides")); } }} className="hover:underline">{t("footer.tools")}</a>
            <a href="https://github.com/havruta-app/havruta-app.github.io" target="_blank" rel="noopener noreferrer" className="hover:underline">{t("footer.source")}</a>
            <span>{t("footer.disclaimer")}</span>
          </div>
        </footer>
        {/* The place of the bottom bar on a phone (as tall as BottomNav), so the footer ends where the bar begins. */}
        {shell && <div aria-hidden className="shrink-0 md:hidden print:hidden" style={{ height: "calc(4.25rem + env(safe-area-inset-bottom))" }} />}
      </div>
      {shell && <BottomNav {...navProps} />}
      {shell && <Suspense fallback={null}><FeedbackBubble /></Suspense>}
      {tour && unlocked && <Suspense fallback={null}><Tour onClose={() => setTour(false)} /></Suspense>}
      {liveRoom && unlocked && <Suspense fallback={null}><RoomDock /></Suspense>}
      {queueAway && shell && <Suspense fallback={null}><LiveDock /></Suspense>}
    </div>
  );
}

/** The rest of the texts is still on its way: a skeleton, and after a while a way out. */
function WaitForTexts() {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => { const id = setTimeout(() => setSlow(true), 8000); return () => clearTimeout(id); }, []);
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 pt-20 md:px-8">
      <p role="status" className={slow ? "text-sm text-slate-600" : "sr-only"}>{t(slow ? "common.slow" : "common.loading")}</p>
      {slow && <button type="button" onClick={() => location.reload()} className="min-h-11 rounded-lg bg-brand-700 px-4 text-sm font-medium text-white">{t("crash.reload")}</button>}
      <PageSkeleton />
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-hidden>
      <div className="h-7 w-48 rounded-lg bg-slate-200" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-slate-200" />)}</div>
    </div>
  );
}
