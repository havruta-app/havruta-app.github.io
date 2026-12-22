import { DropZone, dragProps, type DragPayload } from "../planner/dnd";
import { courseName } from "../courses/prefs";
import { useEffect, useMemo, useState } from "react";
import { safeHref } from "../lib/safe";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type ClassSlot, type Course, type PlannerItem, type StudyBlock } from "../db/db";
import { dueBetween, plannerDueId, type DueItem } from "../reminders";
import { addDays, toMin, weekStart } from "../calendar/timetable";
import { MS, atLocal, shiftDays, crunches, examClashes, schedule, type Planned } from "../planner/plan";
import { Alert, Button, Card, Field, Input, Select } from "../components/ui";
import { MODULE_ICON } from "../components/look";
import { toast } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";

const { H } = MS;
const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const safeUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" ? x.toString() : ""; } catch { return ""; } };

/** Weekly classes as real time ranges over the next `days` days (busy time for the scheduler, rows for the agenda). */
export function expandClasses(classes: ClassSlot[], from: number, days: number) {
  const out: { start: number; end: number; c: ClassSlot }[] = [];
  for (let i = 0; i <= days; i++) {
    const d = new Date(startOfDay(from)); d.setDate(d.getDate() + i);
    for (const c of classes) if (!c.deleted && c.day === d.getDay()) out.push({ start: atLocal(d, toMin(c.start)), end: atLocal(d, toMin(c.end)), c });
  }
  return out;
}

