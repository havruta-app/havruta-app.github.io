import { CourseSelect } from "../components/CourseSelect";
import { DropZone, dragProps, type DragPayload } from "../planner/dnd";
import { courseName } from "../courses/prefs";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "../components/useFocusTrap";
import { safeHref } from "../lib/safe";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { classOn, db, getKV, setKV, type ClassSlot, type Course, type PlannerItem, type StudyBlock } from "../db/db";
import { KEEP_OLD, dueBetween, plannerDueId, type DueItem, onDay } from "../reminders";
import { addDays, toMin, weekStart } from "../calendar/timetable";
import { MS, atLocal, shiftDays, crunches, examClashes, schedule, type Planned } from "../planner/plan";
import { Alert, Button, Card, Field, Input, Select } from "../components/ui";
import { MODULE_ICON } from "../components/look";
import { calStyle, calendarLook, type CalLook, type CalendarLook } from "../calendar/look";
import { toast } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";
import { HIDE_MOODLE } from "../calendar/clear";
import { gather, type Known } from "../planner/inputs";
import { COLD, workOf } from "../planner/learn";
import type { Sees } from "../grades/degreeStore";

const { H } = MS;
const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const safeUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" ? x.toString() : ""; } catch { return ""; } };

/** Weekly classes as real time ranges over the next `days` days (busy time for the scheduler, rows for the agenda). */
export function expandClasses(classes: ClassSlot[], from: number, days: number) {
  const out: { start: number; end: number; c: ClassSlot }[] = [];
  for (let i = 0; i <= days; i++) {
    const d = new Date(startOfDay(from)); d.setDate(d.getDate() + i);
    for (const s of classes) { const c = classOn(s, d); if (c && !c.cancelled) out.push({ start: atLocal(d, toMin(c.start)), end: atLocal(d, toMin(c.end)), c }); }
  }
  return out;
}

function useDue(from: number, to: number, sees: Sees) {
  const stamp = useLiveQuery(async () => `${await db.deadlines.count()}:${await db.assignments.count()}:${(await db.plannerItems.toArray()).map((p) => p.updatedAt).join()}:${(await db.kv.get("private.dueOverrides"))?.updatedAt ?? 0}:${(await getKV<string[]>(KEEP_OLD, [])).join()}`, []);
  const [due, setDue] = useState<DueItem[]>([]);
  useEffect(() => { let live = true; void dueBetween(Math.floor(from / 1000), Math.floor(to / 1000), true, { spans: true }).then((d) => { if (live) setDue(d); }); return () => { live = false; }; }, [from, to, stamp]);
  const hideMoodle = useLiveQuery(() => getKV<boolean>(HIDE_MOODLE, false), []) ?? false;
  return useMemo(() => due.filter((x) => sees(x.courseId) && (x.personal || !hideMoodle)), [due, sees, hideMoodle]);
}

/** A warning strip when deadlines pile up or two exams sit too close. */
function Crunch({ due }: { due: DueItem[] }) {
  const { t, i18n } = useTranslation();
  const items = due.map((d) => ({ id: d.id, due: d.due * 1000, kind: d.kind === "quiz" ? "quiz" : d.kind }));
  const c = crunches(items);
  const clash = examClashes(items);
  if (!c.length && !clash.length) return null;
  const fmt = (t0: number) => new Date(t0).toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "numeric" });
  return (
    <Alert tone="warn">
      {c.map((x) => <p key={x.start}><AppIcon n="flame" /> {t("planner.crunch", { count: x.ids.length, from: fmt(x.start), to: fmt(x.end) })}</p>)}
      {clash.map(([a, b]) => <p key={a + b}><AppIcon n="alert" /> {t("planner.clash", { a: due.find((d) => d.id === a)?.name, b: due.find((d) => d.id === b)?.name })}</p>)}
    </Alert>
  );
}

