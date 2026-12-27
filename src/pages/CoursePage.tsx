import { usePane } from "../workspace/pane";
import { MoreMenu } from "../components/MoreMenu";
import { safeHref } from "../lib/safe";
import "./course.css";
import { stripHtml } from "../util/html";
import { hasFiles } from "../moodle/fileLinks";
import { courseName, useCoursePrefs } from "../courses/prefs";
import { notebookLabel, notebookUrl } from "../courses/notebook";
import { CourseNameButton } from "../components/CourseNameEdit";
import { StaffContacts } from "../components/StaffContacts";
import { isDone } from "../moodle/submission";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { SITE_URL, whatsappUrl } from "../social/share";
import { useTranslation } from "react-i18next";
import { useOverrides } from "../components/Reminders";
import { useLiveQuery } from "dexie-react-hooks";
import type { CodeHint } from "../courses/codeMatch";
import { db, getKV, setKV, type Account, type Assignment, type CourseSection } from "../db/db";
import { useModulesOff } from "../modules";
import { isDemo } from "../demo/mode";
import { toast } from "../components/fx";
import { StaffKeyCard } from "../components/StaffKeyCard";
import { useDegrees } from "../grades/degreeStore";
import { DegreeTag } from "../components/Degrees";
import { changeVisibility, forStudents, moodleItemUrl, visibilityWay, type Way } from "../moodle/visibility";
import { clientFor, freshenContents, refreshStaffRoster, setCourseCode, syncCourseContents, verifyMembership } from "../moodle/sync";
import { RoleBadge } from "../components/RoleBadge";
import { Feed } from "../components/Feed";
import { AiChat, type AiPreset, type FileSource } from "../components/AiChat";
import { Alert, Button, Card, Field, Input, Textarea, errMsg, formatDate } from "../components/ui";
import { CourseTabs } from "../components/CourseTabs";
import { Materials, ViewToggle, savedView, type MaterialsView, type StaffEyes } from "../components/Materials";
import { CourseAvatar, courseLook } from "../components/look";
import { ColorButton, colorTarget } from "../components/CourseColor";
import { timeLeftText } from "../reminders";
import { CourseGrades } from "../components/CourseGrades";
import { syncErrorText } from "../components/syncErrors";
import { kindOf } from "../study/extract";

import { Recordings, useRecordingCount } from "../components/Recordings";
import { QuotaPills } from "../components/Quota";
import { CourseGroups } from "../components/CourseGroups";
import { isLocalCourse } from "../courses/local";
import { go, useSticky, usePageTitle } from "../components/hooks";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
const CoursePdfs = lazy(() => import("../components/CoursePdfs").then((m) => ({ default: m.CoursePdfs })));
const NotesTab = lazy(() => import("./NotesTab").then((m) => ({ default: m.NotesTab })));
const StaffTools = lazy(() => import("../components/StaffTools").then((m) => ({ default: m.StaffTools })));
const Announcements = lazy(() => import("../components/Announcements"));
const BulkDownloadModal = lazy(() => import("../components/BulkDownloadModal"));
const PastExams = lazy(() => import("../components/PastExams"));
const PartnerPanel = lazy(() => import("../components/PartnerPanel"));
const ExamHub = lazy(() => import("../components/ExamHub"));
const Reviews = lazy(() => import("../components/Reviews"));
const StarterDialog = lazy(() => import("../share/StarterDialog"));
const CourseSidePanel = lazy(() => import("../components/CourseSidePanel"));
const CourseOpinions = lazy(() => import("../campus/CourseOpinions"));
const StudyTab = lazy(() => import("../components/Study").then((m) => ({ default: m.StudyTab })));

type Tab = "materials" | "recordings" | "assignments" | "forums" | "grades" | "feed" | "exams" | "examhub" | "study" | "notes" | "ai" | "staff" | "reviews";

const SOCIAL = ["feed", "reviews"];
const LOCAL_TABS = [{ id: "notes", icon: "notebook" }, { id: "study", icon: "book" }, { id: "ai", icon: "sparkles" }] as const;

