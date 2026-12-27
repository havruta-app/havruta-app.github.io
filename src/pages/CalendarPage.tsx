import { usePane } from "../workspace/pane";
import "../components/now.css";
import { CourseSelect } from "../components/CourseSelect";
import { courseName } from "../courses/prefs";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useFocusTrap } from "../components/useFocusTrap";
import { useTranslation } from "react-i18next";
import { useOverrides } from "../components/Reminders";
import { useLiveQuery } from "dexie-react-hooks";
import { classOn, db, getKV, setKV, type ClassSlot, type ClassToday } from "../db/db";
import { termAt, termDates } from "../schedule/semesterDates";
import { KEEP_OLD, dueBetween, type DueItem, onDay } from "../reminders";
import { calStyle, calendarLook, type CalLook } from "../calendar/look";
import { toneVars } from "../components/ui/palette";
import { Alert, Button, Card, Field, Input, PageTitle } from "../components/ui";
import { Pill } from "../components/Tabs";
import { addDays, fromMin, hourRange, layoutDay, parseIcs, slotId, toMin, weekStart } from "../calendar/timetable";
import { celebrateAt, toast } from "../components/fx";
import { draftFromItem, newDraft as newPersonal, resizeTimes, setDone, type PersonalDraft } from "../planner/personal";
import { DropZone, MoodleDropDialog, dragProps, type DragPayload } from "../planner/dnd";
import { AppIcon } from "../components/ui/AppIcons";
import { DegreeSwitch } from "../components/Degrees";
import { useLens } from "../grades/degreeStore";
import { HIDE_MOODLE } from "../calendar/clear";
const CalendarColors = lazy(() => import("../components/CourseColor"));
const NotionExport = lazy(() => import("../components/NotionExport"));
const ClearCalendar = lazy(() => import("../components/ClearCalendar"));
const FinishedNote = lazy(() => import("../components/FinishedNote"));
const PersonalItemDialog = lazy(() => import("../components/PersonalItemDialog"));
const PhoneCalendarDialog = lazy(() => import("../components/PhoneCalendarDialog"));
import { MoreMenu, type MenuItem } from "../components/MoreMenu";
const MessageSuggestions = lazy(() => import("../components/MessageSuggestions"));
type MoodleDrop = { item: Extract<DragPayload, { moodle: unknown }>["moodle"]; day: Date };


const HOUR_PX = 52;
// Month, agenda and planner load only when opened.
const MonthView = lazy(() => import("./PlannerViews").then((m) => ({ default: m.MonthView })));
const AgendaView = lazy(() => import("./PlannerViews").then((m) => ({ default: m.AgendaView })));
const PlannerPanel = lazy(() => import("./PlannerViews").then((m) => ({ default: m.PlannerPanel })));
const SuggestionCount = lazy(() => import("../components/MessageSuggestions").then((m) => ({ default: m.SuggestionCount })));
const BoardView = lazy(() => import("./BoardView"));
type View = "week" | "month" | "agenda" | "planner" | "board";
const VIEWS: View[] = ["week", "month", "agenda", "board", "planner"];
const KIND_ICON: Record<ClassSlot["kind"], string> = { lecture: "mic", tutorial: "pencil", lab: "flask", other: "pin" };

type Draft = Omit<ClassSlot, "id" | "updatedAt" | "source"> & { id?: string; days: number[] };

