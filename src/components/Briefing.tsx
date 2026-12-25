/**
 * "My day": the home dashboard.
 * Four calm cards instead of counters: today on a time axis, what still needs submitting,
 * the latest course messages, grades with study hours; then the courses, each in its own color.
 * Loaded lazily so the first screen stays light.
 */
import "./now.css";
import "./briefing.css";
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { classInWeek, db, getKV, setKV, type Account, type ClassSlot, type Course, type Grade } from "../db/db";
import { courseName, isHidden, setHidden, useCoursePrefs } from "../courses/prefs";
import { dueBetween, KEEP_OLD, OVERRIDES_KEY, timeLeftText, type DueItem } from "../reminders";
import { isDone } from "../moodle/submission";
import { accountLabel } from "../moodle/institutions";
import { decodeEntities } from "../util/text";
import { courseLook, MODULE_ICON } from "./look";
import { useRecentDiscussions } from "./Announcements";
import { htmlText } from "./SafeHtml";
import { complete, KIND_ICON, newDraft, setDone, type PersonalDraft } from "../planner/personal";
import { pct } from "../grades/calc";
import { celebrateAt, toast } from "./fx";
import { ExtendDeadline } from "./Reminders";
import { QuotaPills } from "./Quota";
import Changes from "./Changes";
import { SemesterFolds } from "./SemesterFolds";
import { AppIcon, IconBadge } from "./ui/AppIcons";
import { Duo } from "./ui/Duo";
import { ld, toneVars, type Tone } from "./ui/palette";
import { averageChange, averageOf, gradeRows, type ManualCourse } from "../grades/overview";
import { ALL, inDegree } from "../grades/degrees";
import type { useLens } from "../grades/degreeStore";
import type { CourseMeta } from "../grades/calc";
import { useAllQuotaRules } from "./useQuota";
import { dayKey } from "../planner/focus";

const HoursWidget = lazy(() => import("./HoursWidget"));
const PersonalItemDialog = lazy(() => import("./PersonalItemDialog"));

const DAY = 86400;
const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const fmtTime = (sec: number, lang: string) => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit" }).format(sec * 1000);

/** Whole calendar days from today to the deadline: 0 today, 1 tomorrow. */
export function daysUntil(dueSec: number, now = new Date()): number {
  return Math.round((startOfDay(new Date(dueSec * 1000)).getTime() - startOfDay(now).getTime()) / (DAY * 1000));
}

/** Soft urgency pill: rose for today, amber for the next three days, quiet after that. */
export function urgency(dueSec: number, now = new Date()): { key: "today" | "tomorrow" | "days"; days: number; tone: string } {
  const days = daysUntil(dueSec, now);
  const tone = days <= 0 ? "pill-urgent" : days <= 3 ? "pill-warn" : "pill-quiet";
  return { key: days <= 0 ? "today" : days === 1 ? "tomorrow" : "days", days, tone };
}

