/** Today and tomorrow on a time axis, and what comes after. */
import { useNarrow } from "../../workspace/pane";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { classOn, db, type ClassSlot, type Course } from "../../db/db";
import { courseName, isHidden, useCoursePrefs } from "../../courses/prefs";
import { dueBetween, type DueItem } from "../../reminders";
import { MODULE_ICON } from "../look";
import { complete, KIND_ICON, newDraft, setDone, type PersonalDraft } from "../../planner/personal";
import { celebrateAt, toast } from "../fx";
import { AppIcon } from "../ui/AppIcons";
import { useHold } from "../settle";
import { startOfDay, fmtTime, varsOf, type Lens, useDueStamp, NO_DUE, daysOn, DAY, Stripe, Widget, linkCls } from "./shared";

interface AgendaRow { key: string; time: string; sort: number; icon: string; title: string; sub: string; href: string; courseId?: string; start?: number; end?: number; personal?: { id: string; done: boolean }; off?: boolean }

export const toMin = (x: string) => { const [h, m] = x.split(":").map(Number); return h * 60 + m; };
export const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export function agendaRows(day: Date, classes: ClassSlot[], due: DueItem[], names: Map<string, string>, hidden: (id: string) => boolean, lang: string, t: (k: string) => string): AgendaRow[] {
  const rows: AgendaRow[] = [];
  for (const slot of classes) {
    const c = classOn(slot, day);
    if (!c || (c.courseId && hidden(c.courseId))) continue;
    const [h, m] = c.start.split(":").map(Number);
    rows.push({ key: `c:${c.id}`, time: c.cancelled ? c.start : `${c.start}–${c.end}`, sort: h * 60 + m, off: c.cancelled, icon: c.kind === "tutorial" ? "pencil" : c.kind === "lab" ? "flask" : "mic", title: c.courseId ? names.get(c.courseId) ?? c.title : c.title, sub: [c.cancelled ? t("cal.cancelled") : c.change && t(`cal.change.${c.change.what}`), t(`cal.kinds.${c.kind}`), c.location].filter(Boolean).join(" · "), href: "#/calendar", courseId: c.courseId, ...(c.cancelled ? {} : { start: h * 60 + m, end: toMin(c.end) }) });
  }
  for (const i of due) {
    const d = new Date(i.due * 1000);
    if (startOfDay(d).getTime() !== startOfDay(day).getTime()) continue;
    const allDay = !!i.personal?.allDay;
    const time = allDay ? t("pitem.allDay") : i.personal?.end ? `${fmtTime(i.due, lang)}–${fmtTime(i.personal.end, lang)}` : i.personal && i.personal.kind !== "homework" ? fmtTime(i.due, lang) : `${t("brief.until")} ${fmtTime(i.due, lang)}`;
    rows.push({ key: i.id, time, sort: allDay ? -1 : d.getHours() * 60 + d.getMinutes(), icon: i.personal ? KIND_ICON[i.personal.kind] : MODULE_ICON[i.kind] ?? "pin", title: i.name, sub: i.courseName, href: i.url, courseId: i.courseId, start: allDay ? undefined : d.getHours() * 60 + d.getMinutes(), end: i.personal?.end ? toMin(hm(new Date(i.personal.end * 1000))) : undefined, personal: i.personal && { id: i.personal.id, done: i.personal.done } });
  }
  return rows.sort((a, b) => a.sort - b.sort);
}

/** When the next days are nearly empty, the agenda shows what's coming later instead (not done, not submitted). */
export function lookahead(due: DueItem[], fromSec: number, n = 6): DueItem[] {
  return due.filter((d) => d.due >= fromSec && !d.personal?.done)
    .sort((x, y) => x.due - y.due).slice(0, n);
}

/** "in 10 days", "in 2 weeks", "next month": how far off a later item is. */
export function countdown(dueSec: number, nowMs: number, lang: string): string {
  const days = Math.round((startOfDay(new Date(dueSec * 1000)).getTime() - startOfDay(new Date(nowMs)).getTime()) / 86_400_000);
  const rtf = new Intl.RelativeTimeFormat(lang === "he" ? "he" : "en", { numeric: "auto" });
  if (days < 14) return rtf.format(days, "day");
  if (days < 56) return rtf.format(Math.round(days / 7), "week");
  return rtf.format(Math.round(days / 30), "month");
}