export function CoursePage({ courseId }: { courseId: string }) {
  const { t, i18n } = useTranslation();
  const pane = usePane();
  const params = new URLSearchParams(pane.hash().split("?")[1]), first = useRef(pane.hash());
  const prefs = useCoursePrefs(), nbUrl = notebookUrl(prefs[courseId]?.externalNotebookUrl);
  const [pack, setPack] = useState(() => /[?&]pack=1/.test(pane.hash()));
  const [openMsg, setOpenMsg] = useState<string | null>(null);
  const initialTab = (params.get("tab") as Tab) || (courseId.startsWith("local:") ? "notes" : "materials");
  const [kept, keepTab] = useSticky(`tab.${courseId}`, "");
  // Coming back opens the last tab, but never the course's feed or reviews: those open only when asked for.
  const [picked, setPicked] = useState<Tab>(params.get("tab") || SOCIAL.includes(kept) ? initialTab : (kept as Tab) || initialTab);
  const setTab = (x: Tab) => {
    setPicked(x); keepTab(x);
    if (/[?&]tab=/.test(pane.hash())) pane.replace(`#/course/${encodeURIComponent(courseId)}?tab=${x}`); // a refresh opens this tab, not the one the link named
  };
  // A link to another tab of the same course (help assistant, tour, dashboard) switches tabs in place.
  useEffect(() => {
    const h = () => {
      const q = new URLSearchParams(pane.hash().split("?")[1]);
      const t2 = q.get("tab") as Tab | null; if (t2) { setPicked(t2); keepTab(t2); }
      if (t2 === "staff" && q.get("tool")) setAsStudentState(false); // a link to a staff tool leaves the student preview
      if (q.get("pack")) setPack(true);
      const d = q.get("d"); if (d) setOpenMsg(d); // a link to one message while the forums tab is already open
    };
    if (pane.hash() !== first.current) h(); // the address changed while the page was still loading
    const off = pane.listen(h);
    return () => off();
  }, []);
  const course = useLiveQuery(() => db.courses.get(courseId), [courseId]);
  // The course's own number, from the university's open course list, when the short name does not say it.
  const named = course && `${course.shortname}|${course.fullname}`;
  useEffect(() => { if (named) void db.courses.get(courseId).then(async (c) => { if (c) await (await import("../courses/codeMatch")).resolveCode(c); }).catch(() => {}); }, [courseId, named]);
  const sections = useLiveQuery(() => db.sections.where("courseId").equals(courseId).toArray(), [courseId]);
  const unreadForums = useLiveQuery(() => db.discussions.where("courseId").equals(courseId).filter((d) => !d.read).count(), [courseId]) ?? 0;
  const recCount = useRecordingCount(courseId, sections);
  const assignments = useLiveQuery(() => db.assignments.where("courseId").equals(courseId).sortBy("duedate"), [courseId]);
  const doneCmids = useMemo(() => new Set((assignments ?? []).filter((a) => isDone(a.submissionStatus)).map((a) => a.cmid)), [assignments]);
  const [matView, setMatView] = useState<MaterialsView>(savedView);
  const [bulk, setBulk] = useState<string | null>(null); // "" = the whole course, else a section
  const grades = useLiveQuery(() => db.grades.where("courseId").equals(courseId).toArray(), [courseId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [verified, setVerified] = useState(false);
  const off = useModulesOff();
  const account = useLiveQuery(async () => { const c = await db.courses.get(courseId); return c ? db.accounts.get(c.accountId) : undefined; }, [courseId]);
  const questions = useLiveQuery(async () => {
    const c = await db.courses.get(courseId);
    if (!c) return [];
    return db.posts.where("courseHash").equals(c.courseHash).filter((p) => p.kind === "question" && !p.groupId && !p.hidden).toArray();
  }, [courseId]);

  // A personal course has no Moodle behind it: nothing to verify or sync.
  const local = courseId.startsWith("local:");
  useEffect(() => { if (local) return; verifyMembership(courseId).then(setVerified); void refreshStaffRoster(courseId); }, [courseId, local]);
  // Fetch the materials once when a course has none yet; never again on the same visit (a course with no
  // sections would otherwise sync over and over).
  const autoSynced = useRef("");
  useEffect(() => {
    if (!local && sections && sections.length === 0 && navigator.onLine && autoSynced.current !== courseId) { autoSynced.current = courseId; void refresh(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections?.length, courseId]);

  async function refresh() {
    setBusy(true); setErr("");
    try { await syncCourseContents(courseId); } catch (e) { setErr(syncErrorText(e, t)); } finally { setBusy(false); }
  }

  // Staff see what students see, as Moodle has it: read again when the page opens and on coming back from Moodle.
  const amStaff = course?.role === "staff", [way, setWay] = useState<Way>("");
  useEffect(() => {
    if (!amStaff || !account || local) return;
    if (isDemo()) { setWay("core_course_edit_module"); return; }
    void (async () => { setWay(await visibilityWay(account, await clientFor(account)).catch(() => "" as Way)); })();
    const fresh = () => { if (document.visibilityState === "visible") void freshenContents(courseId); };
    fresh();
    document.addEventListener("visibilitychange", fresh);
    return () => document.removeEventListener("visibilitychange", fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amStaff, account?.id, courseId]);
  const setMarks = (id: number, hide: boolean) => db.sections.where("courseId").equals(courseId).modify((x) => { for (const m of x.modules) if (m.id === id) { delete m.unlisted; if (hide) m.hidden = true; else delete m.hidden; } });
  const eyes: StaffEyes = {
    moodleUrl: (id) => moodleItemUrl(account!, course!.moodleId, id),
    ...(way ? { change: async (id: number, hide: boolean) => {
      try {
        const r = isDemo() ? "done" : await changeVisibility(await clientFor(account!), way, course!.moodleId, id, hide);
        if (r === "refused") { toast(t("materials.visFail"), 5000); return; }
        await setMarks(id, hide);
        toast(t(r === "already" ? (hide ? "materials.alreadyHidden" : "materials.alreadyShown") : hide ? "materials.hidden" : "materials.shown"));
      } catch { toast(t("materials.visFail"), 5000); }
    } } : {}),
  };

  const overrides = useOverrides();
  const { tracks: degreeTracks } = useDegrees();
  // Staff can preview the course as a student sees it (this tab only).
  const [asStudent, setAsStudentState] = useState(() => !/[?&]tab=staff&tool=/.test(pane.hash()) && sessionStorage.getItem(`havruta.asStudent.${courseId}`) === "1");
  usePageTitle(course ? courseName(course) : "", t("app.name"));
  const setAsStudent = (v: boolean) => { sessionStorage.setItem(`havruta.asStudent.${courseId}`, v ? "1" : "0"); setAsStudentState(v); if (v && tab === "staff") setTab("materials"); };
  if (!course) return null;
  const look = courseLook(course);
  const nowSec = Date.now() / 1000;
  const effective = (assignments ?? []).map((a) => ({ ...a, duedate: overrides[a.id]?.customDue ?? a.duedate })).sort((x, y) => x.duedate - y.duedate);
  const nextDue = course.role !== "staff" ? effective.find((a) => a.duedate > nowSec && !isDone(a.submissionStatus)) : undefined;
  const openAssignments = course.role !== "staff" ? effective.filter((a) => a.duedate > nowSec && !isDone(a.submissionStatus)).length : 0;
  const realStaff = course.role === "staff";
  const isStaff = realStaff && !asStudent, staffTools = isStaff && !off.includes("staff");
  // A link may ask for a tab that is switched off or not for this user: show the first one instead of an empty page.
  const tab: Tab = (picked === "staff" && !staffTools) || (picked === "reviews" && off.includes("reviews")) ? (courseId.startsWith("local:") ? "notes" : "materials") : picked;
  // The column beside the content belongs to the overview; tools, notes and discussions get the whole width.
  const beside = !local && (tab === "materials" || tab === "assignments");
  const newGrades = grades?.filter((g) => g.isNew && g.itemtype !== "course" && g.itemtype !== "category").length ?? 0;
  const staffName = isStaff ? account?.fullname : undefined;
  const aiFiles = courseFiles(sections ?? [], account);
  const hiddenCmids = new Set((sections ?? []).flatMap((x) => x.modules.filter((m) => x.hidden || m.hidden).map((m) => m.id)));
  const studyFiles = courseFiles(sections ?? [], account, (n) => !!kindOf(n));

  return (
    <div className="space-y-4" style={look.vars}>
      <header className="course-sky relative flex items-start gap-2 sm:gap-3">
        <a href="#/courses" aria-label={t("common.back")} title={t("common.back")} className="-ms-1 grid h-10 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="prev" /></a>
        <span className="max-sm:hidden"><CourseAvatar course={course} size={40} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-10 flex-wrap items-center gap-x-2">
            <h1 className="line-clamp-2 min-w-0 text-lg font-extrabold leading-tight text-slate-900 sm:text-2xl">{courseName(course)}</h1>
            <span className="inline-flex shrink-0 items-center"><CourseNameButton course={course} /><ColorButton target={colorTarget(course)} className="hover:!bg-white" /></span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            {!local && course.role === "staff" && <RoleBadge role={course.role} names={course.roleNames} />}
            {course.role !== "staff" && <DegreeTag of={course} tracks={degreeTracks} />}
            {!local && <bdi className="max-sm:hidden">{course.shortname}</bdi>}
            {!local && <StaffContacts courseId={courseId} />}
            {verified && <span className="font-medium text-emerald-800" title={`${t("course.verified")} · ${t("course.members")}: ${course.courseHash.slice(0, 10)}`}><AppIcon n="check" /> <span className="sr-only">{t("course.verified")}</span></span>}
            {nextDue && <span><AppIcon n="alarm" /> {t("course.nextDue", { when: timeLeftText(nextDue.duedate - Date.now() / 1000, i18n.language) })}</span>}
            {isLocalCourse(course) && <span><AppIcon n="notebook" /> {t("local.badge")}</span>}
          </div>
        </div>
        <div className="flex shrink-0 items-center">
          {!isLocalCourse(course) && <button type="button" onClick={refresh} disabled={busy} title={t("course.refresh")} aria-label={t(busy ? "common.syncing" : "course.refresh")} className="grid h-11 w-10 place-items-center rounded-xl text-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 md:h-10">
            <span aria-hidden className={busy ? "inline-block animate-spin" : ""}><AppIcon n="refresh" /></span>
          </button>}
          <MoreMenu icon label={t("course.actions")} items={[
            { icon: "box", label: t("starter.button"), onClick: () => setPack(true) },
            ...(local ? [] : [{ icon: "chat" as const, label: t("share.whatsappCourse"), external: true, href: whatsappUrl(t("share.courseText", { course: courseName(course), url: SITE_URL })) }]),
            ...(!local && (isDemo() || localStorage.getItem("havruta.mail.used") === "1") ? [{ icon: "mail" as const, label: t("mail.courseLink"), href: `#/mail?course=${encodeURIComponent(courseId)}` }] : []),
            ...(nbUrl ? [{ icon: "external" as const, label: t("nbLink.open", { name: prefs[courseId]?.externalNotebookLabel || notebookLabel(nbUrl) || t("nbLink.other") }), external: true, href: nbUrl }] : []),
            ...(isLocalCourse(course) ? [{ icon: "trash" as const, label: t("local.delete"), danger: true, onClick: () => void (async () => {
              if (!confirm(t("local.deleteConfirm", { name: courseName(course) }))) return;
              const { deleteLocalCourse } = await import("../courses/local"); await deleteLocalCourse(course.id); go("");
            })() }] : []),
          ]} />
        </div>
      </header>
      {pack && <Suspense fallback={null}><StarterDialog course={course} onClose={() => { setPack(false); if (/[?&]pack=1/.test(pane.hash())) pane.replace(pane.hash().replace(/([?&])pack=1&?/, "$1").replace(/[?&]$/, "")); }} /></Suspense>}
      {err && <Alert tone="error">{err}</Alert>}
      <div data-course-grid className={!beside ? "" : "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]"}>
      <div className="min-w-0 space-y-4">
      {realStaff && asStudent && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200" role="status">
          <span><AppIcon n="eye" /> {t("staffMode.previewing")}</span>
        </div>
      )}
      {realStaff && (
        <div role="radiogroup" aria-label={t("staffMode.label")} data-tour="staff-preview" className="flex w-fit rounded-xl bg-slate-100 p-0.5 text-xs">
          {([[false, "cap", "staff"], [true, "eye", "student"]] as const).map(([v, icon, k]) => (
            <button key={k} type="button" role="radio" aria-checked={asStudent === v} onClick={() => setAsStudent(v)} className={`min-h-9 rounded-lg px-3 md:min-h-8 ${asStudent === v ? "bg-white font-semibold shadow-sm" : "text-slate-600 hover:text-slate-900"}`}><AppIcon n={icon} /> {t(`staffMode.${k}`)}</button>
          ))}
        </div>
      )}
      <CourseTabs value={tab} onChange={setTab} memory={courseId} groups={isLocalCourse(course) ? LOCAL_TABS.map((x) => ({ id: x.id, icon: x.icon, label: t(`course.${x.id}`), tabs: [{ id: x.id, label: t(`course.${x.id}`) }] })) : [
        ...(staffTools ? [{ id: "staff", label: t("staffTools.tab"), icon: "cap", tabs: [{ id: "staff" as const, label: t("staffTools.tab") }] }] : []),
        { id: "files", label: t("course.group.files"), icon: "folderOpen", tabs: [
          { id: "materials" as const, label: t("course.materials") },
          ...(recCount ? [{ id: "recordings" as const, label: t("rec.tab"), badge: recCount, quiet: true }] : []),
        ] },
        { id: "assignments", label: t("course.assignments"), icon: "clipboard", tabs: [{ id: "assignments" as const, label: t("course.assignments"), badge: openAssignments }] },
        ...(course.role !== "staff" ? [{ id: "grades", label: t("course.grades"), icon: "chart", tabs: [{ id: "grades" as const, label: t("course.grades"), badge: newGrades }] }] : []),
        { id: "learn", label: t("course.group.learn"), icon: "book", tabs: [
          { id: "notes" as const, label: t("course.notes") },
          { id: "study" as const, label: t("course.study") },
          { id: "ai" as const, label: t("course.ai") },
          { id: "exams" as const, label: t("course.exams") },
          ...(course.role !== "staff" ? [{ id: "examhub" as const, label: t("examHub.tab") }] : []),
        ] },
        { id: "people", label: t("course.group.people"), icon: "chat", tabs: [
          { id: "forums" as const, label: t("forums.tab"), badge: unreadForums },
          { id: "feed" as const, label: t("course.feed") },
          ...(course.courseKey && !off.includes("reviews") ? [{ id: "reviews" as const, label: t("reviews.tab") }] : []),
        ] },
      ]} />
      {tab === "forums" && <Suspense fallback={<MaterialsSkeleton />}><Announcements key={openMsg ?? ""} courseId={courseId} initialOpen={openMsg ?? params.get("d") ?? undefined} /></Suspense>}
      {tab === "recordings" && sections && <Recordings full courseId={courseId} moodleId={course.moodleId} sections={sections} account={account} />}
      {tab === "staff" && staffTools && account?.authMode && <Alert tone="info"><AppIcon n="puzzle" /> {t("session.staff")}</Alert>}
      {tab === "staff" && staffTools && <Suspense fallback={null}><StaffTools course={course} account={account} /></Suspense>}
      {tab === "materials" && (
        !sections?.length ? (isLocalCourse(course) ? <Suspense fallback={<MaterialsSkeleton />}><CoursePdfs courseId={courseId} /></Suspense> : busy ? <MaterialsSkeleton /> : <EmptyState icon="folderOpen" text={t("course.noMaterials")} />) : (
          <div className="space-y-3">
            {!recCount && <Recordings courseId={courseId} moodleId={course.moodleId} sections={sections} account={account} />}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {hasFiles(sections) ? <button type="button" onClick={() => setBulk("")} aria-label={t("bulk.course")} title={t("bulk.course")} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"><AppIcon n="download" /><span className="ms-1.5 max-sm:hidden">{t("bulk.course")}</span></button> : <span />}
              <ViewToggle view={matView} onChange={setMatView} /></div>
            {bulk !== null && <Suspense fallback={null}><BulkDownloadModal course={course} sections={asStudent ? forStudents(sections) : sections} only={bulk || undefined} onClose={() => setBulk(null)} /></Suspense>}
            <Suspense fallback={<div className="h-10" />}><CoursePdfs courseId={courseId} /></Suspense>
            <Materials courseId={courseId} view={matView} onBulk={setBulk} doneCmids={doneCmids}
              sections={asStudent ? forStudents(sections) : sections} eyes={isStaff && account ? eyes : undefined} />
          </div>
        )
      )}
      {tab === "assignments" && (
        !assignments?.length ? <EmptyState icon="party" text={t("course.noAssignments")} /> :
          <div className="space-y-3">{!isStaff && <QuotaPills courseId={courseId} />}{assignments.map((a) => <AssignmentCard key={a.id} a={a} courseHash={course.courseHash} lang={i18n.language} isStaff={isStaff} courseName={courseName(course)} files={aiFiles} hidden={isStaff && hiddenCmids.has(a.cmid)} />)}</div>
      )}
      {tab === "grades" && course.role !== "staff" && <CourseGrades courseId={courseId} />}
      {tab === "examhub" && <Suspense fallback={<MaterialsSkeleton />}><ExamHub courseId={courseId} onTab={(to, extra) => { pane.replace(`#/course/${encodeURIComponent(courseId)}?tab=${to}${extra ? `&${extra}` : ""}`); setPicked(to as Tab); keepTab(to); }} /></Suspense>}
      {tab === "feed" && <CourseGroups course={course} />}
      {tab === "feed" && isStaff && account && <StaffKeyCard courseId={course.id} courseHash={course.courseHash} moodleUserId={account.userId} siteUrl={account.siteUrl} />}
      {tab === "feed" && <Feed courseId={courseId} courseHash={course.courseHash} courseKey={course.courseKey} altKey={course.altKey} context={`${course.fullname} ${course.shortname}`} staffName={staffName} />}
      {tab === "exams" && !isLocalCourse(course) && <Suspense fallback={null}><PastExams courseId={course.id} /></Suspense>}
      {tab === "exams" && <CourseCode courseId={course.id} code={course.courseCode} />}
      {tab === "exams" && <Feed key="exams" exams courseId={courseId} courseHash={course.courseHash} courseKey={course.courseKey} altKey={course.altKey} context={`${course.fullname} ${course.shortname}`} staffName={staffName} showAds={false} />}
      {tab === "reviews" && course.courseKey && <Suspense fallback={null}><CourseOpinions course={course} /></Suspense>}
      {tab === "reviews" && course.courseKey && <Suspense fallback={<MaterialsSkeleton />}><Reviews key={course.courseKey} course={course} /></Suspense>}
      {tab === "notes" && <Suspense fallback={<MaterialsSkeleton />}><NotesTab courseId={courseId} courseName={courseName(course)} open={params.get("note") ?? undefined} /></Suspense>}
      {tab === "study" && <Suspense fallback={<MaterialsSkeleton />}><StudyTab courseId={courseId} files={studyFiles} courseName={courseName(course)} /></Suspense>}
      {tab === "ai" && (
        <div data-tour="course-ai"><AiChat key={`${courseId}:${isStaff}`} scope={`course:${courseId}`} about={`${courseName(course)} (${course.shortname})`} who={isStaff ? "staff" : "student"}
          courseId={courseId} context={isStaff ? feedQuestions(questions ?? []) : undefined} contextLabel={t("chat.feedCtx")}
          presets={t(`chatPresets.course.${isStaff ? "staff" : "student"}`, { returnObjects: true }) as AiPreset[]}
          courseHash={course.courseHash} shareTitle={`${courseName(course)} — AI`} files={aiFiles} /></div>
      )}
      </div>
      {beside && (
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <Suspense fallback={<div aria-hidden className="space-y-4 max-lg:hidden"><div className="h-52 animate-pulse rounded-2xl bg-slate-100" /><div className="h-36 animate-pulse rounded-2xl bg-slate-100" /></div>}>
            <CourseSidePanel course={course} onTab={(x) => setTab(x)} onOpenMessage={(id) => { setOpenMsg(id); setTab("forums"); }} />
          </Suspense>
        </aside>
      )}
      </div>
    </div>
  );
}

function AssignmentCard({ a, courseHash, lang, isStaff, courseName, files, hidden }: { hidden: boolean; a: Assignment; courseHash: string; lang: string; isStaff: boolean; courseName: string; files: FileSource[] }) {
  // Set for a Moodle read through the extension: handing in happens there.
  const bySession = useLiveQuery(async () => { const c = await db.courses.get(a.courseId), acc = c && (await db.accounts.get(c.accountId)); return acc?.authMode ? acc.siteUrl : ""; }, [a.courseId]);
  const { t } = useTranslation();
  const pane = usePane();
  const [mode, setMode] = useState<"none" | "plan" | "submit" | "pair">(() => (new URLSearchParams(pane.hash().split("?")[1]).get("partner") === String(a.assignId) ? "pair" : "none"));
  const ai = (
    <AiChat compact scope={`assign:${a.id}`} courseId={a.courseId} about={`${courseName} — ${a.name}`} who={isStaff ? "staff" : "student"} contextLabel={t("chat.assignCtx")}
      context={`Assignment: ${a.name}\nDue: ${a.duedate ? new Date(a.duedate * 1000).toLocaleString(lang) : "-"}\n\nInstructions:\n${stripHtml(a.intro) || "(no instructions in Moodle)"}`}
      presets={t(`chatPresets.assign.${isStaff ? "staff" : "student"}`, { returnObjects: true }) as AiPreset[]} shareTitle={`${a.name} — AI`} files={files} />
  );
  return (
    <Card className="animate-fade-up">
      <div className="flex flex-wrap items-start gap-3">
        <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl ${isDone(a.submissionStatus) ? "bg-emerald-50" : "bg-amber-50"}`}>{isDone(a.submissionStatus) ? <AppIcon n="checkCircle" /> : <AppIcon n="clipboard" />}</span>
        <div className="min-w-0 flex-1 basis-52">
          <h3 className="font-semibold">{a.name}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <DueChip due={a.duedate} lang={lang} submitted={isDone(a.submissionStatus)} />
            {a.submissionStatus && <StatusChip status={a.submissionStatus} />}
            {hidden && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-900 ring-1 ring-amber-200"><AppIcon n="eyeOff" /> {t("materials.vis.hidden")}</span>}
          </div>
        </div>
        {isStaff ? (
          <div className="ms-auto flex items-center gap-2">
            <span className="text-xs text-slate-500">{t("roles.staffAssignmentNote")}</span>
            <Button variant={mode === "plan" ? "subtle" : "ghost"} className="!px-2.5 text-xs text-slate-500" onClick={() => setMode(mode === "plan" ? "none" : "plan")} aria-expanded={mode === "plan"}><AppIcon n="sparkles" /> {t("chat.assignAi")}</Button>
          </div>
        ) : (
          <div className="ms-auto flex flex-wrap gap-2">
            <Button variant={mode === "pair" ? "subtle" : "ghost"} className="!px-2.5 text-xs text-slate-500" onClick={() => setMode(mode === "pair" ? "none" : "pair")} aria-expanded={mode === "pair"}><AppIcon n="users" /> {t("partner.open")}</Button>
            <Button variant={mode === "plan" ? "subtle" : "ghost"} className="!px-2.5 text-xs text-slate-500" onClick={() => setMode(mode === "plan" ? "none" : "plan")} aria-expanded={mode === "plan"}><AppIcon n="sparkles" /> {t("chat.assignAi")}</Button>
            <Button variant={mode === "submit" ? "primary" : "subtle"} onClick={() => setMode(mode === "submit" ? "none" : "submit")}><AppIcon n="upload" /> {t("assign.submit")}</Button>
          </div>
        )}
      </div>
      {a.intro && <p className="prose-pre mt-2 text-sm text-slate-600">{stripHtml(a.intro)}</p>}
      {mode === "plan" && <div className="mt-3">{ai}</div>}
      {mode === "submit" && (bySession ? <MoodleOnly href={`${bySession}/mod/assign/view.php?id=${a.cmid}`} /> : <GuidedSubmit a={a} />)}
      {mode === "pair" && <Suspense fallback={null}><PartnerPanel a={a} courseHash={courseHash} /></Suspense>}
    </Card>
  );
}

/** Session mode only reads: handing in is done on the assignment's own page. */
function MoodleOnly({ href }: { href: string }) {
  const { t } = useTranslation();
  return <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-4 text-sm"><p>{t("session.submit")}</p><a href={safeHref(href)} target="_blank" rel="noopener noreferrer" className="act">{t("session.openMoodle")}</a></div>;
}

/** Guided submission: draft first, explicit confirmation before submit-for-grading. */
function GuidedSubmit({ a }: { a: Assignment }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [drafted, setDrafted] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function client() {
    const course = await db.courses.get(a.courseId);
    const acc = course && (await db.accounts.get(course.accountId));
    if (!acc) throw new Error("No account");
    return clientFor(acc);
  }

  async function saveDraft() {
    setBusy(true); setMsg(null);
    try {
      const c = await client();
      const draftItemId = file ? await c.uploadDraft(file) : undefined;
      await c.saveSubmission(a.assignId, { text: text || undefined, draftItemId });
      setDrafted(true);
      setMsg({ tone: "success", text: t("assign.draftSaved") });
    } catch (e) { setMsg({ tone: "error", text: errMsg(e) }); } finally { setBusy(false); }
  }

  async function finalSubmit() {
    setBusy(true); setMsg(null);
    try {
      await (await client()).submitForGrading(a.assignId, true);
      await db.assignments.update(a.id, { submissionStatus: "submitted" });
      setMsg({ tone: "success", text: t("assign.submitted") });
    } catch (e) { setMsg({ tone: "error", text: errMsg(e) }); } finally { setBusy(false); }
  }

  return (
    <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4">
      <h4 className="font-semibold">{t("assign.guidedTitle")}</h4>
      <Alert tone="warn">{t("assign.integrity")}</Alert>
      <Field label={t("assign.text")}><Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <Field label={t("assign.file")}><Input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
      <Button variant="subtle" onClick={saveDraft} disabled={busy || (!text && !file)}>{t("assign.saveDraft")}</Button>
      {drafted && (
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
            {t("assign.finalConfirm")}
          </label>
          <Button onClick={finalSubmit} disabled={!confirmed || busy}>{t("assign.final")}</Button>
        </div>
      )}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </div>
  );
}

function DueChip({ due, lang, submitted }: { due: number; lang: string; submitted: boolean }) {
  const { t } = useTranslation();
  if (!due) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{t("assign.noDue")}</span>;
  const left = due - Date.now() / 1000;
  // Submitted work is never shown as urgent or late, whether its date has passed or not.
  const cls = submitted ? "bg-slate-100 text-slate-600" : left < 0 ? "bg-red-50 text-red-800" : left < 86400 ? "bg-red-50 text-red-800" : left < 3 * 86400 ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-800";
  return <span className={`rounded-full px-2 py-0.5 ${cls}`} title={formatDate(due * 1000, lang)}><AppIcon n="alarm" /> {formatDate(due * 1000, lang)}{left > 0 && !submitted ? ` · ${timeLeftText(left, lang)}` : left < 0 && !submitted ? ` · ${t("assign.late")}` : ""}</span>;
}

function StatusChip({ status }: { status: string }) {
  const { t } = useTranslation();
  const cls = isDone(status) ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" : status === "draft" ? "bg-violet-50 text-violet-800" : "bg-slate-100 text-slate-600";
  const icon = isDone(status) ? "check" : status === "draft" ? "pencil" : "•";
  return <span className={`rounded-full px-2 py-0.5 font-medium ${cls}`}><AppIcon n={icon} /> {t(`assign.statusName.${status}`, { defaultValue: status })}</span>;
}

export function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      {/* A soft halo with two orbiting dots around the icon: friendlier than an empty box. */}
      <div className="relative grid h-24 w-24 place-items-center" aria-hidden>
        <svg viewBox="0 0 96 96" className="absolute inset-0 text-brand-400">
          <circle cx="48" cy="48" r="40" fill="currentColor" opacity="0.08" />
          <circle cx="48" cy="48" r="30" fill="currentColor" opacity="0.1" />
          <circle cx="48" cy="48" r="44" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="2 7" strokeLinecap="round" />
          <g className="origin-center motion-safe:animate-spin" style={{ animationDuration: "14s" }}><circle cx="48" cy="4" r="3.5" fill="currentColor" opacity="0.55" /><circle cx="86" cy="70" r="2.5" fill="currentColor" opacity="0.35" /></g>
        </svg>
        <IconBadge n={icon} tone="sky" size={56} className="relative animate-float" />
      </div>
      <p className="max-w-sm text-sm text-slate-500">{text}</p>
    </div>
  );
}

function MaterialsSkeleton() {
  return <div className="animate-pulse space-y-3" aria-hidden>{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-2xl bg-slate-200" />)}</div>;
}

const AI_FILE = /\.(pdf|png|jpe?g|gif|webp|txt|md|py|c|h|cpp|java|js|ts|json|csv|tex|m|r|sql)$/i;

/** Course files the AI chat can read, downloaded from Moodle only when picked. */
function courseFiles(sections: CourseSection[], account?: Account, accept: (name: string) => boolean = (n) => AI_FILE.test(n)): FileSource[] {
  if (!account) return [];
  return sections.flatMap((s) => s.modules.flatMap((m) => (m.files ?? []).filter((f) => accept(f.filename)).map((f) => ({
    name: f.filename,
    load: async () => (await clientFor(account)).file(f.fileurl),
  }))));
}


/** What the course chat sees: the syllabus from Moodle, what is due, and (for staff) recent questions. */
/** Recent questions from the open course feed, without who asked them: for the teaching staff's assistant. */
function feedQuestions(questions: { title?: string; body: string }[]) {
  return questions.length ? `# Recent student questions in the course feed\n${questions.slice(-60).map((q) => `- ${q.title ? q.title + ": " : ""}${q.body.slice(0, 600)}`).join("\n")}` : "";
}

/** The code that links this course across semesters, with a way to fix it. */
function CourseCode({ courseId, code }: { courseId: string; code?: string }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(code ?? "");
  const hint = useLiveQuery(() => getKV<CodeHint | null>(`course.codeHint.${courseId}`, null), [courseId]);
  if (!code) return null;
  const answer = async (yes: boolean) => { if (yes) await save(hint!.code); else await setKV(`course.codeNo.${courseId}`, hint!.code); await setKV(`course.codeHint.${courseId}`, null); };
  const save = async (v: string) => { const next = await setCourseCode(courseId, v); setValue(next); setEditing(false); };
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600" title={t("semesters.codeHint")}>
      <span><AppIcon n="link" /> {t("semesters.code")}:</span>
      {editing ? (
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); void save(value); }}>
          <input dir="auto" value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} aria-label={t("semesters.code")} className="rounded border border-slate-300 px-2 py-0.5" />
          <button type="submit" className="act">{t("semesters.save")}</button>
          <button type="button" className="text-slate-500 underline" onClick={() => void save("")}>{t("semesters.reset")}</button>
        </form>
      ) : (
        <>
          <bdi className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">{code}</bdi>
          <button type="button" className="act" onClick={() => { setValue(code); setEditing(true); }}>{t("semesters.edit")}</button>
        </>
      )}
      {hint && hint.code !== code && !editing && (
        <span data-code-hint className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-2 py-1 text-amber-900">
          <span>{t("semesters.found")} <bdi className="font-mono">{hint.code}</bdi> · <bdi>{hint.name}</bdi></span>
          <button type="button" className="font-medium underline" onClick={() => void answer(true)}>{t("semesters.useFound")}</button>
          <button type="button" className="underline" onClick={() => void answer(false)}>{t("semesters.notFound")}</button>
        </span>
      )}
    </div>
  );
}
