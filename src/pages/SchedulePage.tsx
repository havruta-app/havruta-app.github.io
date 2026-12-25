import { usePane } from "../workspace/pane";
import "./schedule.css";
import { MoreMenu, type MenuItem } from "../components/MoreMenu";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFocusTrap } from "../components/useFocusTrap";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { Alert, Button, Card, Input, Select, PageTitle } from "../components/ui";
import { toast } from "../components/fx";
import { db, getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";
import { codeForms, courseCodeOf } from "../mail/match";
import {
  DEFAULT_PREFS, buildCourse, lanes, measure, decodePlan, encodePlan, examTable, hhmm, lessonsOf, noCreditPairs, prereqCheck, timetableIcs,
  type Lesson, type Option, type PlanCourse, type Prefs,
} from "../schedule/model";
import { coursesOf, semesterKey, semesters, SOURCE_URL, type Semester } from "../schedule/technion";
import { isStaticSem, isStaticSource, parseShareSem, shareSem, STATIC_SOURCES, staticCourses, staticSemesters, staticSourceOfSite, type StaticSemester, type StaticSource } from "../schedule/static";
import { isTauSem, tauCourses, tauSemesters, TAU_SOURCE_URL, type TauSemester } from "../schedule/tau";
import { bguCourse, bguIndex, bguSemesters, BGU_SOURCE_URL, type BguSemester } from "../schedule/bgu";
import { track } from "../usageLazy";
import { useSolve } from "../schedule/useSolve";
import { examItems } from "../schedule/model";
import { resolveBounds, termAt, termOf } from "../schedule/semesterDates";
import { SemesterBounds } from "../schedule/SemesterBounds";
import { useIsAdmin } from "../admin/useIsAdmin";
import { isCampus } from "../campus/registry";
import { headline, lecturersOf } from "../campus/staff";
import { loadHistograms } from "../campus/data";
import type { Histograms } from "../campus/types";
import { semLabel as shortSem } from "../util/semester";
import type { Hit } from "../schedule/allCatalogs";
import { AppIcon } from "../components/ui/AppIcons";
import { codeTarget, ColorButton } from "../components/CourseColor";
import { courseBlock, planTones, tonesVersion, toneVars, type Tone } from "../components/ui/palette";
import { degreeOf } from "../grades/degrees";
import { useDegrees } from "../grades/degreeStore";
const DegreeTree = lazy(() => import("../schedule/DegreeTree"));
const CatalogTools = lazy(() => import("../schedule/CatalogTools"));
const CourseInsights = lazy(() => import("../campus/CourseInsights"));
const AdminCatalog = lazy(() => import("../schedule/AdminCatalog"));
const ImportToCalendarDialog = lazy(() => import("../schedule/ImportDialog").then((m) => ({ default: m.ImportToCalendarDialog })));

type Source = "technion" | "tau" | "bgu" | StaticSource | "manual";
const INSTITUTION_SOURCE: Record<string, Source> = { "il-technion": "technion", "il-tau": "tau", "il-bgu": "bgu",
  ...Object.fromEntries(Object.entries(STATIC_SOURCES).map(([src, v]) => [v.institution, src as Source])) };
const institutionOf = (s: Source) => Object.entries(INSTITUTION_SOURCE).find(([, v]) => v === s)?.[0];
/** The buildings of a course, without room numbers. */
const placesOf = (c: PlanCourse) => [...new Set(c.groups.flatMap((g) => g.lessons).map((l) => (l.where ?? "").replace(/\s*\d+\s*$/, "").trim()).filter((w) => /\p{L}{2}/u.test(w)))].slice(0, 5);
const SOURCES: Source[] = ["technion", "tau", "bgu", ...(Object.keys(STATIC_SOURCES) as StaticSource[])];
const isBguSem = (s: string) => /^\d{4}-\d$/.test(s);
interface Plan { source: Source; sem: string; codes: string[]; manual: PlanCourse[]; prefs: Prefs; locked: Record<string, string>; done?: string[]; mode?: "auto" | "self"; build?: Record<string, Record<string, string>>; extra?: { from: string; to: string }[]; /** Teaching dates the student set, by "source:semester". */ dates?: Record<string, { start: string; end: string }> }
const KEY = "schedule.plan";
const IMPORTED = "sched.imported";
const NONE: PlanCourse[] = [], NONE_E: { from: string; to: string }[] = [];
const EMPTY: Plan = { source: "manual", sem: "", codes: [], manual: [], prefs: DEFAULT_PREFS, locked: {}, done: [] };
const DAYS = [0, 1, 2, 3, 4, 5];
const HOURS = Array.from({ length: 17 }, (_, i) => 6 + i); // 06:00 … 22:00

/** A course's color as a bar at the start of its row. */
const bar = (tones: Map<string, Tone>, code: string) => ({ ...toneVars(tones.get(code) ?? "slate"), borderInlineStartWidth: 4, borderInlineStartColor: "var(--course-accent)" });
const norm = (s: string) => s.toLowerCase().replace(/[\u0591-\u05C7"'״׳]/g, "").replace(/\s+/g, " ").trim();

/** A day over its column. On a phone only the Hebrew letter: a cut-off "Thursday" (ה׳) reads as "Friday" (ו׳). */
function DayHead({ d }: { d: number }) {
  const { i18n } = useTranslation(), at = new Date(2024, 0, 7 + d);
  const name = (weekday: "short" | "narrow") => new Intl.DateTimeFormat(i18n.language, { weekday }).format(at);
  return i18n.language === "he" ? <><span className="sm:hidden">{name("narrow")}</span><span className="max-sm:hidden">{name("short")}</span></> : <>{name("short")}</>;
}

export function SchedulePage() {
  const { t, i18n } = useTranslation();
  const he = i18n.language.startsWith("he");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [sems, setSems] = useState<Semester[]>([]);
  const [bguSems, setBguSems] = useState<BguSemester[]>([]);
  const [tauSems, setTauSems] = useState<TauSemester[]>([]);
  const [staticSems, setStaticSems] = useState<StaticSemester[]>([]);
  const [adding, setAdding] = useState("");
  const [catalog, setCatalog] = useState<PlanCourse[] | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const [editing, setEditing] = useState<PlanCourse | null>(null);
  const [info, setInfo] = useState<string | null>(null), aboutBox = useRef<HTMLElement>(null);
  const pane = usePane();
  const [shared] = useState(() => { const x = new URLSearchParams(pane.hash().split("?")[1] ?? "").get("plan"); return x ? decodePlan(x) : null; });
  const [sharedOpen, setSharedOpen] = useState(!!shared);
  /** Courses already taken, from every Moodle account's course list (8-digit codes). */
  const taken = useLiveQuery(async () => new Set((await db.courses.toArray()).flatMap((c) => codeForms(courseCodeOf(c as { courseCode?: string; shortname?: string })).filter((f) => f.length === 8))), []);
  /** Courses of the newest semester on the list: taken now, not passed yet. */
  const enrolled = useLiveQuery(async () => {
    const cs = (await db.courses.toArray()).filter((c) => c.role !== "staff" && c.semester);
    const last = cs.map((c) => c.semester!).sort().at(-1);
    return cs.filter((c) => c.semester === last).map((c) => ({ name: c.fullname, forms: codeForms(courseCodeOf(c as { courseCode?: string; shortname?: string })) }));
  }, []);
  /** The universities this student is connected to, among those with automatic data (none: show them all). */
  const mine = useLiveQuery(async () => {
    const accounts = await db.accounts.toArray(), ids = new Set(accounts.map((a) => a.institutionId)), bySite = new Set<Source | null>(accounts.map((a) => staticSourceOfSite(a.siteUrl)));
    return (Object.entries(INSTITUTION_SOURCE) as [string, Source][]).filter(([inst, src]) => ids.has(inst) || bySite.has(src)).map(([, src]) => src);
  }, []);
  const home = mine === undefined ? undefined : (mine[0] ?? "manual");

  // Load the saved plan; first visit picks the Technion catalog when a Technion account is connected.
  // Changes made elsewhere (the other pane, another browser tab) show here too; our own writes come back and are skipped.
  const stored = useLiveQuery(() => getKV<Plan | null>(KEY, null), []), wrote = useRef<string[]>([]);
  const save = (p: Plan) => { wrote.current.push(JSON.stringify(p)); void setKV(KEY, p); };
  useEffect(() => {
    if (!stored) return;
    const own = wrote.current.lastIndexOf(JSON.stringify(stored));
    if (own >= 0) { wrote.current.splice(0, own); return; }
    setPlan({ ...EMPTY, ...stored, prefs: { ...DEFAULT_PREFS, ...stored.prefs } });
  }, [stored]);
  useEffect(() => { if (plan === null && home !== undefined) void getKV<Plan | null>(KEY, null).then((p) => { if (!p) setPlan({ ...EMPTY, source: home as Source }); }); }, [home, plan]);
  const update = (p: Partial<Plan>) => setPlan((cur) => { const n = { ...(cur ?? EMPTY), ...p }; save(n); return n; });

  // Technion catalog
  // Only the latest request may fill the list, and a semester list may only change the source it was asked for.
  const loadId = useRef(0), srcNow = useRef<string | undefined>(undefined);
  srcNow.current = plan?.source;
  const load = (p: Promise<PlanCourse[] | null>) => {
    const id = ++loadId.current;
    setCatalog(null);
    p.then((c) => { if (id === loadId.current) setCatalog(c); }, () => { if (id === loadId.current) setLoadErr(t("schedule.loadFailed")); });
  };
  useEffect(() => {
    if (plan?.source !== "technion") return;
    setLoadErr("");
    void semesters().then((s) => { if (srcNow.current !== "technion") return; setSems(s); if (!s.some((x) => semesterKey(x) === plan.sem) && s[0]) update({ sem: semesterKey(s[0]), codes: [], locked: {} }); }).catch(() => setLoadErr(t("schedule.loadFailed")));
  }, [plan?.source]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tel Aviv catalog
  useEffect(() => {
    if (plan?.source !== "tau") return;
    setLoadErr(""); loadId.current++; setCatalog(null);
    void tauSemesters().then((s) => { if (srcNow.current !== "tau") return; setTauSems(s); if (!isTauSem(plan.sem) && s[0]) update({ sem: s[0].id, codes: [], locked: {} }); }).catch(() => setLoadErr(t("schedule.loadFailed")));
  }, [plan?.source]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (plan?.source !== "tau" || !isTauSem(plan.sem)) return;
    load(tauCourses(plan.sem));
  }, [plan?.source, plan?.sem]); // eslint-disable-line react-hooks/exhaustive-deps
  // Haifa, Hebrew University… (our weekly copy, one file per semester)
  useEffect(() => {
    if (!plan || !isStaticSource(plan.source)) return;
    setLoadErr(""); loadId.current++; setCatalog(null); setStaticSems([]);
    const src = plan.source;
    void staticSemesters(src).then((s) => { if (srcNow.current !== src) return; setStaticSems(s); const first = s.find((x) => !x.id.endsWith(".3")) ?? s[0]; if (!s.some((x) => x.id === plan.sem) && first) update({ sem: first.id, codes: [], locked: {} }); }).catch((e) => setLoadErr(t(String(e).includes("HTTP 404") ? "schedule.notReady" : "schedule.loadFailed")));
  }, [plan?.source]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!plan || !isStaticSource(plan.source) || !isStaticSem(plan.sem) || !staticSems.some((x) => x.id === plan.sem)) return;
    load(staticCourses(plan.source, plan.sem));
  }, [plan?.source, plan?.sem, staticSems]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ben-Gurion catalog (search list; a course's groups load when it is added)
  useEffect(() => {
    if (plan?.source !== "bgu") return;
    setLoadErr(""); loadId.current++; setCatalog(null);
    void bguSemesters().then((s) => { if (srcNow.current !== "bgu") return; setBguSems(s); const first = s.find((x) => !x.id.endsWith("-3")) ?? s[0]; if (!isBguSem(plan.sem) && first) update({ sem: first.id, codes: [], locked: {} }); }).catch(() => setLoadErr(t("schedule.loadFailed")));
  }, [plan?.source]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (plan?.source !== "bgu" || !isBguSem(plan.sem)) return;
    load(bguIndex(plan.sem));
  }, [plan?.source, plan?.sem]); // eslint-disable-line react-hooks/exhaustive-deps
  const sem = sems.find((s) => semesterKey(s) === plan?.sem);
  // A catalog the student pasted or loaded from a file
  useEffect(() => { if (plan?.source === "manual") { setLoadErr(""); load(getKV<PlanCourse[] | null>(IMPORTED, null)); } }, [plan?.source]);
  useEffect(() => {
    if (plan?.source !== "technion" || !sem) return;
    load(coursesOf(sem));
  }, [plan?.source, sem]); // eslint-disable-line react-hooks/exhaustive-deps

  const basket: PlanCourse[] = useMemo(() => {
    if (!plan) return [];
    const fromCat = (plan.source === "technion" || plan.source === "tau" || isStaticSource(plan.source)) && catalog ? plan.codes.map((c) => catalog.find((x) => x.code === c)).filter(Boolean) as PlanCourse[] : [];
    return [...fromCat, ...plan.manual];
  }, [plan, catalog]);

  const tones = useMemo(() => planTones(basket.map((c) => c.code)), [basket, tonesVersion()]);
  const { result, busy: solving } = useSolve(basket, plan?.prefs, plan?.locked);
  useEffect(() => setIdx(0), [result]);
  const opt: Option | undefined = result?.options[Math.min(idx, (result?.options.length ?? 1) - 1)];
  const self = plan?.mode === "self";
  const built = useMemo(() => basket.map((c) => ({ c, s: buildCourse(c, plan?.build?.[c.code]) })), [basket, plan?.build]);
  /** The groups to copy, share and export: the suggested timetable, or what was built by hand so far. */
  const picks: Record<string, string> | undefined = self
    ? (built.some((x) => x.s.done) ? Object.fromEntries(built.filter((x) => x.s.done).map((x) => [x.c.code, x.s.group!])) : undefined)
    : opt?.picks;

  /** Courses in the shown timetable: an elective that was left out has no exam to plan for. */
  const shownCourses = self ? basket : basket.filter((c) => !opt?.skip?.includes(c.code));

  const hits = useMemo(() => {
    if (!catalog || q.trim().length < 2) return [];
    const n = norm(q), digits = q.replace(/\D/g, "");
    const forms = digits.length >= 5 ? codeForms(digits) : [];
    const inBasket = new Set([...(plan?.codes ?? []), ...(plan?.manual ?? []).map((c) => c.code)]);
    return catalog.filter((c) => !inBasket.has(c.code) && (forms.some((f) => c.code.includes(f)) || (digits.length >= 3 && c.code.replace(/\D/g, "").includes(digits)) || norm(c.name).includes(n))).slice(0, 12);
  }, [catalog, q, plan?.codes, plan?.manual]);

  /** Past averages, beside every course in the search and in the plan. */
  const [past, setPast] = useState<Histograms | null>(null);
  const campusId = plan && isCampus(plan.source) ? plan.source : null;
  useEffect(() => { let live = true; setPast(null); if (campusId) void loadHistograms(campusId).then((h) => live && setPast(h)).catch(() => {}); return () => { live = false; }; }, [campusId]);
  const pastMean = (code: string) => { const h = headline(past, code); return h ? <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-xs tabular-nums text-slate-600" title={t("campus.meanIn", { sem: shortSem(h.semester, t) })}>{t("campus.mean")} {h.mean.toLocaleString(undefined, { maximumFractionDigits: 1 })}</span> : null; };

  const [importOpen, setImportOpen] = useState(false);
  const [treeOpen, setTreeOpen] = useState(() => /[?&]tree=1/.test(pane.hash()));
  useEffect(() => {
    const h = () => { if (/[?&]tree=1/.test(pane.hash())) setTreeOpen(true); };
    const off = pane.listen(h); return () => off();
  }, []);
  const [toolsOpen, setToolsOpen] = useState(false);
  // The tree shows this semester's courses and the basket; anything older on the list counts as passed.
  const treeBasket = useMemo(() => {
    const now = (enrolled ?? []).map((e) => catalog?.find((c) => e.forms.includes(c.code)) ?? { code: e.forms.find((f) => f.length === 8) ?? e.forms[0] ?? e.name, name: e.name, groups: [] } as PlanCourse);
    return [...new Map([...now, ...basket].map((c) => [c.code, c])).values()];
  }, [enrolled, catalog, basket]);
  // With more than one degree the tree can show one of them. A planned course that isn't on the Moodle list belongs to the degree studied now.
  const deg = useDegrees();
  const codeDegree = useLiveQuery(async () => new Map((await db.courses.filter((c) => c.role !== "staff").toArray()).flatMap((c) => codeForms(courseCodeOf(c as { courseCode?: string; shortname?: string })).map((f) => [f, c.degreeId ?? ""] as const))), []);
  const treeDegrees = useMemo(() => (deg.multi && deg.active ? { tracks: deg.tracks, view: deg.view, onView: (v: string) => void deg.setView(v), of: (code: string) => (codeDegree?.has(code) ? degreeOf({ degreeId: codeDegree.get(code) }, deg.tracks) : treeBasket.some((c) => c.code === code) ? deg.active!.id : undefined) } : undefined), [deg.multi, deg.tracks, deg.view, codeDegree, treeBasket]);
  const doneList = plan?.done;
  const passed = useCallback((code: string) => !!doneList?.includes(code) || (!!taken?.has(code) && !(enrolled ?? []).some((e) => e.forms.includes(code))), [doneList, taken, enrolled]);
  const admin = useIsAdmin();
  const [adminAll, setAdminAll] = useState(false);
  const imported = useLiveQuery(() => db.classes.filter((c) => c.source === "timetable" && !c.deleted).count(), [], 0);
  const term = useMemo(() => termOf(plan?.source ?? "", plan?.sem ?? "") ?? termAt(), [plan?.source, plan?.sem]);
  const datesKey = `${plan?.source}:${plan?.sem}`;
  /** First and last day of teaching, for everything that repeats weekly. */
  const { bounds, auto } = useMemo(() => {
    const of = plan?.source === "tau" ? tauSems.find((s) => s.id === plan.sem) : plan?.source === "technion" ? sem : staticSems.find((s) => s.id === plan?.sem);
    const all = (catalog ?? []).flatMap((c) => c.examA ?? []);
    const input = { term, catalog: of, exams: all.length ? all : basket.map((c) => c.examA) };
    return { bounds: resolveBounds({ ...input, user: plan?.dates?.[datesKey] }), auto: resolveBounds(input) };
  }, [term, datesKey, plan?.dates, plan?.source, plan?.sem, tauSems, sem, staticSems, catalog, basket]);
  if (!plan) return <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />;
  const setDates = async (v: { start: string; end: string } | undefined) => {
    const dates = { ...plan.dates }; delete dates[datesKey];
    update({ dates: v ? { ...dates, [datesKey]: v } : dates });
    if (!imported) return;
    const { moveImported } = await import("../schedule/cleanup");
    if (await moveImported(basket.map((c) => c.code), v ? { startIso: v.start, endIso: v.end, by: "user" } : auto)) toast(t("schedule.bounds.moved"));
  };

  const points = basket.reduce((s, c) => s + (c.points ?? 0), 0);
  const lessons = opt ? lessonsOf(basket, opt.picks) : [];
  const showFri = lessons.some((l) => l.day === 5);
  const days = DAYS.filter((d) => d < 5 || showFri);
  const first = Math.max(6, Math.min(8, ...lessons.map((l) => Math.floor(l.start / 60))));
  const last = Math.min(22, Math.max(18, ...lessons.map((l) => Math.ceil(l.end / 60))));
  const hours = HOURS.filter((h) => h >= first && h < last);
  const dayName = (d: number) => new Intl.DateTimeFormat(i18n.language, { weekday: "short" }).format(new Date(2024, 0, 7 + d));
  const nameOf = (code: string) => basket.find((c) => c.code === code)?.name ?? catalog?.find((c) => c.code === code)?.name ?? code;
  const has = (code: string) => !!taken?.has(code) || !!plan.done?.includes(code);
  const toggleDone = (code: string) => update({ done: plan.done?.includes(code) ? plan.done.filter((x) => x !== code) : [...(plan.done ?? []), code] });
  const missingPre = basket.filter((c) => !prereqCheck(c.prereq, has).ok);
  const clashCredit = noCreditPairs(basket);
  const share = async () => {
    if (!picks || !plan.sem) return;
    track("timetable-share");
    const url = `${location.origin}${location.pathname}#/schedule?plan=${encodePlan({ sem: isStaticSource(plan.source) ? shareSem(plan.source, plan.sem) : plan.sem, picks: Object.fromEntries(Object.entries(picks).filter(([c]) => /^\d/.test(c))) })}`;
    if (navigator.share) { try { await navigator.share({ title: t("schedule.title"), url }); return; } catch { /* cancelled: fall back to copy */ } }
    await navigator.clipboard.writeText(url).catch(() => {});
    toast(t("schedule.linkCopied"));
  };
  const loadShared = async () => {
    if (!shared) return;
    if (isBguSem(shared.sem)) {
      try {
        const got = await Promise.all(Object.keys(shared.picks).map((id) => bguCourse(shared.sem, id)));
        update({ source: "bgu", sem: shared.sem, codes: [], manual: [...plan.manual.filter((c) => c.manual), ...got], locked: shared.picks });
      } catch { toast(t("schedule.loadFailed")); return; }
    } else {
      const st = parseShareSem(shared.sem);
      if (st) update({ source: st.src, sem: st.sem, codes: Object.keys(shared.picks), locked: shared.picks });
      else update({ source: isTauSem(shared.sem) ? "tau" : "technion", sem: shared.sem, codes: Object.keys(shared.picks), locked: shared.picks });
    }
    setSharedOpen(false); pane.replace("#/schedule");
  };
  /** Ben-Gurion: fetch the course's groups, then keep it with the plan (works offline afterwards). */
  const addBgu = async (c: PlanCourse) => {
    setAdding(c.code); setQ("");
    try { const full = await bguCourse(plan.sem, c.code); setPlan((cur) => { const n = { ...(cur ?? EMPTY), manual: [...(cur?.manual ?? []), full] }; save(n); return n; }); setInfo(full.code); }
    catch { toast(t("schedule.loadFailed")); }
    finally { setAdding(""); }
  };
  /** Admin search result from any institution: switch to it and add the course. */
  const pickAnywhere = async (h: Hit) => {
    if (h.source === "bgu") {
      try { const full = await bguCourse(h.sem, h.code); update({ source: "bgu", sem: h.sem, codes: [], manual: [full], locked: {} }); }
      catch { toast(t("schedule.loadFailed")); }
    } else update({ source: h.source as Source, sem: h.sem, codes: [h.code], manual: [], locked: {} });
    toast(t("schedule.admin.added", { name: h.name }));
  };
  /** The course in the wide area below: the one picked last, or simply the first. */
  const known = basket.filter((c) => !c.manual), about = known.find((c) => c.code === info) ?? known[0];
  const showAbout = (code: string) => { setInfo(code); requestAnimationFrame(() => aboutBox.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })); };
  const remove = (code: string) => {
    const locked = { ...plan.locked }; delete locked[code];
    update({ codes: plan.codes.filter((c) => c !== code), manual: plan.manual.filter((c) => c.code !== code), locked });
  };
  const lock = (code: string, group: string) => update({ locked: { ...plan.locked, [code]: group } });
  const unlock = (code: string) => { const locked = { ...plan.locked }; delete locked[code]; update({ locked }); };

  const importLabel = t(imported ? "schedule.imp.buttonUpdate" : "schedule.imp.button");
  const importBtn = <Button onClick={() => setImportOpen(true)} aria-label={importLabel} title={importLabel}><AppIcon n="calendar" /><span className="max-sm:hidden">{importLabel}</span></Button>;
  const exportIcs = () => {
    if (!picks) return;
    const blob = new Blob([timetableIcs(basket, picks, bounds)], { type: "text/calendar" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "havruta-timetable.ics"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const copyGroups = async () => {
    if (!picks) return;
    const text = basket.map((c) => `${c.code} ${c.name}: ${t("schedule.group")} ${picks[c.code] ?? "-"}`).join("\n");
    await navigator.clipboard.writeText(text).catch(() => {});
    toast(t("schedule.copied"));
  };
  async function addExamsToCalendar() {
    const items = examItems(shownCourses, (w) => t(`schedule.moed${w}`));
    if (!items.length) return;
    const mine = await db.courses.toArray();
    const byCode = new Map<string, string>();
    for (const c of mine) for (const f of codeForms(courseCodeOf(c as { courseCode?: string; shortname?: string }))) byCode.set(f, c.id);
    const now = Date.now();
    await db.plannerItems.bulkPut(items.map((x) => ({
      id: x.id, title: x.title, due: x.due, allDay: true, kind: "exam" as const, status: "todo" as const, checklist: [], updatedAt: now,
      courseId: codeForms(x.code).map((f) => byCode.get(f)).find(Boolean),
    })));
    track("exams-to-calendar");
    toast(t("schedule.examsAdded", { count: items.length }));
  }
  const exits: MenuItem[] = [
    { icon: "copy", label: t("schedule.copyGroups"), onClick: () => void copyGroups() },
    ...(plan.source !== "manual" && plan.sem ? [{ icon: "link" as const, label: t("schedule.share"), onClick: () => void share() }] : []),
    { icon: "calendar", label: t("schedule.exportIcs"), onClick: exportIcs },
  ];
  const semLabel = (s: Semester) => `${t(`schedule.sem.${s.semester % 10}`, { defaultValue: String(s.semester) })} ${s.year}/${String(s.year + 1).slice(2)}`;

  return (
    <div className="space-y-4">
      {admin && (
        <button type="button" aria-pressed={adminAll} onClick={() => setAdminAll((v) => !v)}
          className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-sm font-medium ${adminAll ? "border-amber-400 bg-amber-100 text-amber-900" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
          <AppIcon n="shield" /> {t("schedule.admin.toggle")}
        </button>
      )}
      {admin && adminAll && (
        <Suspense fallback={null}>
          <AdminCatalog sourceOf={INSTITUTION_SOURCE} current={plan.source} onSource={(src) => update({ source: src as Source })} onPick={(h) => void pickAnywhere(h)} />
        </Suspense>
      )}
      {importOpen && picks && <Suspense fallback={null}><ImportToCalendarDialog courses={basket} picks={picks} term={term} bounds={bounds} onDates={(v) => void setDates(v)} onClose={() => setImportOpen(false)} /></Suspense>}
      <div className="flex flex-wrap items-center gap-2">
        <PageTitle n="grid" tone="mint">{t("schedule.title")}</PageTitle>
        <MoreMenu className="ms-auto sm:order-last sm:ms-0" label={t("schedule.moreTools")} items={[
          { icon: "nodes", label: t("tree.title"), onClick: () => setTreeOpen(!treeOpen) },
          { icon: "users", label: t("free.title"), href: "#/free" },
          { icon: "download", label: t("catalog.title"), onClick: () => setToolsOpen(!toolsOpen) },
        ]} />
        {/* phone: source and semester side by side on their own row; wider: inline at the end */}
        <div className="grid w-full grid-cols-[repeat(auto-fit,minmax(0,1fr))] gap-2 sm:ms-auto sm:flex sm:w-auto">
        <Select value={plan.source} onChange={(e) => update({ source: e.target.value as Source })} aria-label={t("schedule.source")} className="min-w-0 truncate sm:!w-auto">
          {SOURCES
            .filter((src) => (isDemo() ? src === "technion" : adminAll || !mine?.length || mine.includes(src)) || plan.source === src)
            .map((src) => <option key={src} value={src}>{t(`schedule.src.${src}`)}</option>)}
          <option value="manual">{t("schedule.srcManual")}</option>
        </Select>
        {plan.source === "technion" && sems.length > 0 && (
          <Select value={plan.sem} onChange={(e) => update({ sem: e.target.value, codes: [], locked: {} })} aria-label={t("schedule.semester")} className="min-w-0 truncate sm:!w-auto">
            {sems.map((s) => <option key={semesterKey(s)} value={semesterKey(s)}>{semLabel(s)}</option>)}
          </Select>
        )}
        {plan.source === "tau" && tauSems.length > 0 && (
          <Select value={plan.sem} onChange={(e) => update({ sem: e.target.value, codes: [], locked: {} })} aria-label={t("schedule.semester")} className="min-w-0 truncate sm:!w-auto">
            {tauSems.map((s) => { const y = +s.id.slice(0, 4); return <option key={s.id} value={s.id}>{t(`schedule.tauSem.${s.id[4]}`)} {y - 1}/{String(y).slice(2)}</option>; })}
          </Select>
        )}
        {isStaticSource(plan.source) && staticSems.length > 0 && (
          <Select value={plan.sem} onChange={(e) => update({ sem: e.target.value, codes: [], locked: {} })} aria-label={t("schedule.semester")} className="min-w-0 truncate sm:!w-auto">
            {staticSems.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        )}
        {plan.source === "bgu" && bguSems.length > 0 && (
          <Select value={plan.sem} onChange={(e) => update({ sem: e.target.value, locked: {}, manual: plan.manual.filter((c) => c.manual) })} aria-label={t("schedule.semester")} className="min-w-0 truncate sm:!w-auto">
            {bguSems.map((s) => <option key={s.id} value={s.id}>{s.label.replace("קייץ", "קיץ")}</option>)}
          </Select>
        )}
        </div>
      </div>
      <p className="text-sm text-slate-600 max-sm:hidden">{t(plan.source === "manual" ? "schedule.introManual" : "schedule.introTechnion")}</p>
      {loadErr && <Alert tone="error">{loadErr}</Alert>}
      {toolsOpen && <Suspense fallback={null}><CatalogTools onClose={() => setToolsOpen(false)} onImport={(cs) => { void setKV(IMPORTED, cs); setCatalog(cs); update({ source: "manual", sem: "", codes: [], locked: {} }); toast(t("catalog.done", { count: cs.length })); }} /></Suspense>}
      {treeOpen && <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-slate-100" />}><DegreeTree basket={treeBasket} catalog={catalog ?? NONE} has={passed} extra={plan.extra ?? NONE_E} onExtra={(extra) => update({ extra })} degrees={treeDegrees} /></Suspense>}
      {sharedOpen && shared && (
        <Alert tone="info">
          <span className="flex flex-wrap items-center gap-2"><AppIcon n="link" /> {t("schedule.sharedIntro", { n: Object.keys(shared.picks).length })}
            <Button onClick={() => void loadShared()}>{t("schedule.sharedLoad")}</Button>
            <Button variant="subtle" onClick={() => { setSharedOpen(false); pane.replace("#/schedule"); }}>{t("common.cancel")}</Button>
          </span>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[22rem_1fr]">
        {/* Basket, search, preferences */}
        <div className="space-y-4">
          <div data-tour="schedule"><Card>
            <h2 className="mb-2 font-semibold"><AppIcon n="book" /> {t("schedule.courses")} {points > 0 && <span className="text-sm font-normal text-slate-500">· {t("schedule.points", { n: points })}</span>}</h2>
            {(plan.source !== "manual" || !!catalog?.length) && (
              <div className="mb-3">
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={catalog ? t("schedule.searchPh") : t("schedule.loading")} disabled={!catalog} aria-label={t("schedule.search")} />
                {hits.length > 0 && (
                  <ul className="mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                    {hits.map((c) => (
                      <li key={c.code}>
                        <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50" disabled={!!adding} onClick={() => { if (plan.source === "bgu") void addBgu(c); else if (plan.source === "manual") { update({ manual: [...plan.manual, c] }); setQ(""); } else { update({ codes: [...plan.codes, c.code] }); setQ(""); setInfo(c.code); } }}>
                          <span className="font-mono text-xs text-slate-500" dir="ltr">{c.code}</span>
                          <span className="flex-1 truncate">{c.name}</span>
                          {pastMean(c.code)}
                          <span className="text-xs text-slate-500">{c.points ?? ""}</span>
                          <span className="text-brand-700"><AppIcon n="plus" /></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {adding && <p className="mb-2 animate-pulse text-xs text-slate-500">{t("schedule.loading")}</p>}
            {basket.length === 0 ? <p className="text-sm text-slate-500">{t("schedule.emptyBasket")}</p> : (
              <ul className="rows">
                {basket.map((c) => (
                  <li key={c.code} className="py-2.5 text-sm" style={toneVars(tones.get(c.code) ?? "slate")}>
                    <div className="flex items-center gap-2">
                      <ColorButton target={codeTarget(c.code, c.name)} tone={tones.get(c.code)} className="-my-1.5 -ms-1.5" />
                      <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                      {c.manual && <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => setEditing(c)}>{t("schedule.edit")}</button>}
                      <button type="button" aria-label={t("schedule.remove")} className="text-slate-400 hover:text-red-600" onClick={() => remove(c.code)}><AppIcon n="x" /></button>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      {!c.manual && <span dir="ltr">{c.code}</span>}
                      {c.points ? <span>{t("schedule.points", { n: c.points })}</span> : null}
                      {pastMean(c.code)}
                      {!c.manual && <button type="button" aria-pressed={about?.code === c.code} className="ms-auto min-h-8 font-medium text-brand-700 hover:underline" onClick={() => showAbout(c.code)}><AppIcon n="info" /> {t("schedule.details")}</button>}
                      {c.groups.some((g) => g.lessons.length) ? (
                        <select value={plan.locked[c.code] ?? ""} onChange={(e) => (e.target.value ? lock(c.code, e.target.value) : unlock(c.code))} aria-label={t("schedule.lockGroup")} className="min-h-10 rounded-lg border border-slate-200 bg-white px-2 md:min-h-9">
                          <option value="">{t("schedule.anyGroup", { n: c.groups.length })}</option>
                          {c.groups.map((g) => <option key={g.id} value={g.id}>{t("schedule.group")} {g.id}</option>)}
                        </select>
                      ) : <span>{t("schedule.noTimes")}</span>}
                      {c.groups.some((g) => g.lessons.length) && (
                        <label className="inline-flex min-h-10 items-center gap-1.5 md:min-h-9">
                          <input type="checkbox" checked={!!plan.prefs.optional?.includes(c.code)}
                            onChange={(e) => update({ prefs: { ...plan.prefs, optional: e.target.checked ? [...(plan.prefs.optional ?? []), c.code] : (plan.prefs.optional ?? []).filter((x) => x !== c.code) } })} />
                          {t("schedule.optional")}
                        </label>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="subtle" className="mt-3 w-full" onClick={() => setEditing({ code: `m${Date.now().toString(36)}`, name: "", manual: true, groups: [{ id: "1", lessons: [{ type: t("schedule.types.lecture"), day: 0, start: 600, end: 720 }] }] })}>
              <AppIcon n="plus" /> {t(plan.source === "manual" ? "schedule.addCourse" : "schedule.addOther")}
            </Button>
          </Card></div>

          <Card>
            <h2 className="mb-2 font-semibold"><AppIcon n="sliders" /> {t("schedule.prefs")}</h2>
            <p className="mb-1 text-xs text-slate-500">{t("schedule.freeDays")}</p>
            <div className="mb-3 flex flex-wrap gap-1">
              {DAYS.map((d) => {
                const on = plan.prefs.freeDays.includes(d);
                return (
                  <button key={d} type="button" aria-pressed={on} onClick={() => update({ prefs: { ...plan.prefs, freeDays: on ? plan.prefs.freeDays.filter((x) => x !== d) : [...plan.prefs.freeDays, d] } })}
                    className={`rounded-lg border px-2.5 py-1 text-sm ${on ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{dayName(d)}</button>
                );
              })}
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2 text-sm">
              <label className="space-y-1"><span className="text-xs text-slate-500">{t("schedule.earliest")}</span>
                <Select value={plan.prefs.earliest} onChange={(e) => update({ prefs: { ...plan.prefs, earliest: +e.target.value } })}>
                  <option value={0}>{t("schedule.noLimit")}</option>
                  {[8, 9, 10, 11, 12].map((h) => <option key={h} value={h * 60}>{hhmm(h * 60)}</option>)}
                </Select>
              </label>
              <label className="space-y-1"><span className="text-xs text-slate-500">{t("schedule.latest")}</span>
                <Select value={plan.prefs.latest} onChange={(e) => update({ prefs: { ...plan.prefs, latest: +e.target.value } })}>
                  <option value={24 * 60}>{t("schedule.noLimit")}</option>
                  {[14, 15, 16, 17, 18, 19, 20].map((h) => <option key={h} value={h * 60}>{hhmm(h * 60)}</option>)}
                </Select>
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={plan.prefs.compact} onChange={(e) => update({ prefs: { ...plan.prefs, compact: e.target.checked } })} />
              {t("schedule.compact")}
            </label>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!plan.prefs.allowOverlap} onChange={(e) => update({ prefs: { ...plan.prefs, allowOverlap: e.target.checked } })} />
              {t("schedule.allowOverlap")}
            </label>
            <label className="mt-3 block text-sm">
              <span className="text-xs text-slate-500">{t("schedule.examGapPref", { count: plan.prefs.examGap ?? 0 })}</span>
              <input type="range" min={0} max={7} step={1} value={plan.prefs.examGap ?? 0} className="mt-1 w-full accent-brand-600"
                aria-valuetext={t("schedule.examGapPref", { count: plan.prefs.examGap ?? 0 })}
                onChange={(e) => update({ prefs: { ...plan.prefs, examGap: +e.target.value } })} />
            </label>
          </Card>
        </div>

        {/* Result */}
        <div className="order-first min-w-0 space-y-4 lg:order-none">
          {(missingPre.length > 0 || clashCredit.length > 0) && (
            <Alert tone="warn">
              <ul className="space-y-1">
                {missingPre.map((c) => <li key={c.code}><AppIcon n="pin" /> {t("schedule.missingPre", { name: c.name })} <button type="button" className="font-semibold underline" onClick={() => showAbout(c.code)}>{t("schedule.details")}</button></li>)}
                {clashCredit.map(([a, b]) => <li key={a.code + b.code}><AppIcon n="refresh" /> {t("schedule.noCreditPair", { a: a.name, b: b.name })}</li>)}
              </ul>
            </Alert>
          )}
          {basket.length > 0 && (
            <div data-tour="schedule-modes" role="radiogroup" aria-label={t("schedule.modeLabel")} className="inline-flex rounded-xl bg-slate-100 p-1 text-sm">
              {(["auto", "self"] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={(plan.mode ?? "auto") === m} onClick={() => update({ mode: m })}
                  className={`rounded-lg px-3 py-1.5 ${(plan.mode ?? "auto") === m ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
                  {m === "auto" ? <><AppIcon n="sparkles" /> {t("schedule.modeAuto")}</> : <><AppIcon n="hand" /> {t("schedule.modeSelf")}</>}
                </button>
              ))}
            </div>
          )}
          {picks && <SemesterBounds term={term} bounds={bounds} onChange={(v) => void setDates(v)} />}
          {self && basket.length > 0 ? (
            <SelfBuilder built={built} tones={tones} prefs={plan.prefs}
              onPick={(code, type, key) => { const cur = { ...(plan.build?.[code] ?? {}) }; if (key === null) delete cur[type]; else cur[type] = key; update({ build: { ...(plan.build ?? {}), [code]: cur } }); }}
              onClear={() => update({ build: {} })}
              actions={picks && (<>
                {importBtn}
                <MoreMenu icon items={exits} />
              </>)} />
          ) : !result ? <Card><p className="text-sm text-slate-500">{t("schedule.start")}</p></Card>
            : result.stuck ? <Alert tone="warn">{t("schedule.stuck", { name: nameOf(result.stuck) })}</Alert>
            : !opt ? <Alert tone="warn">{t(result.complete ? "schedule.none" : "schedule.gaveUp")}</Alert>
            : (
              <Card>
                {(() => {
                  const clashes = (["A", "B"] as const).flatMap((w) => examTable(shownCourses, w).filter((r) => r.clash).map((r) => ({ w, r })));
                  return (<>
                    {clashes.length > 0 && (
                      <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                        <AppIcon n="alert" /> {t("schedule.examClashBanner")}: {clashes.map(({ w, r }) => `${t(`schedule.moed${w}`)} · ${r.name}`).join(" · ")}
                      </div>
                    )}
                    {!!opt.skip?.length && <p className="mb-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-600"><AppIcon n="minus" /> {t("schedule.skipped", { names: opt.skip.map(nameOf).join(", ") })}</p>}
                  </>);
                })()}
                <div data-tour="schedule-result" className="mb-3 flex flex-wrap items-center gap-2">
                  <Button variant="subtle" disabled={idx === 0} onClick={() => setIdx(idx - 1)} aria-label={t("schedule.prev")}>{he ? "→" : "←"}</Button>
                  <span className="text-sm font-semibold">{t("schedule.option", { i: idx + 1, n: result.options.length })}{!result.complete && "+"}</span>
                  <Button variant="subtle" disabled={idx >= result.options.length - 1} onClick={() => setIdx(idx + 1)} aria-label={t("schedule.next")}>{he ? "←" : "→"}</Button>
                  <div className="stat-row">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t("schedule.daysOn", { n: opt.days })}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t("schedule.gaps", { h: (opt.gaps / 60).toFixed(1).replace(/\.0$/, "") })}</span>
                  {opt.examGapMin != null && <span className={`rounded-full px-2 py-0.5 text-xs ${opt.examGapMin < Math.max(1, plan.prefs.examGap ?? 0) ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{t("schedule.examGapBadge", { count: opt.examGapMin })}</span>}
                  {!!opt.overlap && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">{t("schedule.overlapBadge", { m: opt.overlap })}</span>}
                  </div>
                  {solving && <span className="animate-pulse text-xs text-slate-500" role="status">{t("schedule.solving")}</span>}
                  <fieldset disabled={solving} className="ms-auto flex items-center gap-1">
                    {importBtn}
                    <MoreMenu icon items={[Object.keys(plan.locked).length > 0
                      ? { icon: "unlock", label: t("schedule.unlockAll"), onClick: () => update({ locked: {} }) }
                      : { icon: "lock", label: t("schedule.lockAll"), onClick: () => update({ locked: { ...opt.picks } }) }, ...exits]} />
                  </fieldset>
                </div>
                <div className="overflow-x-auto">
                  <div className="grid" style={{ minWidth: days.length * 46 + 36, gridTemplateColumns: `2.25rem repeat(${days.length}, minmax(0, 1fr))` }}>
                    <div />
                    {days.map((d) => <div key={d} className="pb-1 text-center text-xs font-semibold text-slate-600"><DayHead d={d} /></div>)}
                    <div className="relative" style={{ height: hours.length * 48 }}>
                      {hours.map((h, i) => <div key={h} className="absolute text-[11px] text-slate-500" style={{ top: i * 48 - 6, insetInlineEnd: 6 }}>{hhmm(h * 60)}</div>)}
                    </div>
                    {days.map((d) => (
                      <div key={d} className="relative border-s border-slate-100" style={{ height: hours.length * 48, backgroundImage: "repeating-linear-gradient(to bottom, transparent 0 47px, var(--color-slate-100) 47px 48px)" }}>
                        {lessons.filter((l) => l.day === d).map((l, i) => {
                          const top = ((l.start - first * 60) / 60) * 48, h = Math.max(22, ((l.end - l.start) / 60) * 48 - 2);
                          const locked = plan.locked[l.code] === l.group;
                          return (
                            <button key={i} type="button" title={`${l.name} · ${l.type} · ${hhmm(l.start)}–${hhmm(l.end)}${l.where ? ` · ${l.where}` : ""}${l.who ? ` · ${l.who}` : ""}`}
                              onClick={() => (locked ? unlock(l.code) : lock(l.code, l.group))}
                              data-lesson={l.code} className="absolute inset-x-0.5 overflow-hidden rounded-md px-1.5 py-1 text-start text-[11px] leading-tight shadow-sm"
                              style={{ ...courseBlock(tones.get(l.code) ?? "slate"), top, height: h }}>
                              <div className="line-clamp-1 break-words font-semibold" style={{ WebkitLineClamp: Math.max(1, Math.floor((h - 24) / 14)) }}>{locked ? <><AppIcon n="lock" />{" "}</> : ""}{l.name}</div>
                              <div className="truncate"><span className="max-sm:hidden">{l.type} · </span><span dir="ltr">{hhmm(l.start)}<span className="max-sm:hidden">–{hhmm(l.end)}</span></span></div>
                              {l.where && h > 50 && <div className="truncate max-sm:hidden">{l.where}</div>}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-500">{t("schedule.clickToLock")}</p>
              </Card>
            )}

          {shownCourses.some((c) => c.examA || c.examB) && (
            <Card>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="flex-1 font-semibold"><AppIcon n="clipboard" /> {t("schedule.exams")}</h2>
                <Button variant="subtle" onClick={addExamsToCalendar}><AppIcon n="calendar" /> {t("schedule.examsToCalendar")}</Button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {(["A", "B"] as const).map((w) => {
                  const rows = examTable(shownCourses, w);
                  if (!rows.length) return null;
                  return (
                    <div key={w}>
                      <h3 className="mb-1 text-sm font-semibold text-slate-700">{t(`schedule.moed${w}`)}</h3>
                      <ul className="space-y-1 text-sm">
                        {rows.map((r) => (
                          <li key={r.code} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${r.clash ? "bg-red-50 text-red-800" : r.gapDays !== null && r.gapDays <= 2 ? "bg-amber-50 text-amber-800" : ""}`}>
                            <span className="w-20 shrink-0 tabular-nums">{new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "numeric", weekday: "short" }).format(r.when)}</span>
                            <span className="flex-1 truncate">{r.name}</span>
                            <span className="shrink-0 text-xs">{r.clash ? t("schedule.sameDay") : r.gapDays !== null ? t("schedule.gapDays", { count: r.gapDays }) : ""}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
          {plan.source === "tau" && (
            <p className="text-xs text-slate-500">
              {t("schedule.creditTau")} <a href={TAU_SOURCE_URL} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">tau-tools</a>. {t("schedule.verify")}
            </p>
          )}
          {isStaticSource(plan.source) && (
            <p className="text-xs text-slate-500">
              {t("schedule.creditStatic")} <a href={STATIC_SOURCES[plan.source].site} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">{t(`schedule.catalogOf.${plan.source}`)}</a>. {t("schedule.verify")}
            </p>
          )}
          {plan.source === "bgu" && (
            <p className="text-xs text-slate-500">
              {t("schedule.creditBgu")} <a href={BGU_SOURCE_URL} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">bgu-schedule</a>. {t("schedule.verify")}
            </p>
          )}
          {plan.source === "technion" && (
            <p className="text-xs text-slate-500">
              {t("schedule.credit")} <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">technion-sap-info-fetcher</a>. {t("schedule.verify")}
            </p>
          )}
        </div>
      </div>

      {about && (
        <section ref={aboutBox} className="scroll-mt-20" aria-label={t("schedule.about.title")} data-about={about.code}>
          <Card className="space-y-4">
            <div>
              <h2 className="font-semibold"><AppIcon n="chart" /> {t("schedule.about.title")}</h2>
              <p className="text-sm text-slate-500">{t("schedule.about.hint")}</p>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("schedule.about.pick")}>
              {known.map((c) => {
                const on = c.code === about.code, h = headline(past, c.code);
                return (
                  <button key={c.code} type="button" aria-pressed={on} onClick={() => setInfo(c.code)} style={bar(tones, c.code)}
                    className={`flex min-h-11 max-w-full items-center gap-2 rounded-xl border px-3 text-sm ${on ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                    <span className="truncate">{c.name}</span>
                    {h && <span className="shrink-0 text-xs tabular-nums text-slate-500">{h.mean.toLocaleString(i18n.language, { maximumFractionDigits: 1 })}</span>}
                  </button>
                );
              })}
            </div>
            {institutionOf(plan.source) && <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-slate-100" />}><CourseInsights key={about.code} institutionId={institutionOf(plan.source)!} code={about.code} lecturers={lecturersOf(about)}>
            <div className="space-y-2 rounded-2xl border border-slate-200 p-4 text-sm text-slate-600">
              <h3 className="font-semibold text-slate-800"><AppIcon n="book" /> <bdi>{about.name}</bdi> <span dir="ltr" className="font-mono text-xs font-normal text-slate-500">{about.code}</span></h3>
              {(about.faculty || about.staff) && <p className="flex flex-wrap gap-x-4 gap-y-1">{about.faculty && <span><AppIcon n="building" /> {about.faculty}</span>}{about.staff && <span><AppIcon n="user" /> {about.staff}</span>}</p>}
              {isCampus(plan.source) && placesOf(about).length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5"><span><AppIcon n="map" /> {t("campus.map.show")}:</span>
                  {placesOf(about).map((w) => <a key={w} href={`#/campus?tab=map&place=${encodeURIComponent(w)}`} className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium text-brand-700 hover:underline">{w}</a>)}</div>
              )}
              {about.prereq && (
                <div>
                  <div className="mb-1 font-semibold text-slate-700">{t("schedule.prereq")} {prereqCheck(about.prereq, has).ok ? <AppIcon n="checkCircle" /> : <AppIcon n="alert" />}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {prereqCheck(about.prereq, has).codes.map((x) => (
                      <button key={x} type="button" onClick={() => toggleDone(x)} title={t("schedule.markDone")}
                        className={`min-h-8 rounded-full border px-2.5 text-xs ${has(x) ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200"}`}>{has(x) ? <><AppIcon n="check" />{" "}</> : ""}{nameOf(x)}</button>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{t("schedule.prereqHint")}</p>
                </div>
              )}
              {about.noCredit?.length ? <p><AppIcon n="refresh" /> {t("schedule.noCredit")}: {about.noCredit.map(nameOf).join(", ")}</p> : null}
              {about.syllabus && <p className="leading-relaxed">{about.syllabus}{about.syllabus.length >= 700 ? "…" : ""}</p>}
            </div>
            </CourseInsights></Suspense>}
          </Card>
        </section>
      )}

      {editing && <ManualEditor course={editing} onClose={() => setEditing(null)} onSave={(c) => {
        const exists = plan.manual.some((x) => x.code === c.code);
        update({ manual: exists ? plan.manual.map((x) => (x.code === c.code ? c : x)) : [...plan.manual, c] });
        setEditing(null);
      }} />}
    </div>
  );
}

/** Any institution: type the course and its groups (e.g. lecture + one of several tutorials). */
function ManualEditor({ course, onClose, onSave }: { course: PlanCourse; onClose: () => void; onSave: (c: PlanCourse) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const { t, i18n } = useTranslation();
  const [c, setC] = useState<PlanCourse>(course);
  const [err, setErr] = useState("");
  const types = ["lecture", "tutorial", "lab"].map((k) => t(`schedule.types.${k}`));
  const dayName = (d: number) => new Intl.DateTimeFormat(i18n.language, { weekday: "long" }).format(new Date(2024, 0, 7 + d));
  const toMin = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + (m || 0); };
  const setLesson = (gi: number, li: number, p: Partial<Lesson>) => setC({ ...c, groups: c.groups.map((g, i) => (i !== gi ? g : { ...g, lessons: g.lessons.map((l, j) => (j === li ? { ...l, ...p } : l)) })) });
  const save = () => {
    if (!c.name.trim()) { setErr(t("schedule.needName")); return; }
    if (c.groups.some((g) => g.lessons.some((l) => l.end <= l.start))) { setErr(t("schedule.badTime")); return; }
    onSave({ ...c, name: c.name.trim() });
  };
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={t("schedule.addCourse")} className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[90dvh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">{course.name ? t("schedule.edit") : t("schedule.addCourse")}</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_7rem]">
          <Input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder={t("schedule.namePh")} aria-label={t("schedule.namePh")} />
          <Input type="number" min={0} step={0.5} value={c.points ?? ""} onChange={(e) => setC({ ...c, points: e.target.value ? +e.target.value : undefined })} placeholder={t("schedule.pointsPh")} aria-label={t("schedule.pointsPh")} />
        </div>
        <p className="text-xs text-slate-500">{t("schedule.groupsHelp")}</p>
        {c.groups.map((g, gi) => (
          <div key={gi} className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">{t("schedule.group")}</span>
              <Input value={g.id} onChange={(e) => setC({ ...c, groups: c.groups.map((x, i) => (i === gi ? { ...x, id: e.target.value || String(gi + 1) } : x)) })} className="!w-20" aria-label={t("schedule.group")} />
              {c.groups.length > 1 && <button type="button" className="ms-auto text-xs text-red-700 hover:underline" onClick={() => setC({ ...c, groups: c.groups.filter((_, i) => i !== gi) })}>{t("schedule.removeGroup")}</button>}
            </div>
            {g.lessons.map((l, li) => (
              <div key={li} className="flex flex-wrap items-center gap-2 text-sm">
                <select value={l.type} onChange={(e) => setLesson(gi, li, { type: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5" aria-label={t("schedule.type")}>
                  {[...new Set([...types, l.type])].map((x) => <option key={x}>{x}</option>)}
                </select>
                <select value={l.day} onChange={(e) => setLesson(gi, li, { day: +e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5" aria-label={t("schedule.day")}>
                  {DAYS.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}
                </select>
                <input type="time" step={900} value={hhmm(l.start)} onChange={(e) => setLesson(gi, li, { start: toMin(e.target.value) })} className="rounded-lg border border-slate-300 px-2 py-1" aria-label={t("schedule.from")} />
                <span>–</span>
                <input type="time" step={900} value={hhmm(l.end)} onChange={(e) => setLesson(gi, li, { end: toMin(e.target.value) })} className="rounded-lg border border-slate-300 px-2 py-1" aria-label={t("schedule.to")} />
                <input value={l.where ?? ""} onChange={(e) => setLesson(gi, li, { where: e.target.value || undefined })} placeholder={t("schedule.wherePh")} className="w-28 rounded-lg border border-slate-300 px-2 py-1" aria-label={t("schedule.wherePh")} />
                {g.lessons.length > 1 && <button type="button" aria-label={t("schedule.remove")} className="text-slate-400 hover:text-red-600" onClick={() => setC({ ...c, groups: c.groups.map((x, i) => (i === gi ? { ...x, lessons: x.lessons.filter((_, j) => j !== li) } : x)) })}><AppIcon n="x" /></button>}
              </div>
            ))}
            <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => setC({ ...c, groups: c.groups.map((x, i) => (i === gi ? { ...x, lessons: [...x.lessons, { type: types[1], day: 1, start: 600, end: 720 }] } : x)) })}><AppIcon n="plus" /> {t("schedule.addLesson")}</button>
          </div>
        ))}
        <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setC({ ...c, groups: [...c.groups, { id: String(c.groups.length + 1), lessons: c.groups[c.groups.length - 1].lessons.map((l) => ({ ...l })) }] })}><AppIcon n="plus" /> {t("schedule.addGroup")}</button>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-sm"><span className="text-xs text-slate-500">{t("schedule.moedA")}</span><Input type="date" value={c.examA ?? ""} onChange={(e) => setC({ ...c, examA: e.target.value || undefined })} /></label>
          <label className="space-y-1 text-sm"><span className="text-xs text-slate-500">{t("schedule.moedB")}</span><Input type="date" value={c.examB ?? ""} onChange={(e) => setC({ ...c, examB: e.target.value || undefined })} /></label>
        </div>
        {err && <Alert tone="error">{err}</Alert>}
        <div className="flex gap-2">
          <Button onClick={save}>{t("common.save")}</Button>
          <Button variant="subtle" onClick={onClose}>{t("common.cancel")}</Button>
        </div>
      </div>
    </div>
  );
}

type Built = { c: PlanCourse; s: ReturnType<typeof buildCourse> }[];
/** Build it yourself: every part of every course on the grid; pick one of each kind, and what no longer fits goes away. */
function SelfBuilder({ built, tones, prefs, onPick, onClear, actions }: {
  built: Built; tones: Map<string, Tone>; prefs: Prefs;
  onPick: (code: string, type: string, key: string | null) => void; onClear: () => void; actions?: React.ReactNode;
}) {
  const { t } = useTranslation();
  // once a lecture (or tutorial, lab…) is chosen, the other options of that type leave the grid; other types stay
  const items = built.flatMap(({ c, s }) => s.slots.filter((sl) => sl.chosen || s.pick[sl.type] === undefined).flatMap((sl) => sl.lessons.map((l) => ({ ...l, code: c.code, name: c.name, key: sl.key, chosen: sl.chosen }))));
  const chosen = items.filter((x) => x.chosen);
  const clashes = new Set(chosen.filter((a) => chosen.some((b) => b !== a && b.day === a.day && b.start < a.end && a.start < b.end)).map((x) => `${x.code}|${x.type}|${x.day}|${x.start}`));
  const showFri = items.some((l) => l.day === 5);
  const days = DAYS.filter((d) => d < 5 || showFri);
  const first = Math.max(6, Math.min(8, ...items.map((l) => Math.floor(l.start / 60))));
  const last = Math.min(22, Math.max(18, ...items.map((l) => Math.ceil(l.end / 60))));
  const hours = HOURS.filter((h) => h >= first && h < last);
  const doneN = built.filter((x) => x.s.done).length;
  const m = chosen.length ? measure(chosen, prefs) : null;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t("schedule.selfProgress", { done: doneN, n: built.length })}</span>
        {m && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t("schedule.daysOn", { n: m.days })}</span>}
        {m && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t("schedule.gaps", { h: (m.gaps / 60).toFixed(1).replace(/\.0$/, "") })}</span>}
        {clashes.size > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700"><AppIcon n="alert" /> {t("schedule.selfClash")}</span>}
        <div className="ms-auto flex flex-wrap gap-2">
          {actions}
          {chosen.length > 0 && <Button variant="subtle" onClick={onClear}><AppIcon n="eraser" /> {t("schedule.selfReset")}</Button>}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5 text-xs">
        {built.map(({ c, s }) => (
          <span key={c.code} className={`rounded-full border px-2 py-0.5 ${s.done ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600"}`}
            style={bar(tones, c.code)}>
            {s.done ? <><AppIcon n="check" />{" "}</> : ""}{c.name}{!s.done && s.missing.length ? ` · ${t("schedule.selfMissing", { what: s.missing.join(", ") })}` : ""}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <div className="grid" style={{ minWidth: days.length * 72 + 36, gridTemplateColumns: `2.25rem repeat(${days.length}, minmax(0, 1fr))` }}>
          <div />
          {days.map((d) => <div key={d} className="pb-1 text-center text-xs font-semibold text-slate-600"><DayHead d={d} /></div>)}
          <div className="relative" style={{ height: hours.length * 48 }}>
            {hours.map((h, i) => <div key={h} className="absolute text-[11px] text-slate-500" style={{ top: i * 48 - 6, insetInlineEnd: 6 }}>{hhmm(h * 60)}</div>)}
          </div>
          {days.map((d) => (
            <div key={d} className="relative border-s border-slate-100" style={{ height: hours.length * 48, backgroundImage: "repeating-linear-gradient(to bottom, transparent 0 47px, var(--color-slate-100) 47px 48px)" }}>
              {lanes(items.filter((l) => l.day === d)).map((l, i) => {
                const top = ((l.start - first * 60) / 60) * 48, h = Math.max(22, ((l.end - l.start) / 60) * 48 - 2);
                const clash = l.chosen && clashes.has(`${l.code}|${l.type}|${l.day}|${l.start}`);
                return (
                  <button key={i} type="button" aria-pressed={l.chosen} data-self={l.chosen ? "on" : "off"}
                    title={`${l.name} · ${l.type} · ${hhmm(l.start)}–${hhmm(l.end)}${l.where ? ` · ${l.where}` : ""}${l.who ? ` · ${l.who}` : ""}`}
                    onClick={() => onPick(l.code, l.type, l.chosen ? null : l.key)}
                    className={`absolute overflow-hidden rounded-md px-1 py-0.5 text-start text-[11px] leading-tight transition ${l.chosen ? "shadow-sm" : "hover:shadow-sm"} ${clash ? "ring-2 ring-red-500" : ""}`}
                    style={{ ...courseBlock(tones.get(l.code) ?? "slate"), top, height: h, insetInlineStart: `calc(${(l.lane / l.of) * 100}% + 1px)`, width: `calc(${100 / l.of}% - 2px)`,
                      ...(l.chosen ? {} : { background: "var(--surface, #fff)", outline: "1px dashed var(--course-border)", outlineOffset: -1 }) }}>
                    <div className="truncate font-semibold">{l.chosen ? <><AppIcon n="check" />{" "}</> : ""}{l.name}</div>
                    <div className="truncate">{l.type} · <span dir="ltr">{hhmm(l.start)}–{hhmm(l.end)}</span></div>
                    {l.who && h > 50 && <div className="truncate">{l.who}</div>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">{t("schedule.selfHint")}</p>
    </Card>
  );
}