/** The whole day on one line: every class in its course color, and the "now" beam moving across. */
function DayTrack({ rows, now, course }: { rows: AgendaRow[]; now: number; course: (id?: string) => Course | undefined }) {
  const timed = rows.filter((r) => r.start != null);
  const from = Math.min(480, ...timed.map((r) => Math.floor(r.start! / 60) * 60)), to = Math.max(1200, ...timed.map((r) => Math.ceil((r.end ?? r.start! + 30) / 60) * 60));
  const at = (m: number) => `${(((m - from) / (to - from)) * 100).toFixed(2)}%`;
  const hours = Array.from({ length: Math.floor((to - from) / 60) + 1 }, (_, n) => from + n * 60).filter((_, n, all) => n % Math.ceil(all.length / 6) === 0);
  return (
    <div className="track no-print" aria-hidden>
      {hours.map((h) => <span key={h} className="track-h" style={{ insetInlineStart: at(h) }}><bdi>{h / 60}</bdi></span>)}
      {timed.map((r) => <i key={r.key} title={r.title} className="track-b" data-past={(r.end ?? r.start!) <= now || undefined} style={{ ...varsOf(course(r.courseId), r.personal ? "amber" : "slate"), insetInlineStart: at(r.start!), width: `calc(${at(from + (r.end ? r.end - r.start! : 0))} - 2px)` }} />)}
      {now >= from && now <= to && <b className="track-now" style={{ insetInlineStart: at(now) }} />}
    </div>
  );
}