function Widget({ icon, tone, title, sub, action, children, className = "", tour }: { icon: string; tone: Tone; title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; tour?: string }) {
  return (
    <section data-tour={tour} className={`card flex min-w-0 flex-col rounded-2xl bg-white p-3.5 shadow-sm sm:p-4 ${className}`}>
      <div className="mb-2.5 flex items-center gap-2.5">
        <IconBadge n={icon} tone={tone} size={30} />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold leading-tight text-slate-900">{title}</h2>
          {sub && <p className="truncate text-xs text-slate-500">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Rows inside a card are separated by hairlines (.rows in index.css), never boxed. */
const ROW = "row -mx-2 px-2";
const Stripe = ({ dim }: { dim?: boolean }) => <span aria-hidden className={`h-8 w-1 shrink-0 rounded-full ${dim ? "opacity-40" : ""}`} style={{ background: "var(--course-accent)" }} />;
/** The course's colors as CSS variables; neutral for items without a course. */
const varsOf = (c: Course | undefined, tone: Tone = "slate") => (c ? courseLook(c).vars : toneVars(tone));
const useCourseMap = () => { const list = useLiveQuery(() => db.courses.toArray(), []); return useMemo(() => new Map((list ?? []).map((c) => [c.id, c])), [list]); };
const codeOf = (c: Course | undefined) => c?.courseCode || (c && !c.id.startsWith("local:") ? c.shortname : "");

function Empty({ icon, text, children, mood }: { icon: string; text: string; children?: ReactNode; mood?: "celebrate" | "welcome" }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-4 text-center">
      {mood ? <Duo mood={mood} size={52} /> : <IconBadge n={icon} tone="mint" size={32} />}
      <p className="max-w-xs text-sm text-slate-500">{text}</p>
      {children}
    </div>
  );
}

const linkCls = "shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600 transition hover:bg-brand-50 hover:text-brand-700";

/** The re-read key: changes whenever Moodle data, personal items or extensions change. */
function useDueStamp() {
  return useLiveQuery(async () => {
    const [d, a, p, cs, o, k] = await Promise.all([db.deadlines.count(), db.assignments.count(), db.plannerItems.toArray(), db.courses.toArray(), getKV(OVERRIDES_KEY, {}), getKV(KEEP_OLD, [])]);
    return `${d}:${a}:${p.map((x) => x.updatedAt).join()}:${cs.map((c) => c.lastSync).join()}:${JSON.stringify([o, k])}`;
  }, []);
}

type Lens = ReturnType<typeof useLens>;

const NO_DUE: DueItem[] = [];
function DeadlinesWidget({ lens }: { lens: Lens }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const stamp = useDueStamp();
  const prefs = useCoursePrefs();
  const [loaded, setItems] = useState<DueItem[] | null>(null), found = loaded ?? NO_DUE;
  const { sees } = lens, items = found.filter((i) => sees(i.courseId));
  const [showDone, setShowDone] = useState(false);
  const [extending, setExtending] = useState<string | null>(null);
  useEffect(() => {
    const from = Math.floor(Date.now() / 1000);
    let live = true;
    void dueBetween(from, from + 21 * DAY).then((all) => live && setItems(all.filter((i) => i.personal?.kind !== "meeting" && i.personal?.kind !== "task")));
    return () => { live = false; };
  }, [stamp]);
  const courses = useCourseMap();
  // Only institutions with a course in the chosen degree.
  const accounts = (useLiveQuery(() => db.accounts.toArray(), []) ?? []).filter((a) => lens.all || [...courses.values()].some((c) => c.accountId === a.id && sees(c.id)));
  const filter = useLiveQuery(() => getKV<string>("dash.upcomingFilter", "all"), []) ?? "all";
  const active = filter !== "all" && accounts.some((a) => a.id === filter) ? filter : "all";
  const shown = active === "all" ? items : items.filter((i) => i.courseId.startsWith(`${active}:`));
  // Recently submitted: peace of mind, folded away by default.
  const submitted = useLiveQuery(async () => {
    const now = Date.now() / 1000;
    const list = await db.assignments.where("duedate").between(now - 14 * DAY, now + 60 * DAY, true, true).toArray();
    const courses = new Map((await db.courses.toArray()).map((c) => [c.id, c]));
    return list.filter((a) => isDone(a.submissionStatus) && !isHidden(a.courseId, prefs) && courses.get(a.courseId)?.role !== "staff" && sees(a.courseId))
      .sort((a, b) => b.duedate - a.duedate).map((a) => ({ ...a, course: courseName(courses.get(a.courseId)) }));
  }, [prefs, sees]) ?? [];
  const nowSec = Date.now() / 1000;
  // "2 of 5 done this week": what is due in the next seven days, submitted or not.
  const week = nowSec + 7 * DAY;
  const here = active === "all" ? submitted : submitted.filter((a) => a.courseId.startsWith(`${active}:`));
  const doneWeek = here.filter((a) => a.duedate > nowSec && a.duedate < week).length + shown.filter((i) => i.due < week && i.personal?.done).length;
  const openWeek = shown.filter((i) => i.due < week && !i.personal?.done).length;
  const elsewhere = found.filter((i) => !sees(i.courseId) && i.due < week && !i.personal?.done).length;
  // The latest finished work stays in the list for a moment, crossed out; the rest is folded below.
  const fresh = here.filter((a) => a.duedate > nowSec - 2 * DAY).slice(-2);
  const older = submitted.filter((a) => !fresh.includes(a)).slice(0, 6);

  return (
    <Widget tour="deadlines" icon="clipboard" tone="amber" title={t("brief.deadlines")}
      sub={doneWeek + openWeek > 0 ? t("brief.weekDone", { done: doneWeek, count: doneWeek + openWeek }) : undefined}
      action={<a href="#/calendar" className={linkCls}>{t("brief.toCalendar")}</a>}>
      {accounts.length > 1 && (
        <div className="-mt-1 mb-3 flex flex-wrap gap-1.5" role="group" aria-label={t("remind.filterLabel")}>
          {[{ id: "all", label: t("remind.allInstitutions") }, ...accounts.map((a: Account) => ({ id: a.id, label: accountLabel(a, lang) }))].map((o) => (
            <button key={o.id} onClick={() => setKV("dash.upcomingFilter", o.id)} aria-pressed={active === o.id}
              className={`rounded-full px-2.5 py-1 text-xs transition ${active === o.id ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{o.label}</button>
          ))}
        </div>
      )}
      {!loaded ? <div aria-hidden className="animate-pulse space-y-3 py-2">{[0, 1, 2].map((n) => <div key={n} className="h-11 rounded-xl bg-slate-100" />)}</div> : !openWeek && (doneWeek > 0 || !shown.length) && <Empty icon="leaf" mood={doneWeek > 0 ? "celebrate" : undefined} text={t(doneWeek > 0 ? "brief.weekClear" : "brief.noDeadlines")} />}
      {shown.length + fresh.length > 0 && (
        <ul className="rows">
          {shown.slice(0, 5).map((i) => {
            const u = urgency(i.due), c = courses.get(i.courseId);
            return (
              <li key={i.id} style={varsOf(c)} className={`${ROW} group/due flex flex-wrap items-center gap-2.5 py-2`}>
                <Stripe />
                {i.personal ? (
                  <input type="checkbox" checked={i.personal.done} onChange={(e) => { const on = e.target.checked; if (!on) void setDone(i.personal!.id, false); else { celebrateAt(e.target); void complete(i.personal!.id).then((run) => toast(t("brief.taskDone"), 5000, { label: t("dnd.undo"), run })); } }}
                    aria-label={`${t("pitem.done")}: ${i.name}`} className="tick" />
                ) : <span aria-hidden className="tick" />}
                <a href={i.url} className="min-w-0 flex-1">
                  <span className={`line-clamp-2 text-sm font-medium leading-snug ${i.personal?.done ? "text-slate-600 line-through" : "text-slate-800"}`} title={i.name}>{i.name}</span>
                  <span className="block truncate text-xs text-slate-500">{i.courseName || t("pitem.general")} · <bdi>{fmtTime(i.due, lang)}</bdi>
                    </span>
                  {i.overrideReason && <span className="mt-1 inline-block whitespace-nowrap rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">{t(`extend.tag.${i.overrideReason}`)}</span>}
                </a>
                {!i.personal && (
                  <button type="button" onClick={() => setExtending(extending === i.id ? null : i.id)} aria-expanded={extending === i.id}
                    title={t("extend.button")} aria-label={t("extend.button")}
                    className={`-me-1 max-sm:hidden shrink-0 rounded-lg p-1.5 text-xs transition hover:bg-violet-50 focus:opacity-100 sm:group-hover/due:opacity-100 ${i.overrideReason || extending === i.id ? "text-violet-700" : "text-slate-400 sm:opacity-0"}`}><AppIcon n="hourglass" /></button>
                )}
                {(() => {
                  const pill = <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${u.tone}`} title={timeLeftText(i.due - nowSec, lang)}>{u.key === "days" ? t("brief.inDays", { count: u.days }) : t(`brief.${u.key}`)}</span>;
                  // On a phone the time left is also the way to set a personal extension.
                  return i.personal ? pill : <><span className="max-sm:hidden">{pill}</span><button type="button" onClick={() => setExtending(extending === i.id ? null : i.id)} aria-expanded={extending === i.id} title={t("extend.button")} className="-my-2 flex min-h-11 shrink-0 items-center sm:hidden">{pill}<span className="sr-only"> · {t("extend.button")}</span></button></>;
                })()}
                {extending === i.id && <div className="basis-full"><ExtendDeadline item={i} onClose={() => setExtending(null)} /></div>}
              </li>
            );
          })}
          {fresh.map((a) => (
            <li key={a.id} style={varsOf(courses.get(a.courseId))} className={`${ROW} flex items-center gap-2.5 py-2`}>
              <Stripe />
              <span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-600 text-[9px] text-white"><AppIcon n="check" className="[stroke-width:3.5]" /></span>
              <a href={`#/course/${encodeURIComponent(a.courseId)}?tab=assignments`} className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium leading-snug text-slate-500 line-through">{decodeEntities(a.name)}</span>
                <span className="block truncate text-xs text-slate-500">{a.course}</span>
              </a>
              <span className="pill-ok shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium">{t("assign.statusName.submitted")}</span>
            </li>
          ))}
        </ul>
      )}
      {shown.length > 5 && <a href="#/calendar" className="mt-2 text-xs text-slate-500 hover:text-brand-700">{t("brief.more", { count: shown.length - 5 })}</a>}
      {elsewhere > 0 && <button type="button" data-other-degrees onClick={() => void lens.setView(ALL)} className="mt-2 self-start text-start text-xs font-medium text-brand-700 hover:underline"><AppIcon n="cap" /> {t("degrees.elsewhere", { count: elsewhere })}</button>}
      {older.length > 0 && (
        <div className="mt-auto pt-3">
          <button type="button" onClick={() => setShowDone(!showDone)} aria-expanded={showDone} className="flex w-full items-center gap-2 text-start text-xs font-medium text-slate-500 hover:text-slate-900">
            <span aria-hidden className={`inline-block transition ${showDone ? "" : "ltr:-rotate-90 rtl:rotate-90"}`}><AppIcon n="chevron" /></span>
            {t("brief.submitted", { count: older.length })}
          </button>
          {showDone && (
            <ul className="mt-2 space-y-1">
              {older.map((a) => (
                <li key={a.id}><a href={`#/course/${encodeURIComponent(a.courseId)}?tab=assignments`} className="flex items-center gap-2 rounded-lg px-1 py-1 text-xs text-slate-600 hover:bg-slate-50">
                  <span className="pill-ok shrink-0 rounded-full border px-1.5 font-medium"><AppIcon n="check" /> {t("assign.statusName.submitted")}</span>
                  <span className="min-w-0 flex-1 truncate">{decodeEntities(a.name)}</span>
                  <span className="shrink-0 truncate text-slate-400">{a.course}</span>
                </a></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Widget>
  );
}

interface AgendaRow { key: string; time: string; sort: number; icon: string; title: string; sub: string; href: string; courseId?: string; start?: number; end?: number; personal?: { id: string; done: boolean } }

const toMin = (x: string) => { const [h, m] = x.split(":").map(Number); return h * 60 + m; };
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export function agendaRows(day: Date, classes: ClassSlot[], due: DueItem[], names: Map<string, string>, hidden: (id: string) => boolean, lang: string, t: (k: string) => string): AgendaRow[] {
  const rows: AgendaRow[] = [];
  for (const c of classes) {
    if (c.deleted || c.day !== day.getDay() || !classInWeek(c, day) || (c.courseId && hidden(c.courseId))) continue;
    const [h, m] = c.start.split(":").map(Number);
    rows.push({ key: `c:${c.id}`, time: `${c.start}–${c.end}`, sort: h * 60 + m, icon: c.kind === "tutorial" ? "pencil" : c.kind === "lab" ? "flask" : "mic", title: c.courseId ? names.get(c.courseId) ?? c.title : c.title, sub: [t(`cal.kinds.${c.kind}`), c.location].filter(Boolean).join(" · "), href: "#/calendar", courseId: c.courseId, start: h * 60 + m, end: toMin(c.end) });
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

function AgendaWidget({ onAdd, sees }: { sees: Lens["sees"]; onAdd: (d: PersonalDraft) => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const stamp = useDueStamp();
  const prefs = useCoursePrefs();
  const classes = useLiveQuery(() => db.classes.toArray(), []) ?? [];
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const [due, setDue] = useState<DueItem[]>([]);
  const [later, setLater] = useState<DueItem[]>([]);
  useEffect(() => {
    const from = Math.floor(startOfDay().getTime() / 1000);
    void dueBetween(from, from + 2 * DAY - 1, true).then(setDue);
    void dueBetween(from + 2 * DAY, from + 120 * DAY).then((l) => setLater(lookahead(l, from + 2 * DAY)));
  }, [stamp]);
  const names = useMemo(() => new Map(courses.map((c: Course) => [c.id, courseName(c, prefs)])), [courses, prefs]);
  const today = startOfDay();
  const tomorrow = new Date(today.getTime() + DAY * 1000);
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
  const [whole, setWhole] = useState(() => !matchMedia("(max-width: 639px)").matches);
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
            <span className={`block truncate text-sm font-semibold ${past || r.personal?.done ? "text-slate-600" : "text-slate-900"} ${r.personal?.done ? "line-through" : ""}`} title={r.title}>{r.title}</span>
            <span className="block truncate text-xs" style={{ color: "var(--course-text)" }}>{range && <span className="sm:hidden xl:inline"><bdi dir="ltr">{range}</bdi>{r.sub && " · "}</span>}{!open && !r.personal && <>{r.time} · </>}{r.sub}</span>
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
        {timed > 0 && <span aria-hidden className="flex items-center lg:hidden gap-1.5 rounded-full px-2 py-1 text-xs font-medium tabular-nums text-[var(--now-ink)] sm:px-3" style={{ background: ld("#e6f1ff", "#38bdf824") }}><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" /><span className="sm:hidden">{clock(nowMin)}</span><span className="max-sm:hidden">{t("brief.now", { time: clock(nowMin) })}</span></span>}
        <button type="button" onClick={() => onAdd(newDraft(new Date(), undefined, "task"))} title={t("brief.add")} className={linkCls}><AppIcon n="plus" /> <span className="xl:sr-only">{t("brief.add")}</span></button>
      </span>}>
      <div className="space-y-3">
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
          <button type="button" onClick={() => onAdd(newDraft(new Date(), undefined, "task"))} className="w-full rounded-xl border border-dashed border-slate-300 py-3 text-sm font-medium text-brand-700 hover:bg-brand-50"><AppIcon n="plus" /> {t("brief.addFirst")}</button>
        )}
      </div>
      <div className="mt-auto flex items-center justify-between gap-3 pt-2 text-xs font-medium text-brand-700">
        <a href="#/calendar" className="hover:underline">{t("brief.fullCalendar")}</a>
        {long && ahead.length > 0 && <button type="button" data-whole-day aria-expanded={!short} onClick={() => setWhole(!whole)} className="hover:underline sm:hidden">{t(short ? "brief.wholeDay" : "brief.lessDay")}</button>}
      </div>
    </Widget>
  );
}

const ago = (sec: number, lang: string) => {
  const d = Date.now() / 1000 - sec;
  const rtf = new Intl.RelativeTimeFormat(lang === "he" ? "he" : "en", { numeric: "auto" });
  if (d < 3600) return rtf.format(-Math.max(1, Math.round(d / 60)), "minute");
  if (d < DAY) return rtf.format(-Math.round(d / 3600), "hour");
  if (d < 7 * DAY) return rtf.format(-Math.round(d / DAY), "day");
  return new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short" }).format(sec * 1000);
};

const DISMISSED = "dash.dismissedMessages";

/** Messages put away from the dashboard (only there: the course and Moodle still show them). */
export function splitDismissed<T extends { id: string }>(list: T[], dismissed: string[], limit: number) {
  const set = new Set(dismissed);
  return { shown: list.filter((d) => !set.has(d.id)).slice(0, limit), put: list.filter((d) => set.has(d.id)) };
}

function MessagesWidget({ sees }: { sees: Lens["sees"] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const prefs = useCoursePrefs();
  const all = useRecentDiscussions(40, sees);
  const dismissed = useLiveQuery(() => getKV<string[]>(DISMISSED, []), []) ?? [];
  const [showRead, setShowRead] = useState(false);
  const { shown, put } = splitDismissed(all ?? [], dismissed, 3);
  const recent = showRead ? [...shown, ...put.slice(0, 10)] : shown;
  // Keep the list short: the newest 300 are enough.
  const save = (ids: string[]) => void setKV(DISMISSED, [...new Set(ids)].slice(-300));
  const dismiss = (id: string) => { save([...dismissed, id]); toast(t("brief.dismissed"), 3500, { label: t("dnd.undo"), run: () => save(dismissed.filter((x) => x !== id)) }); };
  const courses = useCourseMap();
  return (
    <Widget tour="messages" icon="chat" tone="violet" title={t("brief.messages")} action={<a href="#/messages" className={linkCls}>{t("brief.allMessages")}</a>}>
      {!recent.length ? <Empty icon={all?.length ? "checkCircle" : "mail"} text={all?.length ? t("brief.allRead") : t("brief.noMessages")} /> : (
        <ul className="rows">
          {recent.map((d) => (
            <li key={d.id} style={varsOf(courses.get(d.courseId))} className={`${ROW} group/msg relative ${dismissed.includes(d.id) ? "opacity-60" : ""}`}>
              {!dismissed.includes(d.id) && (
                <button type="button" onClick={() => dismiss(d.id)} title={t("brief.markRead")} aria-label={`${t("brief.markRead")}: ${decodeEntities(d.subject)}`}
                  className="absolute bottom-1 end-1 z-10 flex h-8 w-8 items-center justify-center rounded-lg text-sm text-slate-400 transition hover:bg-emerald-50 hover:text-slate-900 focus:opacity-100 sm:opacity-0 sm:group-hover/msg:opacity-100"><AppIcon n="check" /></button>
              )}
              <a href={`#/course/${encodeURIComponent(d.courseId)}?tab=forums&d=${encodeURIComponent(d.id)}`} onClick={() => { if (!dismissed.includes(d.id)) save([...dismissed, d.id]); }} className="block py-2">
                <span className="flex items-center gap-2 text-xs">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${d.read ? "opacity-40" : ""}`} style={{ background: "var(--course-accent)" }} />
                  <span className="min-w-0 flex-1 truncate font-medium" style={{ color: "var(--course-text)" }}>{d.author && <>{decodeEntities(d.author)} · </>}{courseName(courses.get(d.courseId), prefs)}</span>
                  <span className="shrink-0 text-slate-500">{ago(d.modified, lang)}</span>
                </span>
                <span className={`block truncate text-sm ${d.read ? "text-slate-700" : "font-semibold text-slate-900"}`}>{d.kind === "announcement" && <AppIcon n="pin" className="me-1 text-slate-400" />}{decodeEntities(d.subject)}</span>
                <span className="line-clamp-1 pe-7 text-xs text-slate-500">{htmlText(d.message).slice(0, 220)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {(shown.length > 0 || put.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {shown.length > 1 && <button type="button" onClick={() => { const ids = shown.map((d) => d.id); save([...dismissed, ...ids]); toast(t("brief.dismissedAll"), 3500, { label: t("dnd.undo"), run: () => save(dismissed) }); }} className="font-medium text-slate-500 hover:text-brand-700"><AppIcon n="check" /> {t("brief.markAllRead")}</button>}
          {put.length > 0 && <button type="button" onClick={() => setShowRead(!showRead)} aria-pressed={showRead} className="font-medium text-slate-500 hover:text-brand-700">{showRead ? t("brief.hideRead") : t("brief.showRead", { count: put.length })}</button>}
        </div>
      )}
    </Widget>
  );
}

/** The weighted average as a ring in the spectrum colors; it fills once. */
function Ring({ value, blur }: { value: number | null; blur: string }) {
  const R = 40, C = 2 * Math.PI * R;
  return (
    <div className="gpa relative mx-auto h-24 w-24">
      <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90" aria-hidden>
        <defs><linearGradient id="gpa" x1="1" y1="0" x2="0" y2="1"><stop stopColor="#f5b82e" /><stop offset=".5" style={{ stopColor: ld("#0ea5e9", "#38bdf8") }} /><stop offset="1" style={{ stopColor: ld("#7c4df0", "#a78bfa") }} /></linearGradient></defs>
        <circle cx="48" cy="48" r={R} fill="none" strokeWidth="7" className="stroke-slate-200" />
        {value != null && <circle cx="48" cy="48" r={R} fill="none" stroke="url(#gpa)" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(C * Math.min(100, value)) / 100} ${C}`} className={`ring-in ${blur}`} />}
      </svg>
      <span className={`absolute inset-0 grid place-items-center font-display text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 ${blur}`}>{value == null ? "–" : value.toFixed(1)}</span>
    </div>
  );
}

/** Hours in the focus timer, last seven days, today last. */
function StudyBars() {
  const { t, i18n } = useTranslation();
  const days = useMemo(() => Array.from({ length: 7 }, (_, n) => new Date(startOfDay().getTime() - (6 - n) * DAY * 1000 + 12 * 3600_000)), []);
  const sessions = useLiveQuery(() => db.studySessions.where("start").above(days[0].getTime() - DAY * 500).toArray(), [days]) ?? [];
  const hours = days.map((d) => sessions.filter((x) => dayKey(x.start) === dayKey(d.getTime())).reduce((n, x) => n + x.minutes, 0) / 60);
  const total = hours.reduce((a, b) => a + b, 0), max = Math.max(1, ...hours);
  if (!total) return null;
  const day = (d: Date) => new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { weekday: "narrow" }).format(d);
  const n1 = (h: number) => (h ? h.toFixed(1).replace(/\.0$/, "") : "");
  return (
    <a href="#/focus" className="flex min-w-0 flex-col" aria-label={`${t("brief.studyHours")}: ${t("brief.hoursTotal", { n: n1(total) })}`}>
      <span className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 text-xs"><span className="font-medium text-slate-700">{t("brief.studyHours")}</span><span className="tabular-nums text-slate-500">{t("brief.hoursTotal", { n: n1(total) })}</span></span>
      <span aria-hidden className="flex h-24 flex-1 items-stretch justify-between gap-1.5 border-b border-slate-200 pt-1">
        {hours.map((h, n) => (
          <span key={n} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 text-[11px] tabular-nums text-slate-500">
            <span className={n === 6 ? "font-semibold text-slate-900" : ""}>{n1(h)}</span>
            <span className="w-full max-w-6 rounded-t-md bg-slate-200" style={{ background: h ? (n === 6 ? "linear-gradient(#fbbf24, #38bdf8)" : ld("#c9d8f3", "#2b4270")) : undefined, height: `max(3px, calc((100% - 1.4rem) * ${(h / max).toFixed(3)}))` }} />
          </span>
        ))}
      </span>
      <span aria-hidden className="mt-1 flex justify-between gap-1.5 text-[11px] text-slate-500">{days.map((d, n) => <span key={n} className={`flex-1 text-center ${n === 6 ? "font-bold text-slate-900" : ""}`}>{day(d)}</span>)}</span>
    </a>
  );
}

const NO_META = {}, NO_MANUAL: ManualCourse[] = [];
function GradesWidget({ lens }: { lens: Lens }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const rules = useAllQuotaRules();
  const hidden = useLiveQuery(() => getKV<boolean>("grades.hidden", false), []) ?? false;
  const blur = hidden ? "blur-sm select-none" : "";
  const raw = useLiveQuery(async () => {
    const [courses, grades, meta, manual, assignments] = await Promise.all([db.courses.filter((c) => c.role !== "staff").toArray(), db.grades.toArray(),
      getKV<Record<string, CourseMeta>>("grades.meta", NO_META), getKV<ManualCourse[]>("grades.manual", NO_MANUAL), db.assignments.where("duedate").between(1, Date.now() / 1000).toArray()]);
    return { courses, grades, meta, manual, assignments };
  }, []);
  // More than one degree: the one chosen for the page, and in "all" the one studied now. The tag switches to the next one.
  const { tracks, active } = lens;
  const [peek, setPeek] = useState("");
  const track = tracks.find((d) => d.id === (lens.all ? peek : lens.view)) ?? active, next = track && tracks[(tracks.indexOf(track) + 1) % tracks.length];
  const v = useMemo(() => {
    if (!raw) return null;
    const only = track ? inDegree(raw.courses, tracks, track.id) : raw.courses, manual = track ? inDegree(raw.manual, tracks, track.id) : raw.manual;
    const rows = gradeRows(only, raw.grades, raw.meta, rules), byId = new Map(only.map((c) => [c.id, c]));
    const known = raw.assignments.filter((a) => a.submissionStatus && byId.has(a.courseId));
    return {
      avg: averageOf(rows, manual), change: averageChange(rows, manual), byId,
      rate: known.length ? Math.round((known.filter((a) => isDone(a.submissionStatus)).length / known.length) * 100) : null,
      latest: raw.grades.filter((g) => (!track || byId.has(g.courseId)) && g.itemtype !== "course" && g.itemtype !== "category" && g.raw != null && !isHidden(g.courseId, prefs)).sort((a, b) => (b.graded ?? 0) - (a.graded ?? 0)).slice(0, 3),
    };
  }, [raw, rules, prefs, track, tracks]);
  const pill = (p: number) => p >= 85 ? "pill-ok" : p >= 60 ? "pill-info" : p >= 55 ? "pill-warn" : "pill-urgent";
  const change = v?.change != null && Math.abs(v.change) >= 0.05 ? v.change : null;
  const changePill = (cls: string) => change != null && <span className={`rounded-full px-3 py-1 text-xs font-medium ${change > 0 ? "pill-ok" : "pill-quiet"} ${blur} ${cls}`}><bdi dir="ltr">{change > 0 ? "+" : "−"}{Math.abs(change).toFixed(1)}</bdi> {t("brief.vsLast")}</span>;
  const stat = (n: ReactNode, label: string, dim = "") => <div className="min-w-0 flex-1 px-1"><div className={`font-semibold tabular-nums text-slate-900 ${dim}`}>{n}</div><div className="text-[11px] leading-tight text-slate-500">{label}</div></div>;
  return (
    <Widget icon="trend" tone="mint" title={t("brief.progress")}
      action={<span className="flex shrink-0 items-center gap-2">
        {changePill("hidden sm:block xl:hidden")}
        <a href="#/grades" className={linkCls}>{t("brief.allGrades")}</a>
      </span>}>
      {!v || (!v.latest.length && v.avg.average == null) ? <Empty icon="trend" text={t("brief.noGrades")} /> : (
        <>
          <div className="gpa-row">
            <div className="flex flex-col justify-center gap-1.5 text-center">
              <div><Ring value={v.avg.average} blur={blur} /><div className="mt-1 text-xs text-slate-500">{t("grades.weightedAvg")}</div>
                {track && next && <button type="button" data-dash-degree onClick={() => { if (lens.all) setPeek(next.id); else void lens.setView(next.id); }} title={t("degrees.next", { name: next.name })} aria-label={`${track.name}. ${t("degrees.next", { name: next.name })}`} className="mx-auto mt-1 inline-flex min-h-8 max-w-full items-center gap-1 rounded-full bg-violet-50 px-2.5 text-xs font-medium text-violet-800"><AppIcon n="cap" /> <span className="truncate">{track.name}</span> <AppIcon n="next" /></button>}{changePill("mx-auto w-fit sm:hidden xl:block")}</div>
              <div className="flex">
                {stat(v.avg.earnedCredits || "–", t("brief.credits"))}
                {v.rate != null && stat(`${v.rate}%`, t("brief.onTime"))}
              </div>
            </div>
            <StudyBars />
          </div>
          {v.latest.length > 0 && (
            <ul className="rows mt-2.5 border-t border-slate-100 pt-1">
              {v.latest.map((g: Grade) => {
                const p = pct(g), c = v.byId.get(g.courseId);
                return (
                  <li key={g.id} style={varsOf(c)}>
                    <a href={`#/course/${encodeURIComponent(g.courseId)}?tab=grades`} className="row -mx-2 flex items-center gap-2.5 px-2 py-1.5 text-sm">
                      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: "var(--course-accent)" }} />
                      <span className="min-w-0 flex-1 truncate text-slate-800">{decodeEntities(g.name)}<span className="ms-1.5 text-xs text-slate-500">· {courseName(c, prefs)}</span></span>
                      {g.isNew && <span className="pill-warn shrink-0 rounded-full px-2 text-[11px] font-semibold">{t("grades.new")}</span>}
                      <span className={`min-w-10 shrink-0 rounded-full px-2.5 py-0.5 text-center text-sm font-semibold tabular-nums ${p == null ? "pill-quiet" : pill(p)} ${blur}`}>{p == null ? "–" : Math.round(p)}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Widget>
  );
}

function CoursesStrip({ courses }: { courses: Course[] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const prefs = useCoursePrefs();
  const ids = courses.map((c) => c.id).join();
  const info = useLiveQuery(async () => {
    const [{ findRecordings }, slots, meta] = await Promise.all([import("../moodle/recordings"), db.classes.toArray(), getKV<Record<string, CourseMeta>>("grades.meta", NO_META)]);
    const out: Record<string, { recs: number; pct: number | null; done: number; all: number; credits?: number; next: string }> = {};
    const now = new Date(), nowMin = toMin(hm(now));
    for (const c of courses) {
      const [block, sections, work] = await Promise.all([getKV<{ links: unknown[]; hasBlock: boolean } | null>(`recBlocks.${c.id}`, null), db.sections.where("courseId").equals(c.id).toArray(), db.assignments.where("courseId").equals(c.id).toArray()]);
      const known = c.role === "staff" ? [] : work.filter((a) => a.submissionStatus), done = known.filter((a) => isDone(a.submissionStatus)).length;
      // the next class this week, today's if it hasn't started
      let next = "";
      for (let n = 0; n < 7 && !next; n++) {
        const day = new Date(startOfDay(now).getTime() + n * DAY * 1000 + 3 * 3600_000);
        const slot = slots.filter((x) => !x.deleted && x.courseId === c.id && x.day === day.getDay() && classInWeek(x, day) && (n > 0 || toMin(x.start) > nowMin)).sort((a, b) => toMin(a.start) - toMin(b.start))[0];
        if (slot) next = `${t(`cal.kinds.${slot.kind}`)} · ${n === 0 ? t("brief.today") : n === 1 ? t("brief.tomorrow") : new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "long" }).format(day)} ${slot.start}`;
      }
      out[c.id] = { recs: findRecordings(sections).length + (block?.links.length ?? 0) + (block?.hasBlock ? 1 : 0), done, all: known.length, pct: known.length ? Math.round((done / known.length) * 100) : null, credits: meta[c.id]?.credits, next };
    }
    return out;
  }, [ids, lang]) ?? {};
  if (!courses.length) return null;
  const quick = "rounded-lg p-1.5 text-sm text-slate-500 transition hover:bg-slate-100 hover:text-brand-700";
  return (
    <section data-dash-courses className="space-y-2">
      <div className="flex items-center gap-2 px-1">
        <h2 className="flex-1 text-base font-bold text-slate-900">{t("brief.myCourses")}</h2>
        <a href="#/courses" className={linkCls}>{t("brief.allCourses")}</a>
      </div>
      <SemesterFolds place="today" courses={courses}>{(list) => <ul className="card rows rounded-2xl bg-white px-4 py-1 shadow-sm">
        {list.map((c) => {
          const base = `#/course/${encodeURIComponent(c.id)}`, x = info[c.id];
          return (
            <li key={c.id} style={courseLook(c).vars} className="row relative -mx-2 flex min-h-12 items-center gap-2 rounded-xl px-2">
              <a href={base} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 py-1.5">
                <span aria-hidden className="h-9 w-1 shrink-0 rounded-full" style={{ background: "var(--course-accent)" }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{courseName(c, prefs)}</span>
                  <span className="block truncate text-xs text-slate-500">{x?.next || codeOf(c) || t("local.badge")}</span>
                </span>
                <span className="empty:hidden max-sm:hidden xl:hidden"><QuotaPills courseId={c.id} compact /></span>
                {x?.pct != null && (
                  <span className="flex shrink-0 items-center gap-2" title={t("brief.handedIn", { done: x.done, count: x.all })}>
                    <span className="sr-only">{t("brief.handedIn", { done: x.done, count: x.all })}</span>
                    <span aria-hidden className="h-1 w-12 overflow-hidden rounded-full bg-slate-200 sm:w-24 xl:w-12"><span className="block h-full rounded-full bg-[var(--course-accent)]" style={{ width: `${x.pct}%` }} /></span>
                    <span aria-hidden className="w-9 text-end text-xs text-slate-600">{x.pct}%</span>
                  </span>
                )}
              </a>
              <span className="course-quick">
                {!c.id.startsWith("local:") && <a href={`${base}?tab=materials`} className={quick} title={t("course.materials")} aria-label={t("course.materials")}><AppIcon n="folderOpen" /></a>}
                {!!x?.recs && <a href={`${base}?tab=recordings`} className={quick} title={t("rec.tab")} aria-label={t("rec.tab")}><AppIcon n="video" /></a>}
                {!c.id.startsWith("local:") && <a href={`${base}?tab=forums`} className={quick} title={t("forums.tab")} aria-label={t("forums.tab")}><AppIcon n="megaphone" /></a>}
                <button type="button" className={quick} title={t("brief.hideCourse")} aria-label={`${t("brief.hideCourse")}: ${courseName(c, prefs)}`}
                  onClick={async () => { await setHidden(c.id, true); toast(t("brief.courseHidden"), 4000, { label: t("dnd.undo"), run: () => void setHidden(c.id, false) }); }}><AppIcon n="eyeOff" /></button>
              </span>
              <span aria-hidden className="shrink-0 text-slate-400"><AppIcon n="next" /></span>
            </li>
          );
        })}
      </ul>}</SemesterFolds>
    </section>
  );
}

/** An exam today or tomorrow outranks everything else on this screen. */
function ExamStrip({ sees }: { sees: Lens["sees"] }) {
  const { t } = useTranslation(), prefs = useCoursePrefs(), courses = useCourseMap();
  const list = useLiveQuery(async () => {
    const from = startOfDay().getTime() / 1000;
    return (await db.plannerItems.where("due").between(from, from + 2 * DAY).toArray()).filter((p) => p.kind === "exam" && !p.deleted && p.status !== "done").sort((a, b) => a.due - b.due);
  }, []) ?? [];
  const x = list.find((p) => !p.courseId || (sees(p.courseId) && !isHidden(p.courseId, prefs)));
  if (!x) return null;
  const c = x.courseId ? courses.get(x.courseId) : undefined, u = urgency(x.due);
  return (
    <section data-exam-strip className="flex items-center gap-x-3 rounded-2xl bg-amber-50 px-3.5 py-1.5 ring-1 ring-amber-200">
      <span className="font-display text-base sm:text-lg font-bold text-amber-900">{t(u.key === "today" ? "brief.today" : "brief.tomorrow")}</span>
      <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-2"><span className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">{x.title}</span>{c && courseName(c, prefs) !== x.title && <span className="block truncate text-xs text-slate-600">{courseName(c, prefs)}</span>}</span>
      <a href={c ? `#/course/${encodeURIComponent(c.id)}?tab=examhub` : "#/calendar"} className="inline-flex min-h-10 items-center rounded-xl bg-navy px-3.5 text-sm font-semibold text-white md:min-h-9">{t("brief.review")}</a>
    </section>
  );
}

export default function Briefing({ courses, lens }: { courses: Course[]; lens: Lens }) {
  const [draft, setDraft] = useState<PersonalDraft | null>(null);
  useEffect(() => {
    const open = () => setDraft(newDraft(new Date(), undefined, "task"));
    window.addEventListener("havruta:add-task", open);
    return () => window.removeEventListener("havruta:add-task", open);
  }, []);
  return (
    <div className="space-y-3 sm:space-y-4">
      <ExamStrip sees={lens.sees} />
      {/* Three columns on a computer, so the day, the work, the grades, the messages and the courses share one screen;
          two on a small laptop; on a phone the same order from top to bottom. */}
      <div className="dash-cols">
        <div><AgendaWidget onAdd={setDraft} sees={lens.sees} /><Changes sees={lens.sees} /></div>
        <div><DeadlinesWidget lens={lens} /><MessagesWidget sees={lens.sees} /></div>
        <div><GradesWidget lens={lens} /><CoursesStrip courses={courses} /><Suspense fallback={null}><HoursWidget /></Suspense></div>
      </div>
      {draft && <Suspense fallback={null}><PersonalItemDialog draft={draft} onClose={() => setDraft(null)} /></Suspense>}
    </div>
  );
}