interface DayRow { key: string; look: CalLook; name: string; time: string; at: number; done?: boolean; late?: boolean; course?: string; where?: string; drag?: DueItem; /** An i18n key: cancelled, or what is different that day. */ note?: string; href?: string; personal?: string }

/** Everything on one day: what must be handed in or taken first, then the day by the clock. */
export function dayRows(d: Date, src: { due: DueItem[]; blocks: StudyBlock[]; classes: ClassSlot[] }, look: CalendarLook, className: (c: ClassSlot) => string, lang: string): DayRow[] {
  const k = dayKey(d.getTime()), time = (ms: number) => new Date(ms).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  const due = src.due.filter((x) => onDay(x, d)).map((x): DayRow => {
    const l = look.ofDue(x), p = x.personal;
    return { key: x.id, look: l, name: x.name, course: x.courseName, done: p?.done, late: !p && x.due * 1000 < Date.now(), drag: x, at: x.due * 1000,
      time: p?.allDay ? "" : p?.end ? `${time(x.due * 1000)}–${time(p.end * 1000)}` : time(x.due * 1000), ...(p ? { personal: p.id } : { href: x.url }) };
  }).sort((a, b) => Number(b.look.type === "exam") - Number(a.look.type === "exam") || a.at - b.at);
  const rest = [
    ...src.blocks.filter((b) => !b.deleted && dayKey(b.start) === k).map((b): DayRow => ({ key: b.id, look: look.ofStudy(b), name: b.title, at: b.start, time: `${time(b.start)}–${time(b.end)}`, href: `#/focus?block=${encodeURIComponent(b.id)}` })),
    ...src.classes.flatMap((x) => classOn(x, d) ?? []).map((c): DayRow => ({ late: c.cancelled, note: c.cancelled ? "cal.cancelled" : c.change && `cal.change.${c.change.what}`, key: c.id, look: look.ofClass(c), name: className(c), where: c.location, at: atLocal(d, toMin(c.start)), time: `${c.start}–${c.end}` })),
  ].sort((a, b) => a.at - b.at);
  return [...due, ...rest];
}

/** One day, in full: opens from any item of the month and from "+3". */
function DaySheet({ day, rows, onClose, onItem, onAdd, onWeek }: { day: Date; rows: DayRow[]; onClose: () => void; onItem: (id: string) => void; onAdd: () => void; onWeek: () => void }) {
  const { t, i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const cls = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-sm transition hover:shadow-sm";
  const inner = (r: DayRow) => <>
    <span aria-hidden className="shrink-0"><AppIcon n={r.done ? "check" : r.look.icon} /></span>
    <span className="min-w-0 flex-1">
      <span className={`block font-semibold ${r.done || r.late ? "line-through" : ""}`}>{r.name}</span>
      <span className="block text-xs">{[t(`cal.type.${r.look.type}`), r.note && t(r.note), r.course !== r.name && r.course, r.where].filter(Boolean).join(" · ")}</span>
    </span>
    {r.time && <bdi dir="ltr" className="shrink-0 text-xs font-medium tabular-nums">{r.time}</bdi>}
  </>;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="day-sheet" tabIndex={-1} className="flex max-h-[85dvh] w-full max-w-md animate-pop flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-center gap-2 p-4 pb-2">
          <h2 id="day-sheet" className="me-auto font-bold text-slate-900">{day.toLocaleDateString(i18n.language, { weekday: "long", day: "numeric", month: "long" })}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
        </div>
        <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 py-1">
          {rows.map((r) => (
            <li key={r.key} data-tone={r.look.tone}>
              {r.personal ? <button type="button" className={cls} style={calStyle(r.look)} onClick={() => { onClose(); onItem(r.personal!); }}>{inner(r)}</button>
                : r.href ? <a href={r.href} className={cls} style={calStyle(r.look)}>{inner(r)}</a>
                : <div className={cls} style={calStyle(r.look)}>{inner(r)}</div>}
            </li>
          ))}
          {!rows.length && <li className="py-4 text-center text-sm text-slate-500">{t("cal.freeDay")}</li>}
        </ul>
        <div className="flex gap-2 p-4 pt-3">
          <Button className="flex-1" onClick={() => { onClose(); onAdd(); }}><AppIcon n="plus" /> {t("pitem.add")}</Button>
          <Button variant="subtle" onClick={onWeek}>{t("planner.openWeek")}</Button>
        </div>
      </div>
    </div>, document.body);
}