export function AgendaWidget({ onAdd, sees }: { sees: Lens["sees"]; onAdd: (d: PersonalDraft) => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const stamp = useDueStamp();
  const prefs = useCoursePrefs();
  const loaded = useLiveQuery(() => db.classes.toArray(), []), classes = loaded ?? [];
  const listed = useLiveQuery(() => db.courses.toArray(), []), courses = listed ?? [];
  const [read, setDue] = useState<DueItem[] | null>(null), due = read ?? NO_DUE;
  const [after, setLater] = useState<DueItem[] | null>(null), later = after ?? NO_DUE;
  useHold(!loaded || !listed || !read || !after);
  useEffect(() => {
    const from = Math.floor(startOfDay().getTime() / 1000), third = daysOn(startOfDay(), 2).getTime() / 1000;
    void dueBetween(from, third - 1, true).then(setDue);
    void dueBetween(third, from + 120 * DAY).then((l) => setLater(lookahead(l, third)));
  }, [stamp]);
  const names = useMemo(() => new Map(courses.map((c: Course) => [c.id, courseName(c, prefs)])), [courses, prefs]);
  const today = startOfDay();
  const tomorrow = daysOn(today, 1);
  const dayName = (d: Date) => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "long", day: "numeric", month: "numeric" }).format(d);
  const hidden = (id: string) => isHidden(id, prefs) || !sees(id);

  const mine = due.filter((d) => sees(d.courseId));
  const todayRows = agendaRows(today, classes, mine, names, hidden, lang, t);
  const tomorrowRows = agendaRows(tomorrow, classes, mine, names, hidden, lang, t);
  const quiet = todayRows.length + tomorrowRows.length < 3;
  const laterShown = quiet ? later.filter((d) => !hidden(d.courseId)) : [];
  const fmtDay = (sec: number) => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "short", day: "numeric", month: "numeric" }).format(sec * 1000);

  // The clock moves the "now" line once a minute.
  const [nowMin, setNowMin] = useState(() => toMin(hm(new Date())));
  useEffect(() => { const id = setInterval(() => setNowMin(toMin(hm(new Date()))), 30_000); return () => clearInterval(id); }, []);
  const byId = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const timed = todayRows.filter((r) => r.start != null).length;
  const nowLine = (
    <li key="now" className="flex items-center gap-1" aria-label={t("brief.now", { time: clock(nowMin) })}>
      <span className="now-pill"><bdi>{clock(nowMin)}</bdi></span>
      <span aria-hidden className="now-line" />
    </li>
  );
  // A phone starts with what is still ahead; the whole day and tomorrow open with one tap.
  const phone = useNarrow(640), [opened, setWhole] = useState(false), whole = opened || !phone; // follows the width: a split pane or a turned phone starts narrow
  const long = todayRows.length + tomorrowRows.length > 4, ahead = todayRows.filter((r) => !r.personal?.done && (r.end ?? r.start ?? 1e4) > nowMin).slice(0, 3);
  const short = long && !whole && ahead.length > 0, rows = short ? ahead : todayRows;
  // The line sits before the first item that hasn't started yet.
  const lineAt = timed ? (() => { const n = rows.findIndex((r) => r.start != null && r.start > nowMin); return n < 0 ? rows.length : n; })() : -1;
  const block = (r: AgendaRow) => {
    const c = r.courseId ? byId.get(r.courseId) : undefined, open = r.end != null && r.start != null;
    const live = open && r.start! <= nowMin && nowMin < r.end!, past = !live && (r.end ?? r.start ?? 1e4) <= nowMin;
    const range = open ? `${clock(r.start!)}–${clock(r.end!)}` : "";
    return (
      <li key={r.key} className="flex items-center gap-2" style={varsOf(c, r.personal ? "amber" : "slate")}>
        <span className="w-9 shrink-0 text-xs tabular-nums text-slate-500"><bdi>{r.start != null ? clock(r.start) : r.time}</bdi></span>
        <div data-live={live || undefined} className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-1.5 ${live ? "live" : ""}`} style={{ background: open || r.personal ? "var(--course-bg)" : undefined }}>
          <Stripe dim={past} />
          {r.personal && <input type="checkbox" checked={r.personal.done} onChange={(e) => { const on = e.target.checked; if (!on) void setDone(r.personal!.id, false); else { celebrateAt(e.target); void complete(r.personal!.id).then((run) => toast(t("brief.taskDone"), 5000, { label: t("dnd.undo"), run })); } }}
            aria-label={`${t("pitem.done")}: ${r.title}`} className="tick" />}
          <a href={r.href} className="min-w-0 flex-1">
            <span className={`block truncate text-sm font-semibold ${past || r.personal?.done ? "text-slate-600" : "text-slate-900"} ${r.personal?.done || r.off ? "line-through" : ""}`} title={r.title}>{r.title}</span>
            <span className="block truncate text-xs" style={{ color: "var(--course-text)" }}>{range && <span className="sm:hidden xl:inline"><bdi dir="ltr">{range}</bdi>{r.sub && " · "}</span>}{!open && !r.personal && !r.off && <>{r.time} · </>}{r.sub}</span>
          </a>
          {range ? <bdi className="hidden shrink-0 text-xs font-medium tabular-nums sm:block xl:hidden" style={{ color: "var(--course-text)" }}>{range}</bdi> : !r.personal && <AppIcon n={r.icon} className="text-[var(--course-text)]" />}
        </div>
      </li>
    );
  };
  const small = (key: string, when: string, title: string, sub: string, href: string, c?: Course, end?: ReactNode) => (
    <li key={key} style={varsOf(c)}>
      <a href={href} className="row -mx-2 flex items-center gap-2.5 px-2 py-1.5 text-sm">
        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: "var(--course-accent)" }} />
        <span className="min-w-0 flex-1 truncate text-slate-800">{title}{sub && <span className="ms-1.5 text-xs text-slate-500">· {sub}</span>}</span>
        {end}
        <bdi className="shrink-0 text-xs tabular-nums text-slate-500">{when}</bdi>
      </a>
    </li>
  );
  const h3 = "mb-1 flex items-baseline gap-2 text-xs font-semibold text-slate-500";

  return (
    <Widget tour="agenda" icon="calendar" tone="violet" title={t("brief.agenda")}
      sub={<>{dayName(today)}{todayRows.length > 0 && <> · {t("brief.planned", { count: todayRows.length })}</>}</>}
      action={<span className="flex shrink-0 items-center gap-2">
        <button type="button" onClick={() => onAdd(newDraft(new Date(), undefined, "task"))} title={t("brief.add")} className={linkCls}><AppIcon n="plus" /> <span className="xl:sr-only">{t("brief.add")}</span></button>
      </span>}>
      {!read || !loaded ? <div className="space-y-2" aria-hidden>{[0, 1, 2].map((n) => <div key={n} className="h-10 animate-pulse rounded-xl bg-slate-100" />)}</div> : <div className="space-y-3">
        {!short && timed > 1 && <DayTrack rows={todayRows} now={nowMin} course={(id) => (id ? byId.get(id) : undefined)} />}
        {!todayRows.length ? <p className="py-2 text-sm text-slate-500"><AppIcon n="leaf" /> {t("brief.freeDay")}</p> : (
          <ul className="space-y-1.5">{rows.flatMap((r, n) => (n === lineAt ? [nowLine, block(r)] : [block(r)]))}{lineAt === rows.length && nowLine}</ul>
        )}
        {!short && <div>
          <h3 className={h3}>{t("brief.tomorrow")}<span className="font-normal">{dayName(tomorrow)}</span></h3>
          {!tomorrowRows.length ? <p className="px-1 text-sm text-slate-500">{t("brief.freeDay")}</p>
            : <ul className="rows">{tomorrowRows.map((r) => small(r.key, r.time, r.title, r.sub, r.href, r.courseId ? byId.get(r.courseId) : undefined))}</ul>}
        </div>}
        {!short && laterShown.length > 0 && (
          <div>
            <h3 className={h3}>{t("brief.next")}</h3>
            <ul className="rows">{laterShown.map((d) => small(d.id, fmtDay(d.due), d.name, names.get(d.courseId) ?? d.courseName, d.url, byId.get(d.courseId),
              <span className="pill-quiet shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium">{countdown(d.due, Date.now(), lang)}</span>))}</ul>
          </div>
        )}
        {quiet && !todayRows.length && !tomorrowRows.length && !laterShown.length && (
          <button type="button" onClick={() => onAdd(newDraft(new Date(), undefined, "task"))} className="act w-full rounded-xl border border-dashed border-slate-300 py-3"><AppIcon n="plus" /> {t("brief.addFirst")}</button>
        )}
      </div>}
      <div className="mt-auto flex items-center justify-between gap-3 pt-2">
        <a href="#/calendar" className="act">{t("brief.fullCalendar")}</a>
        {long && ahead.length > 0 && <button type="button" data-whole-day aria-expanded={!short} onClick={() => setWhole(!opened)} className="act sm:hidden">{t(short ? "brief.wholeDay" : "brief.lessDay")}</button>}
      </div>
    </Widget>
  );
}