export function CalendarPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "he" ? "he-IL" : "en-GB"; // day before month, 24 hours
  const [anchor, setAnchor] = useState(() => weekStart(new Date()));
  const [day, setDay] = useState(() => new Date().getDay());
  const [draft, setDraft] = useState<Draft | null>(null);
  const pane = usePane();
  const [waiting, setWaiting] = useState(0);
  const [suggest, setSuggest] = useState(() => pane.hash().includes("suggest=1"));
  const [view, setViewState] = useState<View>(() => {
    const v = new URLSearchParams(pane.hash().split("?")[1]).get("view") as View;
    return VIEWS.includes(v) ? v : "week";
  });
  const setView = (v: View) => { setViewState(v); pane.replace(`#/calendar${v === "week" ? "" : `?view=${v}`}`); };
  // A link to #/calendar?view=… (help articles, the dashboard) while the calendar is already open.
  useEffect(() => {
    const on = () => { if (!pane.hash().startsWith("#/calendar")) return; const v = new URLSearchParams(pane.hash().split("?")[1]).get("view") as View; setViewState(VIEWS.includes(v) ? v : "week"); };
    const off = pane.listen(on);
    return () => off();
  }, []);
  const [now, setNow] = useState(() => new Date());
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { const i = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(i); }, []);

  const lens = useLens(), { sees } = lens;
  const classes = (useLiveQuery(() => db.classes.toArray(), []) ?? []).filter((c) => !c.deleted && sees(c.courseId));
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const look = calendarLook(courses, classes);
  const [notion, setNotion] = useState(false);
  const [coloring, setColoring] = useState(false);
  const stamp = useLiveQuery(async () => `${await db.deadlines.count()}:${await db.assignments.count()}:${(await db.plannerItems.toArray()).map((p) => p.updatedAt).join()}:${(await getKV<string[]>(KEEP_OLD, [])).join()}`, []);
  const [pdraft, setPdraft] = useState<PersonalDraft | null>(null);
  const [mdrop, setMdrop] = useState<MoodleDrop | null>(null);
  const onMoodle = (item: MoodleDrop["item"], d: Date) => setMdrop({ item, day: d });
  // #/calendar?item=<id>: open that item for editing (links from deadlines and the dashboard).
  // Also while the calendar is already open (search bar, dashboard links), so it listens to hashchange.
  useEffect(() => {
    // An item already open for editing is never replaced, so unsaved edits are not lost.
    const keep = (d: PersonalDraft) => setPdraft((cur) => cur ?? d);
    const open = () => {
      if (!/^#\/calendar(\?|$)/.test(pane.hash())) return;
      const id = new URLSearchParams(pane.hash().split("?")[1]).get("item");
      if (id) void db.plannerItems.get(id).then((p) => { if (p && !p.deleted) keep(draftFromItem(p)); });
      // #/calendar?quickAdd=1 (home-screen shortcut): open a new item right away.
      if (/[?&]quickAdd=1/.test(pane.hash())) { keep(newPersonal(new Date())); pane.replace("#/calendar"); }
    };
    open();
    const off = pane.listen(open);
    return () => off();
  }, []);
  const [phone, setPhone] = useState(false);
  const [allDue, setDue] = useState<DueItem[]>([]);
  const hideMoodle = useLiveQuery(() => getKV<boolean>(HIDE_MOODLE, false), []) ?? false;
  const [clearing, setClearing] = useState(false);
  const due = allDue.filter((x) => sees(x.courseId) && (x.personal || !hideMoodle));
  const overrides = useOverrides();
  const weekEnd = addDays(anchor, 7);
  useEffect(() => { let live = true; void dueBetween(anchor.getTime() / 1000, weekEnd.getTime() / 1000, true, { spans: true }).then((d) => { if (live) setDue(d); }); return () => { live = false; }; }, [anchor.getTime(), stamp, JSON.stringify(overrides)]); // eslint-disable-line react-hooks/exhaustive-deps

  const isTimed = (x: DueItem) => !!x.personal && !x.personal.allDay && !!x.personal.end;
  const dueByDay = (d: number) => due.filter((x) => onDay(x, addDays(anchor, (d - anchor.getDay() + 7) % 7))).sort((a, b) => a.due - b.due);
  const chipsByDay = (d: number) => dueByDay(d).filter((x) => !isTimed(x));
  const timedByDay = (d: number) => dueByDay(d).filter(isTimed);
  const classesByDay = (d: number): ClassToday[] => classes.flatMap((c) => classOn(c, addDays(anchor, (d - anchor.getDay() + 7) % 7)) ?? []);
  const blocks = (useLiveQuery(() => db.studyBlocks.where("start").between(anchor.getTime(), weekEnd.getTime()).toArray(), [anchor.getTime()]) ?? []).filter((b) => !b.deleted && sees(b.courseId));
  const blocksByDay = (d: number) => blocks.filter((b) => new Date(b.start).getDay() === d);
  const minOf = (ms: number) => { const x = new Date(ms); return x.getHours() * 60 + x.getMinutes(); };
  // Sunday–Thursday always; Friday and Saturday only when something is on them.
  const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => d <= 4 || classesByDay(d).length || dueByDay(d).length || blocksByDay(d).length);
  const range = hourRange(classes, blocks.flatMap((b) => [minOf(b.start), minOf(b.end)]));
  const hours = Array.from({ length: range.to - range.from }, (_, i) => range.from + i);
  const isThisWeek = weekStart(now).getTime() === anchor.getTime();
  // The month on screen: this one, or the one most of the chosen week is in.
  const month = isThisWeek ? now : addDays(anchor, 3);
  const step = (n: 1 | -1) => setAnchor(view === "month" ? weekStart(new Date(month.getFullYear(), month.getMonth() + n, 15)) : addDays(anchor, n * 7));
  const nowMin = now.getHours() * 60 + now.getMinutes();
  /** The half hour under the pointer in a day column. */
  const slotAt = (e: { clientY: number; currentTarget: EventTarget }) => {
    const col = (e.currentTarget as HTMLElement).closest("[data-daycol]") ?? (e.currentTarget as HTMLElement);
    const y = e.clientY - col.getBoundingClientRect().top;
    return fromMin(Math.min(23 * 60 + 30, Math.max(0, range.from * 60 + Math.floor((y / HOUR_PX) * 2) * 30)));
  };

  const dayName = (d: number, style: "long" | "short" = "short") => addDays(anchor, d).toLocaleDateString(lang, { weekday: style });
  const dayDate = (d: number) => addDays(anchor, d).toLocaleDateString(lang, { day: "numeric", month: "numeric" });
  const timeOf = (sec: number) => new Date(sec * 1000).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  const weekLabel = `${anchor.toLocaleDateString(lang, { day: "numeric", month: "short" })} – ${addDays(anchor, 6).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" })}`;

  const newDraft = (d = day, start = "10:00"): Draft => ({ title: "", day: d, days: [d], start, end: fromMin(Math.min(toMin(start) + 120, 23 * 60 + 59)), kind: "lecture", location: "", until: termDates(termAt()).endIso });

  async function importFile(f: File) {
    const slots = parseIcs(await f.text(), courses);
    if (!slots.length) { toast(t("cal.importNone")); return; }
    const at = Date.now();
    const had = await db.classes.bulkGet(slots.map(slotId));
    await db.classes.bulkPut(slots.map((s, i) => ({ ...s, id: slotId(s), source: "ics" as const, off: had[i]?.off, changes: had[i]?.changes, updatedAt: at })));
    toast(t("cal.imported", { count: slots.length }));
  }

  const [rz, setRz] = useState<{ id: string; due: number; end: number } | null>(null);
  const resizedAt = useRef(0);
  const openItem = (id: string) => void db.plannerItems.get(id).then((p) => p && setPdraft(draftFromItem(p)));
  /** Nothing else at that time: the block may take the whole width of the day. */
  const alone = (d: number, from: number, to: number, id: string) => ![
    ...classesByDay(d).filter((c) => !c.cancelled).map((c) => ({ id: c.id, a: toMin(c.start), b: toMin(c.end) })),
    ...blocksByDay(d).map((b) => ({ id: b.id, a: minOf(b.start), b: minOf(b.start) + (b.end - b.start) / 60000 })),
    ...timedByDay(d).map((x) => ({ id: x.id, a: minOf(x.due * 1000), b: minOf(x.due * 1000) + (x.personal!.end! - x.due) / 60 })),
  ].some((o) => o.id !== id && o.a < minOf(from) + (to - from) / 60000 && o.b > minOf(from));
  const DueChip = ({ x, row }: { x: DueItem; row?: boolean }) => {
    const late = x.due * 1000 < now.getTime(), l = look.ofDue(x);
    if (x.personal) {
      const p = x.personal;
      return (
        <div {...dragProps(x)} title={`${x.courseName ? `${x.courseName} · ` : ""}${x.name}`} style={calStyle(l)}
          className={`flex cursor-grab items-center leading-tight ${row ? "min-h-12 rounded-xl pe-3 text-sm" : "gap-1 rounded-md px-1 py-1 text-[11px]"} transition hover:shadow active:cursor-grabbing`}>
          <label className={row ? "grid h-12 w-11 shrink-0 place-items-center" : "contents"}><input type="checkbox" checked={p.done} onChange={(e) => { if (e.target.checked) celebrateAt(e.target); void setDone(p.id, e.target.checked); }} onClick={(e) => e.stopPropagation()}
            aria-label={t("pitem.done")} className={row ? "tick" : "h-3.5 w-3.5 shrink-0 accent-emerald-600"} /></label>
          <button type="button" onClick={() => openItem(p.id)} className={`min-w-0 flex-1 truncate text-start ${row ? "min-h-12 font-medium" : ""} ${p.done ? "line-through" : ""}`}>
            {!p.allDay && `${p.kind === "homework" ? `${t("brief.until")} ` : ""}${timeOf(x.due)} · `}{x.name}
          </button>
        </div>
      );
    }
    return (
      <a href={x.url} {...dragProps(x)} title={`${x.courseName} · ${x.name} · ${timeOf(x.due)}`} style={calStyle(l)}
        className={`${row ? "flex min-h-12 items-center gap-1.5 rounded-xl px-3 text-sm font-medium" : "block truncate rounded-md px-1.5 py-1 text-[11px]"} leading-tight transition hover:shadow ${late ? "line-through" : ""}`}>
        <span aria-hidden><AppIcon n={l.icon} /></span> {x.overrideReason && <span aria-label={t(`extend.tag.${x.overrideReason}`)}><AppIcon n="hourglass" /></span>} {timeOf(x.due)} · {x.name}
      </a>
    );
  };
  /** Drag the top or bottom edge of a timed item to change when it starts or ends (15-minute steps, Shift: 5). */
  const startResize = (e: React.PointerEvent, x: DueItem, edge: "start" | "end") => {
    e.preventDefault(); e.stopPropagation();
    const p = x.personal!, y0 = e.clientY;
    const day = new Date(x.due * 1000); day.setHours(0, 0, 0, 0);
    const base = day.getTime() / 1000;
    const s0 = (x.due - base) / 60, e0 = (p.end! - base) / 60;
    let cur = { start: s0, end: e0 };
    const move = (ev: PointerEvent) => {
      cur = resizeTimes(s0, e0, edge, ((ev.clientY - y0) / HOUR_PX) * 60, ev.shiftKey ? 5 : 15, range.from * 60, range.to * 60);
      setRz({ id: x.id, due: base + cur.start * 60, end: base + cur.end * 60 });
    };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      resizedAt.current = Date.now();
      setRz(null);
      if (cur.start !== s0 || cur.end !== e0) {
        void db.plannerItems.update(p.id, { due: base + cur.start * 60, endAt: base + cur.end * 60, updatedAt: Date.now() });
        toast(t("cal.resized", { when: `${timeOf(base + cur.start * 60)}–${timeOf(base + cur.end * 60)}` }), 3500,
          { label: t("dnd.undo"), run: () => void db.plannerItems.update(p.id, { due: x.due, endAt: p.end, updatedAt: Date.now() }) });
      }
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  };
  const TimedBlock = ({ x, style }: { x: DueItem; style?: React.CSSProperties }) => {
    const p = x.personal!, l = look.ofDue(x);
    const live = rz?.id === x.id ? rz : null;
    const due = live?.due ?? x.due, end = live?.end ?? p.end!;
    const hours = Math.round(((end - due) / 3600) * 100) / 100;
    const handle = (edge: "start" | "end") => (
      <span aria-hidden draggable={false} onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }} onPointerDown={(e) => startResize(e, x, edge)}
        className={`absolute inset-x-1 z-10 flex h-2.5 cursor-ns-resize touch-none items-center justify-center ${edge === "start" ? "top-0" : "bottom-0"}`}>
        <span className="h-1 w-6 rounded-full bg-current opacity-0 transition group-hover/tb:opacity-40" />
      </span>
    );
    return (
      <div style={style} className={`group/tb ${live ? "z-30" : ""}`}>
        <button type="button" {...dragProps(x)} onClick={(e) => { e.stopPropagation(); if (Date.now() - resizedAt.current > 300) openItem(p.id); }} title={x.name} style={calStyle(l)}
          className={`relative block h-full w-full cursor-grab overflow-hidden rounded-lg p-1.5 text-start text-[11px] leading-tight shadow-sm hover:z-10 hover:shadow-md ${live ? "outline-2 outline-brand-400" : ""} ${p.done ? "line-through" : ""}`}>
          {handle("start")}
          <div className="truncate font-semibold"><span aria-hidden>{p.done ? <AppIcon n="check" /> : <AppIcon n={l.icon} />}</span> {x.name}</div>
          <div><bdi dir="ltr">{timeOf(due)}–{timeOf(end)}</bdi></div>
          {handle("end")}
        </button>
        {live && <span className="pointer-events-none absolute -top-7 start-0 z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-white shadow-lg">
          <bdi dir="ltr">{timeOf(due)} – {timeOf(end)}</bdi> ({t("cal.hours", { n: hours })})</span>}
      </div>
    );
  };

  const ClassBlock = ({ c, style }: { c: ClassToday; style?: React.CSSProperties }) => {
    const l = look.ofClass(c);
    return (
      <button type="button" data-off={c.cancelled} title={c.change?.note} onClick={() => { const w = classes.find((x) => x.id === c.id)!; setDraft({ ...w, days: [w.day], location: w.location ?? "" }); }} style={{ ...calStyle(l), ...style, ...(c.cancelled ? { opacity: 0.65 } : {}) }}
        className="overflow-hidden rounded-lg p-1.5 text-start text-xs leading-tight transition hover:z-10 hover:shadow-md">
        <div className={`font-semibold ${c.cancelled ? "line-through" : ""}`}><span aria-hidden><AppIcon n={l.icon} /></span> {c.title}</div>
        {(c.cancelled || c.change) && <div className={`w-fit max-w-full truncate rounded-full px-1.5 text-[11px] font-semibold ${c.cancelled ? "pill-urgent" : "pill-warn"}`}>{t(c.cancelled ? "cal.cancelled" : `cal.change.${c.change!.what}`)}{!c.cancelled && c.change?.location && ` · ${c.change.location}`}</div>}
        <div className={c.cancelled ? "line-through" : ""}><bdi dir="ltr">{c.start}–{c.end}</bdi></div>
        {c.location && !c.change?.location && <div className="truncate"><AppIcon n="place" /> {c.location}</div>}
      </button>
    );
  };

  const tools: (MenuItem & { expanded?: boolean })[] = [
    { icon: "timer", label: t("focus.title"), href: "#/focus" },
    { icon: "medal", label: t("miluim.short"), href: "#/miluim" },
    { icon: "phone", label: t("phonecal.button"), onClick: () => setPhone(true) },
    { icon: "download", label: t("cal.import"), onClick: () => fileRef.current?.click() },
    { icon: "external", label: t("notionOut.button"), onClick: () => setNotion(true) },
    { icon: "palette", label: t("color.button"), onClick: () => setColoring(true) },
    { icon: "cap", label: t("cal.add"), onClick: () => setDraft(newDraft()) },
    { icon: "trash", label: t("calclear.button"), onClick: () => setClearing(true) },
  ];

  return (
    <div className="space-y-4 pb-4">
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <PageTitle n="calendar" tone="violet" className="me-auto">{t("cal.title")}</PageTitle>
        {/* One button and a menu, so the calendar itself is the first thing on the screen. */}
        <Suspense fallback={null}><SuggestionCount onCount={setWaiting} /></Suspense>
        <button type="button" data-suggest aria-expanded={suggest} title={t("suggest.button")} aria-label={waiting ? t("suggest.waiting", { count: waiting }) : t("suggest.button")} onClick={() => setSuggest((v) => !v)}
          className={`relative inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl px-2 sm:px-3 text-sm font-semibold ring-1 transition active:scale-[0.98] md:min-h-10 ${suggest ? "bg-brand-100 text-brand-800 ring-brand-600" : "bg-brand-50 text-brand-700 ring-brand-200 hover:bg-brand-100"}`}>
          <AppIcon n="bulb" /> <span className="max-sm:hidden">{t("suggest.short")}</span>
          {waiting > 0 && <span aria-hidden data-waiting className="absolute -end-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white">{waiting > 9 ? "9+" : waiting}</span>}
        </button>
        <Button variant="ghost" className="max-sm:!hidden" onClick={() => setColoring(true)}><AppIcon n="palette" /> {t("color.button")}</Button>
        <MoreMenu items={tools} />
        <Button onClick={() => setPdraft(newPersonal(isThisWeek ? now : addDays(anchor, day)))}><AppIcon n="plus" /> <span className="max-sm:sr-only">{t("pitem.add")}</span></Button>
        <input ref={fileRef} type="file" accept=".ics,text/calendar" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importFile(f); }} />
      </div>

      {notion && <Suspense fallback={null}><NotionExport onClose={() => setNotion(false)} /></Suspense>}
      {suggest && <Suspense fallback={null}><MessageSuggestions onClose={() => setSuggest(false)} /></Suspense>}

      {/* Week navigation moves the week and month views only. */}
      {(view === "week" || view === "month") && <div className="flex items-center gap-2">
        <Button variant="subtle" className="!px-2.5" aria-label={t(view === "month" ? "cal.prevMonth" : "cal.prev")} onClick={() => step(-1)}><AppIcon n="prev" /></Button>
        <Button variant="subtle" disabled={isThisWeek} onClick={() => { setAnchor(weekStart(new Date())); setDay(new Date().getDay()); }}>{t(view === "month" ? "cal.thisMonth" : "cal.today")}</Button>
        <Button variant="subtle" className="!px-2.5" aria-label={t(view === "month" ? "cal.nextMonth" : "cal.next")} onClick={() => step(1)}><AppIcon n="next" /></Button>
        <span className="ms-2 text-sm font-medium text-slate-600">{view === "month" ? month.toLocaleDateString(lang, { month: "long", year: "numeric" }) : weekLabel}</span>
      </div>}

      {hideMoodle && <p data-moodle-hidden className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600">{t("calclear.hiddenNow")}
        <button type="button" onClick={() => void setKV(HIDE_MOODLE, false)} className="act">{t("calclear.showAgain")}</button></p>}
      {coloring && <Suspense fallback={null}><CalendarColors courses={courses.filter((c) => sees(c.id))} classes={classes} onClose={() => setColoring(false)} /></Suspense>}
      {clearing && <Suspense fallback={null}><ClearCalendar onClose={() => setClearing(false)} /></Suspense>}
      <DegreeSwitch tracks={lens.tracks} view={lens.view} onView={(v) => void lens.setView(v)} />
      <div role="tablist" data-tour="cal-views" aria-label={t("planner.views")} className="seg !grid w-full grid-cols-5 sm:!flex sm:w-fit">
        <Pill at={view} />
        {VIEWS.map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`relative min-h-9 min-w-0 rounded-lg px-0.5 text-xs leading-tight transition sm:px-3 sm:text-sm ${view === v ? "font-semibold text-brand-700" : "text-slate-600"}`}>{t(`planner.view.${v}`)}</button>
        ))}
      </div>

      {view !== "week" && (
        <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-slate-100" />}>
          {view === "month" && <MonthView sees={sees} month={month} onPickDay={(d) => setPdraft(newPersonal(d))} onOpenItem={openItem} onOpenWeek={(d) => { setAnchor(weekStart(d)); setDay(d.getDay()); setView("week"); }} onMoodleDrop={onMoodle} />}
          {view === "agenda" && <AgendaView sees={sees} courses={courses} />}
          {view === "planner" && <PlannerPanel sees={sees} courses={courses} />}
          {view === "board" && <BoardView sees={sees} courses={courses} onOpen={(p) => setPdraft(draftFromItem(p))} onAdd={() => setPdraft(newPersonal(now))} />}
        </Suspense>
      )}
      {view === "week" && <>
      {!classes.length && (
        <Alert tone="info">
          <p className="font-medium">{t("cal.emptyTitle")}</p>
          <p className="mt-1 text-sm">{t("cal.emptyBody")}</p>
        </Alert>
      )}

      {/* Phone: one day at a time */}
      <div className="sm:hidden">
        <div className="mb-3 grid grid-cols-7 gap-1">
          {[0, 1, 2, 3, 4, 5, 6].map((d) => {
            const today = isThisWeek && d === now.getDay();
            // One dot per course or kind that day, in its own colour, as in the computer's week.
            const tones = [...new Set([...classesByDay(d).map(look.ofClass), ...dueByDay(d).map(look.ofDue), ...blocksByDay(d).map(look.ofStudy)].map((l) => l.tone))].slice(0, 4);
            return (
              <button key={d} type="button" onClick={() => setDay(d)} aria-pressed={day === d}
                className={`flex flex-col items-center rounded-xl py-1.5 text-xs transition ${day === d ? "bg-brand-700 text-white shadow" : today ? "bg-brand-50 text-brand-800" : "bg-white text-slate-600"}`}>
                <span>{dayName(d, "short")}</span>
                <span className="font-semibold">{addDays(anchor, d).getDate()}</span>
                <span className={`mt-0.5 flex h-2 items-center gap-0.5 rounded-full ${tones.length && day === d ? "bg-white px-0.5" : ""}`} aria-hidden>{tones.map((x) => <span key={x} className="h-1.5 w-1.5 rounded-full" style={{ ...toneVars(x), background: "var(--course-accent)" }} />)}</span>
              </button>
            );
          })}
        </div>
        <Card className="!p-3">
          <h2 className="mb-2 font-semibold">{dayName(day, "long")} · {dayDate(day)}</h2>
          {dueByDay(day).length > 0 && <div className="mb-3 space-y-1">{dueByDay(day).map((x) => <DueChip key={x.id} x={x} row />)}</div>}
          <div className="space-y-2">
            {[...classesByDay(day)].sort((a, b) => toMin(a.start) - toMin(b.start)).map((c) => <ClassBlock key={c.id} c={c} style={{ width: "100%" }} />)}
            {blocksByDay(day).map((b) => <StudyChip key={b.id} b={b} look={look.ofStudy(b)} lang={lang} />)}
          </div>
          {!classesByDay(day).length && !dueByDay(day).length && !blocksByDay(day).length && <p className="py-4 text-center text-sm text-slate-500">{t("cal.freeDay")}</p>}
          <Button variant="ghost" className="mt-2 w-full" onClick={() => setPdraft(newPersonal(addDays(anchor, day)))}><AppIcon n="plus" /> {t("cal.addOn", { day: dayName(day, "long") })}</Button>
        </Card>
      </div>

      {/* Computer: the whole week */}
      <Card className="hidden overflow-x-auto !p-0 sm:block">
        <div className="grid min-w-[640px]" style={{ gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }}>
          <div className="border-b border-slate-200" />
          {days.map((d) => {
            const today = isThisWeek && d === now.getDay();
            return (
              <DropZone key={d} day={addDays(anchor, d)} onMoodle={onMoodle} className={`group/day relative border-b border-s border-slate-200 p-2 text-center ${today ? "bg-brand-50" : ""}`}>
                <div className={`text-sm font-semibold ${today ? "text-brand-800" : ""}`}>{dayName(d, "long")}</div>
                <div className="text-xs text-slate-500">{dayDate(d)}</div>
                <button type="button" onClick={() => setPdraft(newPersonal(addDays(anchor, d)))} aria-label={t("cal.addOn", { day: dayName(d, "long") })}
                  className="absolute end-1 top-1 flex h-6 w-6 items-center justify-center rounded-md text-sm text-slate-400 opacity-0 transition hover:bg-white hover:text-brand-700 focus:opacity-100 group-hover/day:opacity-100"><AppIcon n="plus" /></button>
                <div className="mt-1 space-y-0.5 text-start">{chipsByDay(d).map((x) => <DueChip key={x.id} x={x} />)}</div>
              </DropZone>
            );
          })}
          <div className="relative" style={{ height: hours.length * HOUR_PX }}>
            {hours.map((h, i) => <div key={h} className="absolute inset-x-0 -translate-y-2 pe-1 text-end text-[11px] text-slate-500" style={{ top: i * HOUR_PX }}>{i ? `${h}:00` : ""}</div>)}
          </div>
          {days.map((d) => {
            const today = isThisWeek && d === now.getDay();
            return (
              <DropZone key={d} day={addDays(anchor, d)} onMoodle={onMoodle} timeAt={slotAt} overClass="bg-brand-50"
                data-daycol="1" className={`group relative cursor-cell border-s border-slate-200 ${today ? "bg-brand-50" : ""}`} style={{ height: hours.length * HOUR_PX }}
                onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.slot) setPdraft(newPersonal(addDays(anchor, d), slotAt(e))); }}>
                {hours.map((h, i) => <div key={h} data-slot="1" className="absolute inset-x-0 border-t border-slate-100" style={{ top: i * HOUR_PX, height: HOUR_PX }} />)}
                {layoutDay(classesByDay(d)).map(({ slot, col, cols }) => {
                  const top = ((toMin(slot.start) - range.from * 60) / 60) * HOUR_PX;
                  const height = Math.max(22, ((toMin(slot.end) - toMin(slot.start)) / 60) * HOUR_PX - 2);
                  return <ClassBlock key={slot.id} c={slot} style={{ position: "absolute", top, height, insetInlineStart: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)` }} />;
                })}
                {blocksByDay(d).map((b) => {
                  const top = ((minOf(b.start) - range.from * 60) / 60) * HOUR_PX;
                  const height = Math.max(20, ((b.end - b.start) / 3_600_000) * HOUR_PX - 2);
                  return <StudyChip key={b.id} b={b} look={look.ofStudy(b)} lang={lang} style={{ position: "absolute", top, height, insetInlineEnd: 2, width: alone(d, b.start, b.end, b.id) ? "calc(100% - 4px)" : "45%", zIndex: 5 }} />;
                })}
                {timedByDay(d).map((x) => {
                  const due = rz?.id === x.id ? rz.due : x.due, end = rz?.id === x.id ? rz.end : x.personal!.end!;
                  const top = Math.max(0, ((minOf(due * 1000) - range.from * 60) / 60) * HOUR_PX);
                  const height = Math.max(22, ((end - due) / 3600) * HOUR_PX - 2);
                  return <TimedBlock key={x.id} x={x} style={{ position: "absolute", top, height, insetInlineStart: 2, width: alone(d, x.due * 1000, x.personal!.end! * 1000, x.id) ? "calc(100% - 4px)" : "55%", zIndex: 6 }} />;
                })}
                {today && nowMin >= range.from * 60 && nowMin <= range.to * 60 && (
                  <div className="pointer-events-none absolute inset-x-0 now-line z-20" style={{ top: ((nowMin - range.from * 60) / 60) * HOUR_PX }}>
                    <span className="absolute -top-1 -start-1 h-2.5 w-2.5 rounded-full bg-[var(--now)]" />
                  </div>
                )}
              </DropZone>
            );
          })}
        </div>
      </Card>
      <p className="hidden text-xs text-slate-500 sm:block">{t("cal.hint")}</p>
      </>}

      {draft && <ClassDialog draft={draft} onClose={() => setDraft(null)} />}
      {pdraft && <Suspense fallback={null}><PersonalItemDialog draft={pdraft} onClose={() => { setPdraft(null); if (pane.hash().includes("item=")) pane.replace("#/calendar"); }}
        onWeeklyClass={() => { const d = new Date(pdraft.date); setPdraft(null); setDraft(newDraft(d.getDay(), pdraft.allDay ? undefined : pdraft.start)); }} /></Suspense>}
      <Suspense fallback={null}><FinishedNote sees={sees} /></Suspense>
      {phone && <Suspense fallback={null}><PhoneCalendarDialog onClose={() => setPhone(false)} /></Suspense>}
      {mdrop && <MoodleDropDialog item={mdrop.item} day={mdrop.day} onClose={() => setMdrop(null)} />}
    </div>
  );
}

function ClassDialog({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const { t, i18n } = useTranslation();
  const [d, setD] = useState<Draft>(draft);
  const editing = !!draft.id;
  const valid = (!d.from || !d.until || d.from <= d.until) && d.title.trim() && toMin(d.end) > toMin(d.start) && d.days.length > 0;
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const anchor = useMemo(() => weekStart(new Date()), []);
  const dayLabel = (n: number) => addDays(anchor, n).toLocaleDateString(i18n.language, { weekday: "short" });

  async function save() {
    const at = Date.now();
    const base = { courseId: d.courseId || undefined, title: d.title.trim(), start: d.start, end: d.end, kind: d.kind, location: d.location?.trim() || undefined, who: d.who, off: d.off, changes: d.changes, from: d.from || undefined, until: d.until || undefined, updatedAt: at };
    if (editing) await db.classes.put({ ...base, id: d.id!, day: d.days[0], source: "manual" });
    else await db.classes.bulkPut(d.days.map((day) => ({ ...base, day, id: `cls:${crypto.randomUUID()}`, source: "manual" as const })));
    onClose();
  }
  async function remove() {
    const cur = await db.classes.get(d.id!);
    if (cur) await db.classes.put({ ...cur, deleted: true, updatedAt: Date.now() });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={editing ? t("cal.edit") : t("cal.add")} onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-md animate-fade-up overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <h2 className="mb-4 text-lg font-semibold">{editing ? t("cal.edit") : t("cal.add")}</h2>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (valid) void save(); }}>
          <Field label={t("cal.course")}>
            <CourseSelect value={d.courseId ?? ""} onPick={(_, c) => set({ courseId: c?.id, title: c ? courseName(c) : d.title })} none={t("cal.noCourse")} />
          </Field>
          <Field label={t("cal.name")}><Input required value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder={t("cal.namePh")} /></Field>
          <Field label={t("cal.kind")}>
            <div className="flex flex-wrap gap-1.5">
              {(["lecture", "tutorial", "lab", "other"] as const).map((k) => (
                <button key={k} type="button" aria-pressed={d.kind === k} onClick={() => set({ kind: k })}
                  className={`rounded-full border px-3 py-1 text-sm transition ${d.kind === k ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}><AppIcon n={KIND_ICON[k]} /> {t(`cal.kinds.${k}`)}</button>
              ))}
            </div>
          </Field>
          <Field label={editing ? t("cal.day") : t("cal.days")}>
            <div className="flex flex-wrap gap-1.5">
              {[0, 1, 2, 3, 4, 5, 6].map((n) => {
                const on = d.days.includes(n);
                return (
                  <button key={n} type="button" aria-pressed={on}
                    onClick={() => set({ days: editing ? [n] : on ? d.days.filter((x) => x !== n) : [...d.days, n].sort() })}
                    className={`min-w-11 rounded-lg border px-2 py-1 text-sm transition ${on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>{dayLabel(n)}</button>
                );
              })}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("cal.start")}><Input type="time" required value={d.start} onChange={(e) => set({ start: e.target.value })} /></Field>
            <Field label={t("cal.end")}><Input type="time" required value={d.end} onChange={(e) => set({ end: e.target.value })} /></Field>
          </div>
          {toMin(d.end) <= toMin(d.start) && <p className="text-sm text-red-600">{t("cal.endAfterStart")}</p>}
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("cal.from")}><Input type="date" value={d.from ?? ""} onChange={(e) => set({ from: e.target.value })} className="min-w-0" /></Field>
            <Field label={t("cal.until")}><Input type="date" value={d.until ?? ""} onChange={(e) => set({ until: e.target.value })} className="min-w-0" /></Field>
          </div>
          {!!d.from && !!d.until && d.from > d.until && <p className="text-sm text-red-600">{t("schedule.imp.badDates")}</p>}
          <Field label={t("cal.location")}><Input value={d.location ?? ""} onChange={(e) => set({ location: e.target.value })} placeholder={t("cal.locationPh")} /></Field>
          {!!(d.off?.length || Object.keys(d.changes ?? {}).length) && <ul className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm" aria-label={t("cal.single")}>
            {[...(d.off ?? []).map((k) => [k, t("cal.cancelled"), ""]), ...Object.entries(d.changes ?? {}).map(([k, x]) => [k, [t(`cal.change.${x.what}`), x.location, x.start].filter(Boolean).join(" · "), x.note ?? ""])].sort().map(([k, what, note]) => (
              <li key={k + what} className="flex items-start gap-2"><span className="min-w-0 flex-1"><b>{new Date(`${k}T12:00:00`).toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "numeric" })}</b> · {what}{note && <span className="block text-xs text-slate-600" dir="auto">{note}</span>}</span>
                <button type="button" className="act shrink-0" onClick={() => set({ off: d.off?.filter((x) => x !== k), changes: Object.fromEntries(Object.entries(d.changes ?? {}).filter(([x]) => x !== k)) })}>{t("cal.asUsual")}</button></li>))}
          </ul>}
          <div className="flex gap-2 pt-2">
            <Button type="submit" disabled={!valid} className="flex-1">{t("common.save")}</Button>
            <Button type="button" variant="subtle" onClick={onClose}>{t("common.cancel")}</Button>
            {editing && <Button type="button" variant="danger" onClick={() => void remove()}>{t("cal.delete")}</Button>}
          </div>
        </form>
      </div>
    </div>
  );
}

/** A planned study session: a dashed frame so it never looks like a class. */
function StudyChip({ b, look, lang, style }: { b: import("../db/db").StudyBlock; look: CalLook; lang: string; style?: React.CSSProperties }) {
  const t0 = (ms: number) => new Date(ms).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  return (
    <a href={`#/focus?block=${encodeURIComponent(b.id)}`} style={{ ...calStyle(look), ...style }} title={b.title}
      className="block overflow-hidden rounded-lg p-1.5 text-start text-[11px] leading-tight shadow-sm hover:shadow-md">
      <div className="truncate font-semibold"><AppIcon n="book" /> {b.title}</div>
      <div><bdi dir="ltr">{t0(b.start)}–{t0(b.end)}</bdi> · <AppIcon n="play" /></div>
    </a>
  );
}