const SHOWN = 4;
/** `month`: any day of the month to show. */
export function MonthView({ sees, month, onPickDay, onOpenItem, onOpenWeek, onMoodleDrop }: { sees: Sees; month: Date; onPickDay: (d: Date) => void; onOpenItem: (id: string) => void; onOpenWeek: (d: Date) => void; onMoodleDrop: (m: Extract<DragPayload, { moodle: unknown }>["moodle"], day: Date) => void }) {
  const { t, i18n } = useTranslation();
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = weekStart(first);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const due = useDue(gridStart.getTime(), addDays(gridStart, 42).getTime(), sees);
  const blocks = (useLiveQuery(() => db.studyBlocks.where("start").between(gridStart.getTime(), addDays(gridStart, 42).getTime()).toArray(), [gridStart.getTime()]) ?? []).filter((b) => sees(b.courseId));
  // Weekly classes repeat on their weekday; shown small, in time order, so the month still reads at a glance.
  const classes = (useLiveQuery(() => db.classes.toArray(), []) ?? []).filter((c) => !c.deleted && sees(c.courseId)).sort((a, b) => a.start.localeCompare(b.start));
  const courseList = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const classLabel = (c: ClassSlot) => { const co = c.courseId ? courseList.find((x) => x.id === c.courseId) : undefined; return co ? courseName(co) : c.title; };
  const look = calendarLook(courseList, classes);
  const rowsOf = (d: Date) => dayRows(d, { due, blocks, classes }, look, classLabel, i18n.language);
  const [sheet, setSheet] = useState<Date | null>(null);
  const today = dayKey(Date.now());
  const crunchDays = new Set(crunches(due.map((d) => ({ id: d.id, due: d.due * 1000 }))).flatMap((c) => {
    const out: string[] = []; for (let x = startOfDay(c.start); x <= c.end; x = shiftDays(x, 1)) out.push(dayKey(x)); return out;
  }));
  return (
    <div className="space-y-3">
      <Crunch due={due} />
      <Card className="!p-2">
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-slate-500">
          {cells.slice(0, 7).map((d) => <div key={d.getDay()} className="py-1">{d.toLocaleDateString(i18n.language, { weekday: "short" })}</div>)}
        </div>
        <div data-dense className="grid grid-cols-7 gap-1">
          {cells.map((d) => {
            const k = dayKey(d.getTime()), rows = rowsOf(d);
            const other = d.getMonth() !== month.getMonth();
            const more = rows.length - SHOWN;
            const shown = more > 1 ? rows.slice(0, SHOWN) : rows; // "+1" would take the room of the item itself
            return (
              <DropZone key={k} day={d} onMoodle={onMoodleDrop} data-day={k} className={`group/cell relative flex min-h-24 min-w-0 flex-col rounded-lg border p-0.5 text-start sm:min-h-28 sm:p-1 ${k === today ? "border-brand-400" : "border-slate-100"} bg-white`}>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => onOpenWeek(d)} title={t("planner.openWeek")}
                    className={`text-xs font-semibold hover:underline ${k === today ? "inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-700 text-white" : other ? "px-0.5 text-slate-400" : "px-0.5 text-slate-700"}`}>{d.getDate()}</button>
                  {crunchDays.has(k) && <span role="img" aria-label={t("cal.busyDay")} title={t("cal.busyDay")} className="text-[11px] text-red-600"><AppIcon n="flame" /></span>}
                  <button type="button" onClick={() => onPickDay(d)} aria-label={`${t("pitem.add")}: ${d.toLocaleDateString(i18n.language, { dateStyle: "full" })} (${t("cal.items", { count: rows.length })})`}
                    className="ms-auto hidden h-5 w-5 items-center justify-center rounded text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-brand-700 focus:opacity-100 group-hover/cell:opacity-100 sm:flex"><AppIcon n="plus" /></button>
                </div>
                <div className="mt-0.5 flex-1 space-y-0.5" onClick={(e) => { if (e.target === e.currentTarget) { if (rows.length) setSheet(d); else onPickDay(d); } }}>
                  {shown.map((r) => (
                    // Not a <button>: Firefox does not let buttons be dragged.
                    <div key={r.key} role="button" tabIndex={0} {...(r.drag ? dragProps(r.drag) : {})} onClick={() => setSheet(d)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSheet(d); } }} data-type={r.look.type} data-tone={r.look.tone} style={calStyle(r.look)}
                      title={[t(`cal.type.${r.look.type}`), r.time, r.name, r.where].filter(Boolean).join(" · ")}
                      className={`flex w-full min-w-0 items-center gap-1 rounded px-0.5 py-px text-start text-[11px] font-medium leading-tight transition hover:shadow-sm sm:px-1 sm:py-0.5 sm:text-[11px] cursor-pointer ${r.drag ? "active:cursor-grabbing" : ""}`}>
                      <span aria-hidden className="hidden shrink-0 sm:inline"><AppIcon n={r.done ? "check" : r.look.icon} /></span>
                      <span className={`min-w-0 flex-1 overflow-hidden whitespace-nowrap sm:truncate ${r.done || r.late ? "line-through" : ""}`}>{r.name}</span>
                    </div>
                  ))}
                  {rows.length > shown.length && <button type="button" onClick={() => setSheet(d)} aria-label={t("cal.moreItems", { count: more })} className="flex w-full items-center gap-0.5 rounded px-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 sm:gap-1 sm:px-1 sm:text-[11px]">
                    <bdi dir="ltr">+{more}</bdi>
                    {rows.slice(shown.length, shown.length + 3).map((r) => <span key={r.key} aria-hidden style={calStyle({ ...r.look, type: "other" })} className="h-2.5 w-1 rounded-full" />)}
                  </button>}
                </div>
              </DropZone>
            );
          })}
        </div>
      </Card>
      {sheet && <DaySheet day={sheet} rows={rowsOf(sheet)} onClose={() => setSheet(null)} onItem={onOpenItem} onAdd={() => onPickDay(sheet)} onWeek={() => onOpenWeek(sheet)} />}
    </div>
  );
}