function useDue(from: number, to: number) {
  const stamp = useLiveQuery(async () => `${await db.deadlines.count()}:${await db.assignments.count()}:${(await db.plannerItems.toArray()).map((p) => p.updatedAt).join()}:${(await db.kv.get("private.dueOverrides"))?.updatedAt ?? 0}`, []);
  const [due, setDue] = useState<DueItem[]>([]);
  useEffect(() => { void dueBetween(Math.floor(from / 1000), Math.floor(to / 1000), true).then(setDue); }, [from, to, stamp]);
  return due;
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

export function MonthView({ anchor, onPickDay, onOpenWeek, onMoodleDrop }: { anchor: Date; onPickDay: (d: Date) => void; onOpenWeek: (d: Date) => void; onMoodleDrop: (m: Extract<DragPayload, { moodle: unknown }>["moodle"], day: Date) => void }) {
  const { t, i18n } = useTranslation();
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = weekStart(first);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const due = useDue(gridStart.getTime(), addDays(gridStart, 42).getTime());
  const blocks = useLiveQuery(() => db.studyBlocks.where("start").between(gridStart.getTime(), addDays(gridStart, 42).getTime()).toArray(), [gridStart.getTime()]) ?? [];
  // Weekly classes repeat on their weekday; shown small, in time order, so the month still reads at a glance.
  const classes = (useLiveQuery(() => db.classes.toArray(), []) ?? []).filter((c) => !c.deleted).sort((a, b) => a.start.localeCompare(b.start));
  const courseList = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const classLabel = (c: ClassSlot) => { const co = c.courseId ? courseList.find((x) => x.id === c.courseId) : undefined; return co ? courseName(co) : c.title; };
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
        <div className="grid grid-cols-7 gap-1">
          {cells.map((d) => {
            const k = dayKey(d.getTime());
            const dd = due.filter((x) => dayKey(x.due * 1000) === k);
            const bb = blocks.filter((b) => !b.deleted && dayKey(b.start) === k);
            const other = d.getMonth() !== anchor.getMonth();
            const cc = classes.filter((c) => c.day === d.getDay());
            return (
              <DropZone key={k} day={d} onMoodle={onMoodleDrop} className={`group/cell relative min-h-24 rounded-lg border p-1 text-start text-[11px] ${crunchDays.has(k) ? "border-red-200 bg-red-50" : "border-slate-100 bg-white"} ${other ? "opacity-75" : ""}`}>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => onOpenWeek(d)} title={t("planner.openWeek")}
                    className={`text-xs font-semibold hover:underline ${k === today ? "inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-700 text-white" : "text-slate-700"}`}>{d.getDate()}</button>
                  <button type="button" onClick={() => onPickDay(d)} aria-label={`${t("pitem.add")}: ${d.toLocaleDateString(i18n.language, { dateStyle: "full" })} (${t("planner.cellSummary", { due: dd.length, blocks: bb.length })})`}
                    className="ms-auto flex h-5 w-5 items-center justify-center rounded text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-brand-700 focus:opacity-100 group-hover/cell:opacity-100"><AppIcon n="plus" /></button>
                </div>
                <div className="mt-0.5 space-y-0.5" onClick={(e) => { if (e.target === e.currentTarget) onPickDay(d); }}>
                  {dd.slice(0, 3).map((x) => (
                    <div key={x.id} {...dragProps(x)} className={`cursor-grab truncate rounded px-0.5 ${x.personal?.done ? "text-emerald-700 line-through" : x.personal ? "text-slate-700" : "text-amber-900"}`}>
                      <span aria-hidden>{x.personal?.done ? <AppIcon n="check" /> : <AppIcon n={MODULE_ICON[x.kind] ?? "clipboard"} />}</span> {x.name}
                    </div>
                  ))}
                  {dd.length > 3 && <button type="button" onClick={() => onOpenWeek(d)} className="text-slate-500 hover:underline">+{dd.length - 3}</button>}
                  {bb.length > 0 && <div className="truncate text-violet-800"><AppIcon n="book" /> {t("planner.blocks", { count: bb.length })}</div>}
                  {cc.slice(0, 2).map((c) => (
                    <div key={c.id} title={`${c.start}–${c.end} ${classLabel(c)}${c.location ? ` · ${c.location}` : ""}`} className="truncate rounded bg-sky-50 px-0.5 text-sky-900">
                      <bdi dir="ltr" className="tabular-nums">{c.start}</bdi> {classLabel(c)}
                    </div>
                  ))}
                  {cc.length > 2 && <button type="button" onClick={() => onOpenWeek(d)} className="text-sky-800 hover:underline">{t("planner.moreClasses", { count: cc.length - 2 })}</button>}
                  <div className="min-h-4" aria-hidden />
                </div>
              </DropZone>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

export function AgendaView({ courses }: { courses: Course[] }) {
  const { t, i18n } = useTranslation();
  const from = startOfDay(Date.now());
  const to = shiftDays(from, 14);
  const due = useDue(from, to);
  const classes = useLiveQuery(() => db.classes.toArray(), []) ?? [];
  const blocks = (useLiveQuery(() => db.studyBlocks.where("start").between(from, to).toArray(), [from]) ?? []).filter((b) => !b.deleted);
  const name = (id?: string) => courseName(courses.find((c) => c.id === id));
  const days = Array.from({ length: 14 }, (_, i) => shiftDays(from, i));
  const time = (ms: number) => new Date(ms).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" });
  const cls = expandClasses(classes, from, 14);
  return (
    <div className="space-y-3">
      <Crunch due={due} />
      {days.map((d) => {
        const k = dayKey(d);
        const rows = [
          ...cls.filter((x) => dayKey(x.start) === k).map((x) => ({ at: x.start, key: `c${x.c.id}${x.start}`, el: <span><AppIcon n="cap" /> <bdi dir="ltr">{time(x.start)}–{time(x.end)}</bdi> · {x.c.title}</span> })),
          ...due.filter((x) => dayKey(x.due * 1000) === k).map((x) => ({ at: x.due * 1000, key: `d${x.id}`, el: <a href={x.url} className="font-medium text-amber-900 hover:underline"><AppIcon n={MODULE_ICON[x.kind] ?? "clipboard"} /> {time(x.due * 1000)} · {x.name}{x.courseName && <span className="text-slate-500"> · {x.courseName}</span>}{x.overrideReason && <span className="ms-1 whitespace-nowrap rounded-full bg-violet-100 px-1.5 text-xs font-normal text-violet-800">{t(`extend.tag.${x.overrideReason}`)}</span>}</a> })),
          ...blocks.filter((b) => dayKey(b.start) === k).map((b) => ({ at: b.start, key: `b${b.id}`, el: <span className="text-violet-800"><AppIcon n="book" /> <bdi dir="ltr">{time(b.start)}–{time(b.end)}</bdi> · {b.title}{b.courseId && <span className="text-slate-500"> · {name(b.courseId)}</span>}</span> })),
        ].sort((a, b) => a.at - b.at);
        if (!rows.length) return null;
        return (
          <Card key={k} className="!p-3">
            <h3 className="mb-1.5 text-sm font-semibold">{new Date(d).toLocaleDateString(i18n.language, { weekday: "long", day: "numeric", month: "long" })}</h3>
            <ul className="space-y-1 text-sm">{rows.map((r) => <li key={r.key}>{r.el}</li>)}</ul>
          </Card>
        );
      })}
      {!due.length && !blocks.length && <p className="py-6 text-center text-sm text-slate-500">{t("planner.agendaEmpty")}</p>}
    </div>
  );
}

interface PlanSettings { start: string; end: string; freeDays: number[]; sessionMin: number }
const DEFAULT_SETTINGS: PlanSettings = { start: "16:00", end: "21:00", freeDays: [5, 6], sessionMin: 50 };

export function PlannerPanel({ courses }: { courses: Course[] }) {
  const { t, i18n } = useTranslation();
  // The planner board is for hand-ins: meetings, tasks and exams you added live in the calendar.
  const items = (useLiveQuery(() => db.plannerItems.orderBy("due").toArray(), []) ?? []).filter((x) => !x.deleted && (!x.kind || x.kind === "homework"));
  const settings = useLiveQuery(() => getKV<PlanSettings>("planner.settings", DEFAULT_SETTINGS), []) ?? DEFAULT_SETTINGS;
  const estimates = useLiveQuery(() => getKV<Record<string, number>>("planner.hours", {}), []) ?? {};
  const [preview, setPreview] = useState<{ blocks: Planned[]; short: { taskId: string; hours: number }[] } | null>(null);
  const [due, setDue] = useState<DueItem[]>([]);
  const now = Date.now();
  useEffect(() => { void dueBetween(Math.floor(now / 1000), Math.floor(shiftDays(now, 14) / 1000)).then((d) => setDue(d.filter((x) => !x.personal || x.personal.kind === "homework"))); }, [items.length, JSON.stringify(estimates)]); // eslint-disable-line react-hooks/exhaustive-deps

  const hoursFor = (d: DueItem) => {
    const ext = items.find((p) => plannerDueId(p.id) === d.id);
    return estimates[d.id] ?? ext?.hours ?? (d.kind === "assign" || d.kind === "external" ? 3 : d.kind === "quiz" ? 2 : 0);
  };
  const saveSettings = (p: Partial<PlanSettings>) => setKV("planner.settings", { ...settings, ...p });
  const time = (ms: number) => new Date(ms).toLocaleString(i18n.language, { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

  async function suggest() {
    const classes = await db.classes.toArray();
    const existing = (await db.studyBlocks.where("start").above(now).toArray()).filter((b) => !b.deleted);
    const done = new Map<string, number>();
    for (const b of existing) if (b.taskId) done.set(b.taskId, (done.get(b.taskId) ?? 0) + (b.end - b.start) / H);
    const tasks = due.map((d) => ({ id: d.id, title: d.name, courseId: d.courseId || undefined, due: d.due * 1000, hoursLeft: Math.max(0, hoursFor(d) - (done.get(d.id) ?? 0)) }));
    const busy = [...expandClasses(classes, now, 14), ...existing];
    setPreview(schedule(tasks, { from: now, days: 14, window: { start: settings.start, end: settings.end }, freeDays: settings.freeDays, sessionMin: settings.sessionMin, bufferH: 6, busy }));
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
        <ExternalForm courses={courses} />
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
                  <span className="min-w-0 flex-1 truncate"><AppIcon n={MODULE_ICON[d.kind] ?? "clipboard"} /> {d.name}</span>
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

function ExternalForm({ courses }: { courses: Course[] }) {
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
        <Select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
          <option value="">{t("planner.noCourse")}</option>
          {courses.map((c) => <option key={c.id} value={c.id}>{courseName(c)}</option>)}
        </Select>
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
    <li className={`space-y-2 rounded-xl border p-3 ${p.status === "done" ? "border-emerald-200 bg-emerald-50/60" : late ? "border-red-200 bg-red-50/50" : "border-slate-200 bg-white"}`}>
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
        {safeHref(p.url) && <a href={safeHref(p.url)} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline"><AppIcon n="external" /> {t("planner.openSubmit")}</a>}
        <button type="button" className="ms-auto text-red-700 hover:underline" onClick={() => { if (confirm(t("planner.deleteConfirm"))) void save({ deleted: true }); }}>{t("common.delete")}</button>
      </div>
    </li>
  );
}

/** Study blocks that fall in a given week, by weekday, for the week grid. */
export function useWeekBlocks(anchor: Date) {
  const from = anchor.getTime(), to = addDays(anchor, 7).getTime();
  const rows = useLiveQuery(() => db.studyBlocks.where("start").between(from, to).toArray(), [from]) ?? [];
  return useMemo(() => rows.filter((b) => !b.deleted), [rows]);
}