const Row = ({ href, ...p }: { href?: string; style: React.CSSProperties; className: string; children: React.ReactNode }) => (href ? <a href={href} {...p} /> : <div {...p} />);

export function AgendaView({ courses, sees }: { courses: Course[]; sees: Sees }) {
  const { t, i18n } = useTranslation();
  const from = startOfDay(Date.now());
  const to = shiftDays(from, 14);
  const due = useDue(from, to, sees);
  const classes = (useLiveQuery(() => db.classes.toArray(), []) ?? []).filter((c) => sees(c.courseId));
  const blocks = (useLiveQuery(() => db.studyBlocks.where("start").between(from, to).toArray(), [from]) ?? []).filter((b) => !b.deleted && sees(b.courseId));
  const look = calendarLook(courses, classes);
  const days = Array.from({ length: 14 }, (_, i) => shiftDays(from, i));
  return (
    <div className="space-y-3">
      <Crunch due={due} />
      {days.map((d) => {
        const k = dayKey(d);
        const rows = dayRows(new Date(d), { due, blocks, classes }, look, (c) => c.title, i18n.language).sort((a, b) => a.at - b.at);
        if (!rows.length) return null;
        return (
          <Card key={k} className="!p-3">
            <h3 className="mb-1.5 text-sm font-semibold">{new Date(d).toLocaleDateString(i18n.language, { weekday: "long", day: "numeric", month: "long" })}</h3>
            <ul className="space-y-1.5 text-sm">{rows.map((r) => (
              <li key={r.key} data-tone={r.look.tone}>
                <Row href={r.href ?? r.drag?.url} style={calStyle(r.look)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5">
                  <span aria-hidden className="shrink-0"><AppIcon n={r.done ? "check" : r.look.icon} /></span>
                  <span className="min-w-0 flex-1"><span className={`font-semibold ${r.done || r.note === "cal.cancelled" ? "line-through" : ""}`}>{r.name}</span>{[r.note && t(r.note), r.course !== r.name && r.course, r.where].filter(Boolean).map((x) => <span key={String(x)} className="text-xs"> · {x}</span>)}
                    {r.drag?.overrideReason && <span className="ms-1 whitespace-nowrap rounded-full bg-violet-100 px-1.5 text-xs font-normal text-violet-800">{t(`extend.tag.${r.drag.overrideReason}`)}</span>}</span>
                  {r.time && <bdi dir="ltr" className="shrink-0 text-xs font-medium tabular-nums">{r.time}</bdi>}
                </Row>
              </li>))}</ul>
          </Card>
        );
      })}
      {!due.length && !blocks.length && <p className="py-6 text-center text-sm text-slate-500">{t("planner.agendaEmpty")}</p>}
    </div>
  );
}

interface PlanSettings { start: string; end: string; freeDays: number[]; sessionMin: number; dailyMax?: number }
const DEFAULT_SETTINGS: PlanSettings = { start: "16:00", end: "21:00", freeDays: [5, 6], sessionMin: 50 };

export function PlannerPanel({ courses, sees }: { courses: Course[]; sees: Sees }) {
  const { t, i18n } = useTranslation();
  // The planner board is for hand-ins: meetings, tasks and exams you added live in the calendar.
  const items = (useLiveQuery(() => db.plannerItems.orderBy("due").toArray(), []) ?? []).filter((x) => !x.deleted && (!x.kind || x.kind === "homework") && sees(x.courseId));
  const settings = useLiveQuery(() => getKV<PlanSettings>("planner.settings", DEFAULT_SETTINGS), []) ?? DEFAULT_SETTINGS;
  const estimates = useLiveQuery(() => getKV<Record<string, number>>("planner.hours", {}), []) ?? {};
  const [preview, setPreview] = useState<{ blocks: Planned[]; short: { taskId: string; hours: number }[] } | null>(null);
  const [allDue, setDue] = useState<DueItem[]>([]);
  const [known, setKnown] = useState<Known | null>(null);
  const due = allDue.filter((x) => sees(x.courseId));
  const now = Date.now();
  useEffect(() => { void dueBetween(Math.floor(now / 1000), Math.floor(shiftDays(now, 14) / 1000)).then((d) => { const mine = d.filter((x) => !x.personal || x.personal.kind === "homework" || x.personal.kind === "exam"); setDue(mine); return gather(mine).then(setKnown); }); }, [items.length, JSON.stringify(estimates)]); // eslint-disable-line react-hooks/exhaustive-deps

  const hoursFor = (d: DueItem) => {
    const ext = items.find((p) => plannerDueId(p.id) === d.id);
    return estimates[d.id] ?? ext?.hours ?? known?.about[d.id]?.hours ?? (workOf(d.kind) ? COLD[workOf(d.kind)!] : 0);
  };
  const saveSettings = (p: Partial<PlanSettings>) => setKV("planner.settings", { ...settings, ...p });
  const time = (ms: number) => new Date(ms).toLocaleString(i18n.language, { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

  async function suggest() {
    const classes = await db.classes.toArray(), k = await gather(due, now);
    const existing = (await db.studyBlocks.where("start").above(now).toArray()).filter((b) => !b.deleted);
    const done = new Map<string, number>();
    for (const b of existing) if (b.taskId) done.set(b.taskId, (done.get(b.taskId) ?? 0) + (b.end - b.start) / H);
    const tasks = due.map((d) => ({ id: d.id, title: d.name, courseId: d.courseId || undefined, due: d.due * 1000, hoursLeft: Math.max(0, hoursFor(d) - (done.get(d.id) ?? 0) - (k.about[d.id]?.done ?? 0)), exam: k.about[d.id]?.exam, weight: k.about[d.id]?.weight }));
    const busy = [...expandClasses(classes, now, 14), ...existing, ...k.away];
    setPreview(schedule(tasks, { from: now, days: 14, window: { start: settings.start, end: settings.end }, freeDays: settings.freeDays, sessionMin: settings.sessionMin, bufferH: 6, busy, planned: existing, dailyMax: settings.dailyMax ?? 4, taste: k.taste }));
  }
  async function savePlan() {
    if (!preview) return;
    const at = Date.now();
    await db.studyBlocks.bulkPut(preview.blocks.map((b): StudyBlock => ({ id: crypto.randomUUID(), start: b.start, end: b.end, title: b.title, taskId: b.taskId, courseId: b.courseId, updatedAt: at })));
    toast(t("planner.saved", { count: preview.blocks.length }));
    setPreview(null);
  }
  async function clearFuture() {
    if (!confirm(t("planner.clearConfirm"))) return;
    const at = Date.now();
    const future = await db.studyBlocks.where("start").above(at).toArray();
    await db.studyBlocks.bulkPut(future.map((b) => ({ ...b, deleted: true, updatedAt: at })));
  }
  const move = (i: number, days: number) => preview && setPreview({ ...preview, blocks: preview.blocks.map((b, j) => (j === i ? { ...b, start: shiftDays(b.start, days), end: shiftDays(b.end, days) } : b)).sort((a, b) => a.start - b.start) });
  const drop = (i: number) => preview && setPreview({ ...preview, blocks: preview.blocks.filter((_, j) => j !== i) });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="space-y-3">
        <h2 className="font-semibold"><AppIcon n="file" /> {t("planner.external")}</h2>
        <p className="text-xs text-slate-500">{t("planner.externalHint")}</p>
        <ExternalForm />
        <ul className="space-y-2">
          {items.map((p) => <ExternalRow key={p.id} p={p} courses={courses} />)}
        </ul>
      </Card>

      <Card className="space-y-3">
        <h2 className="font-semibold"><AppIcon n="bulb" /> {t("planner.auto")}</h2>
        <p className="text-xs text-slate-500">{t("planner.autoHint")}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Field label={t("planner.from")}><Input type="time" value={settings.start} onChange={(e) => void saveSettings({ start: e.target.value })} /></Field>
          <Field label={t("planner.to")}><Input type="time" value={settings.end} onChange={(e) => void saveSettings({ end: e.target.value })} /></Field>
          <Field label={t("planner.session")}>
            <Select value={settings.sessionMin} onChange={(e) => void saveSettings({ sessionMin: Number(e.target.value) })}>
              {[25, 50, 90].map((m) => <option key={m} value={m}>{t("planner.minutes", { count: m })}</option>)}
            </Select>
          </Field>
          <Field label={t("planner.dailyMax")}>
            <Select value={settings.dailyMax ?? 4} onChange={(e) => void saveSettings({ dailyMax: Number(e.target.value) })}>
              {[2, 3, 4, 5, 6, 8].map((m) => <option key={m} value={m}>{t("planner.hoursShort", { count: m })}</option>)}
            </Select>
          </Field>
        </div>
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="mb-1 text-sm font-medium text-slate-700">{t("planner.freeDays")}</legend>
          {[0, 1, 2, 3, 4, 5, 6].map((d) => {
            const on = settings.freeDays.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => void saveSettings({ freeDays: on ? settings.freeDays.filter((x) => x !== d) : [...settings.freeDays, d] })}
                className={`min-h-9 rounded-lg border px-2.5 text-xs ${on ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : "border-slate-200 text-slate-600"}`}>
                {addDays(weekStart(new Date()), d).toLocaleDateString(i18n.language, { weekday: "short" })}
              </button>
            );
          })}
        </fieldset>
        {due.length > 0 && (
          <details className="rounded-lg border border-slate-200 p-2 text-sm">
            <summary className="cursor-pointer font-medium">{t("planner.estimates", { count: due.length })}</summary>
            <ul className="mt-2 space-y-1.5">
              {due.map((d) => (
                <li key={d.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate"><AppIcon n={MODULE_ICON[d.kind] ?? "clipboard"} /> {d.name}
                    {!!known?.about[d.id]?.from && estimates[d.id] === undefined && items.find((p) => plannerDueId(p.id) === d.id)?.hours === undefined && <span data-learned className="block whitespace-normal text-xs text-slate-500">{t("planner.learned", { hours: known.about[d.id].hours })}</span>}</span>
                  <Input type="number" min={0} max={60} step={0.5} className="!w-20" aria-label={t("planner.hoursFor", { name: d.name })} value={hoursFor(d)}
                    onChange={async (e) => setKV("planner.hours", { ...(await getKV<Record<string, number>>("planner.hours", {})), [d.id]: Math.max(0, Number(e.target.value) || 0) })} />
                  <span className="text-xs text-slate-500">{t("planner.h")}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void suggest()} disabled={!due.length}><AppIcon n="sparkles" /> {t("planner.suggest")}</Button>
          <Button variant="subtle" onClick={() => void clearFuture()}>{t("planner.clear")}</Button>
        </div>
        {!due.length && <p className="text-xs text-slate-500">{t("planner.nothingDue")}</p>}
        {preview && (
          <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50 p-3">
            <p className="text-sm font-semibold text-violet-900">{t("planner.preview", { count: preview.blocks.length })}</p>
            {preview.short.map((s) => <Alert key={s.taskId} tone="warn">{t("planner.short", { name: due.find((d) => d.id === s.taskId)?.name, hours: s.hours })}</Alert>)}
            <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
              {preview.blocks.map((b, i) => (
                <li key={`${b.taskId}${b.start}`} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1">
                  <span className="min-w-0 flex-1 break-words"><AppIcon n="book" /> {time(b.start)} · {b.title}</span>
                  <button type="button" className="min-h-8 rounded px-1.5 text-xs hover:bg-slate-100" aria-label={t("planner.earlier")} onClick={() => move(i, -1)}>−1</button>
                  <button type="button" className="min-h-8 rounded px-1.5 text-xs hover:bg-slate-100" aria-label={t("planner.later")} onClick={() => move(i, 1)}>+1</button>
                  <button type="button" className="min-h-8 rounded px-1.5 text-xs text-red-700 hover:bg-red-50" aria-label={t("common.delete")} onClick={() => drop(i)}><AppIcon n="x" /></button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button onClick={() => void savePlan()} disabled={!preview.blocks.length}>{t("planner.save")}</Button>
              <Button variant="ghost" onClick={() => setPreview(null)}>{t("common.cancel")}</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function ExternalForm() {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [due, setDue] = useState("");
  const [url, setUrl] = useState("");
  const [hours, setHours] = useState("3");
  const [err, setErr] = useState("");
  return (
    <form className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      const when = new Date(due).getTime();
      if (!title.trim() || !Number.isFinite(when)) return;
      if (url && !safeUrl(url)) { setErr(t("planner.httpsOnly")); return; }
      setErr("");
      await db.plannerItems.put({ id: crypto.randomUUID(), title: title.trim(), courseId: courseId || undefined, url: url ? safeUrl(url) : undefined, due: Math.floor(when / 1000), hours: Math.max(0, Number(hours) || 0), checklist: [], status: "todo", updatedAt: Date.now() });
      setTitle(""); setUrl(""); setDue("");
      toast(t("planner.added"));
    }}>
      <Field label={t("planner.title")}><Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("planner.titlePh")} /></Field>
      <Field label={t("planner.course")}>
        <CourseSelect value={courseId} onPick={setCourseId} none={t("planner.noCourse")} />
      </Field>
      <Field label={t("planner.due")}><Input type="datetime-local" required value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      <Field label={t("planner.hours")}><Input type="number" min={0} max={60} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} /></Field>
      <div className="sm:col-span-2"><Field label={t("planner.url")} hint={t("planner.urlHint")}><Input type="url" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></Field></div>
      {err && <div className="sm:col-span-2"><Alert tone="error">{err}</Alert></div>}
      <div className="sm:col-span-2"><Button type="submit"><AppIcon n="plus" /> {t("planner.add")}</Button></div>
    </form>
  );
}

function ExternalRow({ p, courses }: { p: PlannerItem; courses: Course[] }) {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState("");
  const save = (patch: Partial<PlannerItem>) => db.plannerItems.put({ ...p, ...patch, updatedAt: Date.now() });
  const doneCount = p.checklist.filter((c) => c.done).length;
  const course = courseName(courses.find((c) => c.id === p.courseId)) || undefined;
  const late = p.due * 1000 < Date.now() && p.status !== "done";
  return (
    <li className={`space-y-2 rounded-xl border p-3 ${p.status === "done" ? "border-emerald-200 bg-emerald-50" : late ? "border-red-200 bg-red-50/50" : "border-slate-200 bg-white"}`}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className={`font-medium ${p.status === "done" ? "text-slate-600 line-through" : ""}`}><AppIcon n="file" /> {p.title}</p>
          <p className="text-xs text-slate-500">{new Date(p.due * 1000).toLocaleString(i18n.language, { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}{course ? ` · ${course}` : ""}{p.hours ? ` · ${t("planner.hoursShort", { count: p.hours })}` : ""}</p>
        </div>
        <Select aria-label={t("planner.status")} className="!w-auto !py-1 text-xs" value={p.status} onChange={(e) => void save({ status: e.target.value as PlannerItem["status"] })}>
          {(["todo", "doing", "review", "done"] as const).map((s) => <option key={s} value={s}>{t(`planner.st.${s}`)}</option>)}
        </Select>
      </div>
      {p.checklist.length > 0 && (
        <ul className="space-y-1">
          {p.checklist.map((c) => (
            <li key={c.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={c.done} onChange={() => void save({ checklist: p.checklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) })} /> <span className={c.done ? "line-through opacity-60" : ""}>{c.text}</span></label></li>
          ))}
        </ul>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (step.trim()) { void save({ checklist: [...p.checklist, { id: crypto.randomUUID(), text: step.trim(), done: false }] }); setStep(""); } }}>
        <Input className="!py-1 text-sm" value={step} onChange={(e) => setStep(e.target.value)} placeholder={t("planner.stepPh")} aria-label={t("planner.stepPh")} />
        <Button type="submit" variant="subtle" className="!py-1 text-xs" aria-label={t("planner.add")} title={t("planner.add")}><AppIcon n="plus" /></Button>
      </form>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {p.checklist.length > 0 && <span className="text-slate-500">{t("planner.steps", { done: doneCount, total: p.checklist.length })}</span>}
        {safeHref(p.url) && <a href={safeHref(p.url)} target="_blank" rel="noopener noreferrer" className="act"><AppIcon n="external" /> {t("planner.openSubmit")}</a>}
        <button type="button" className="act ms-auto text-red-700" onClick={() => { if (confirm(t("planner.deleteConfirm"))) void save({ deleted: true }); }}>{t("common.delete")}</button>
      </div>
    </li>
  );
}
