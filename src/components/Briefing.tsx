/**
 * "My day": the home dashboard.
 * Four calm widgets instead of counters: what still needs submitting, today and tomorrow,
 * the latest course messages and the latest grades; then a compact strip of courses.
 * Loaded lazily so the first screen stays light.
 */
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { classInWeek, db, getKV, setKV, type Account, type ClassSlot, type Course, type Grade } from "../db/db";
import { courseName, isHidden, setHidden, useCoursePrefs } from "../courses/prefs";
import { dueBetween, OVERRIDES_KEY, timeLeftText, type DueItem } from "../reminders";
import { isDone } from "../moodle/submission";
import { accountLabel } from "../moodle/institutions";
import { decodeEntities } from "../util/text";
import { CourseAvatar, MODULE_ICON } from "./look";
import { useRecentDiscussions } from "./Announcements";
import { htmlText } from "./SafeHtml";
import { KIND_ICON, newDraft, setDone, type PersonalDraft } from "../planner/personal";
import { pct } from "../grades/calc";
import { celebrateAt, toast } from "./fx";
import { ExtendDeadline } from "./Reminders";
import { QuotaPills } from "./Quota";
import Changes from "./Changes";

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

function Widget({ icon, title, action, children, className = "", tour }: { icon: string; title: string; action?: ReactNode; children: ReactNode; className?: string; tour?: string }) {
  return (
    <section data-tour={tour} className={`flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm ${className}`}>
      <div className="mb-3 flex items-center gap-2">
        <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-base">{icon}</span>
        <h2 className="min-w-0 flex-1 truncate font-semibold text-slate-800">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ icon, text, children }: { icon: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
      <span aria-hidden className="text-3xl opacity-80">{icon}</span>
      <p className="max-w-xs text-sm text-slate-500">{text}</p>
      {children}
    </div>
  );
}

const linkCls = "shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 transition hover:bg-brand-50";

/** The re-read key: changes whenever Moodle data, personal items or extensions change. */
function useDueStamp() {
  return useLiveQuery(async () => {
    const [d, a, p, cs, o] = await Promise.all([db.deadlines.count(), db.assignments.count(), db.plannerItems.toArray(), db.courses.toArray(), getKV(OVERRIDES_KEY, {})]);
    return `${d}:${a}:${p.map((x) => x.updatedAt).join()}:${cs.map((c) => c.lastSync).join()}:${JSON.stringify(o)}`;
  }, []);
}

function DeadlinesWidget() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const stamp = useDueStamp();
  const prefs = useCoursePrefs();
  const [items, setItems] = useState<DueItem[]>([]);
  const [showDone, setShowDone] = useState(false);
  const [extending, setExtending] = useState<string | null>(null);
  useEffect(() => {
    const from = Math.floor(Date.now() / 1000);
    void dueBetween(from, from + 21 * DAY).then((all) => setItems(all.filter((i) => i.personal?.kind !== "meeting" && i.personal?.kind !== "task")));
  }, [stamp]);
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const filter = useLiveQuery(() => getKV<string>("dash.upcomingFilter", "all"), []) ?? "all";
  const active = filter !== "all" && accounts.some((a) => a.id === filter) ? filter : "all";
  const shown = active === "all" ? items : items.filter((i) => i.courseId.startsWith(`${active}:`));
  // Recently submitted: peace of mind, folded away by default.
  const submitted = useLiveQuery(async () => {
    const now = Date.now() / 1000;
    const list = await db.assignments.where("duedate").between(now - 14 * DAY, now + 60 * DAY, true, true).toArray();
    const courses = new Map((await db.courses.toArray()).map((c) => [c.id, c]));
    return list.filter((a) => isDone(a.submissionStatus) && !isHidden(a.courseId, prefs) && courses.get(a.courseId)?.role !== "staff")
      .sort((a, b) => b.duedate - a.duedate).slice(0, 6).map((a) => ({ ...a, course: courseName(courses.get(a.courseId)) }));
  }, [prefs]) ?? [];
  const nowSec = Date.now() / 1000;

  return (
    <Widget tour="deadlines" icon="📝" title={t("brief.deadlines")}
      action={<a href="#/calendar" className={linkCls}>{t("brief.toCalendar")}</a>}>
      {accounts.length > 1 && (
        <div className="-mt-1 mb-3 flex flex-wrap gap-1.5" role="group" aria-label={t("remind.filterLabel")}>
          {[{ id: "all", label: t("remind.allInstitutions") }, ...accounts.map((a: Account) => ({ id: a.id, label: accountLabel(a, lang) }))].map((o) => (
            <button key={o.id} onClick={() => setKV("dash.upcomingFilter", o.id)} aria-pressed={active === o.id}
              className={`rounded-full px-2.5 py-1 text-xs transition ${active === o.id ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{o.label}</button>
          ))}
        </div>
      )}
      {!shown.length ? <Empty icon="🌿" text={t("brief.noDeadlines")} /> : (
        <ul className="-mx-2 space-y-0.5">
          {shown.slice(0, 8).map((i) => {
            const u = urgency(i.due);
            return (
              <li key={i.id} className="flex flex-wrap items-start">
                <a href={i.url} className="flex min-w-0 flex-1 items-start gap-3 rounded-xl px-2 py-2 transition hover:bg-slate-50">
                  <span aria-hidden className="mt-0.5 text-lg">{i.personal ? KIND_ICON[i.personal.kind] : MODULE_ICON[i.kind] ?? "📌"}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-snug text-slate-800">{i.name}</span>
                    <span className="block truncate text-xs text-slate-500">{i.courseName || t("pitem.general")} · <bdi>{fmtTime(i.due, lang)}</bdi>
                      {i.overrideReason && <span className="ms-1 rounded-full bg-violet-100 px-1.5 text-violet-800">{t(`extend.tag.${i.overrideReason}`)}</span>}</span>
                  </span>
                  <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${u.tone}`} title={timeLeftText(i.due - nowSec, lang)}>
                    {u.key === "days" ? t("brief.inDays", { count: u.days }) : t(`brief.${u.key}`)}
                  </span>
                </a>
                {!i.personal && (
                  <button type="button" onClick={() => setExtending(extending === i.id ? null : i.id)} aria-expanded={extending === i.id}
                    title={t("extend.button")} aria-label={t("extend.button")}
                    className={`mt-1.5 shrink-0 rounded-lg p-1.5 text-xs transition hover:bg-violet-50 ${i.overrideReason || extending === i.id ? "text-violet-700" : "text-slate-400"}`}>⏳</button>
                )}
                {extending === i.id && <div className="basis-full px-2 pb-2"><ExtendDeadline item={i} onClose={() => setExtending(null)} /></div>}
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > 8 && <a href="#/calendar" className="mt-1 text-xs text-slate-500 hover:text-brand-700">{t("brief.more", { count: shown.length - 8 })}</a>}
      {submitted.length > 0 && (
        <div className="mt-auto border-t border-slate-100 pt-3">
          <button type="button" onClick={() => setShowDone(!showDone)} aria-expanded={showDone} className="flex w-full items-center gap-2 text-start text-xs font-medium text-slate-500 hover:text-slate-700">
            <span aria-hidden className={`inline-block transition ${showDone ? "" : "ltr:-rotate-90 rtl:rotate-90"}`}>⌄</span>
            <span className="pill-ok rounded-full border px-1.5">✓</span>{t("brief.submitted", { count: submitted.length })}
          </button>
          {showDone && (
            <ul className="mt-2 space-y-1">
              {submitted.map((a) => (
                <li key={a.id}><a href={`#/course/${encodeURIComponent(a.courseId)}?tab=assignments`} className="flex items-center gap-2 rounded-lg px-1 py-1 text-xs text-slate-600 hover:bg-slate-50">
                  <span className="pill-ok shrink-0 rounded-full border px-1.5 font-medium">✓ {t("assign.statusName.submitted")}</span>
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

interface AgendaRow { key: string; time: string; sort: number; icon: string; title: string; sub: string; href: string; personal?: { id: string; done: boolean } }

export function agendaRows(day: Date, classes: ClassSlot[], due: DueItem[], names: Map<string, string>, hidden: (id: string) => boolean, lang: string, t: (k: string) => string): AgendaRow[] {
  const rows: AgendaRow[] = [];
  for (const c of classes) {
    if (c.deleted || c.day !== day.getDay() || !classInWeek(c, day) || (c.courseId && hidden(c.courseId))) continue;
    const [h, m] = c.start.split(":").map(Number);
    rows.push({ key: `c:${c.id}`, time: `${c.start}–${c.end}`, sort: h * 60 + m, icon: c.kind === "tutorial" ? "✏️" : c.kind === "lab" ? "🧪" : "🎤", title: c.courseId ? names.get(c.courseId) ?? c.title : c.title, sub: c.location ?? "", href: "#/calendar" });
  }
  for (const i of due) {
    const d = new Date(i.due * 1000);
    if (startOfDay(d).getTime() !== startOfDay(day).getTime()) continue;
    const allDay = !!i.personal?.allDay;
    const time = allDay ? t("pitem.allDay") : i.personal?.end ? `${fmtTime(i.due, lang)}–${fmtTime(i.personal.end, lang)}` : i.personal && i.personal.kind !== "homework" ? fmtTime(i.due, lang) : `${t("brief.until")} ${fmtTime(i.due, lang)}`;
    rows.push({ key: i.id, time, sort: allDay ? -1 : d.getHours() * 60 + d.getMinutes(), icon: i.personal ? KIND_ICON[i.personal.kind] : MODULE_ICON[i.kind] ?? "📌", title: i.name, sub: i.courseName, href: i.url, personal: i.personal && { id: i.personal.id, done: i.personal.done } });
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

function AgendaWidget({ onAdd }: { onAdd: (d: PersonalDraft) => void }) {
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
  const hidden = (id: string) => isHidden(id, prefs);

  const todayRows = agendaRows(today, classes, due, names, hidden, lang, t);
  const tomorrowRows = agendaRows(tomorrow, classes, due, names, hidden, lang, t);
  const quiet = todayRows.length + tomorrowRows.length < 3;
  const laterShown = quiet ? later.filter((d) => !hidden(d.courseId)) : [];
  const fmtDay = (sec: number) => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "short", day: "numeric", month: "numeric" }).format(sec * 1000);

  const section = (label: string, d: Date) => {
    const rows = d === today ? todayRows : tomorrowRows;
    return (
      <div>
        <h3 className="mb-1 flex items-baseline gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}<span className="font-normal normal-case text-slate-400">{dayName(d)}</span></h3>
        {!rows.length ? <p className="px-1 py-2 text-sm text-slate-400">{t("brief.freeDay")}</p> : (
          <ul className="space-y-0.5">
            {rows.map((r) => (
              <li key={r.key} className="flex items-center gap-2 rounded-xl px-1 py-1.5 hover:bg-slate-50">
                <span className="w-24 shrink-0 text-xs tabular-nums text-slate-500"><bdi>{r.time}</bdi></span>
                {r.personal ? (
                  <input type="checkbox" checked={r.personal.done} onChange={(e) => { if (e.target.checked) celebrateAt(e.target); void setDone(r.personal!.id, e.target.checked); }}
                    aria-label={t("pitem.done")} className="h-4 w-4 shrink-0 accent-emerald-600" />
                ) : <span aria-hidden className="w-4 shrink-0 text-center text-sm">{r.icon}</span>}
                <a href={r.href} className={`min-w-0 flex-1 truncate text-sm ${r.personal?.done ? "text-slate-400 line-through" : "text-slate-800"}`}>
                  {r.personal && <span aria-hidden className="me-1">{r.icon}</span>}{r.title}
                  {r.sub && <span className="ms-1.5 text-xs text-slate-400">· {r.sub}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <Widget tour="agenda" icon="🗓️" title={t("brief.agenda")}
      action={<button type="button" onClick={() => onAdd(newDraft(new Date(), undefined, "task"))} className={linkCls}>＋ {t("brief.add")}</button>}>
      <div className="space-y-4">
        {section(t("brief.today"), today)}
        {section(t("brief.tomorrow"), tomorrow)}
        {laterShown.length > 0 && (
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("brief.next")}</h3>
            <ul className="space-y-0.5">
              {laterShown.map((d) => (
                <li key={d.id} className="flex items-center gap-2 rounded-xl px-1 py-1.5 hover:bg-slate-50">
                  <span className="w-24 shrink-0 text-xs tabular-nums text-slate-500"><bdi>{fmtDay(d.due)}</bdi></span>
                  <a href={d.url} className="min-w-0 flex-1 truncate text-sm text-slate-800">
                    {d.name}{(names.get(d.courseId) ?? d.courseName) && <span className="ms-1.5 text-xs text-slate-400">· {names.get(d.courseId) ?? d.courseName}</span>}
                  </a>
                  <span className="pill-quiet shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium">{countdown(d.due, Date.now(), lang)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {quiet && !todayRows.length && !tomorrowRows.length && !laterShown.length && (
          <button type="button" onClick={() => onAdd(newDraft(new Date(), undefined, "task"))} className="w-full rounded-xl border border-dashed border-slate-300 py-3 text-sm font-medium text-brand-700 hover:bg-brand-50">＋ {t("brief.addFirst")}</button>
        )}
      </div>
      <a href="#/calendar" className="mt-3 self-start text-xs font-medium text-brand-700 hover:underline">{t("brief.fullCalendar")}</a>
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

function MessagesWidget() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const prefs = useCoursePrefs();
  const all = useRecentDiscussions(40);
  const dismissed = useLiveQuery(() => getKV<string[]>(DISMISSED, []), []) ?? [];
  const [showRead, setShowRead] = useState(false);
  const { shown, put } = splitDismissed(all ?? [], dismissed, 5);
  const recent = showRead ? [...shown, ...put.slice(0, 10)] : shown;
  // Keep the list short: drop ids that are no longer among the recent messages.
  const save = (ids: string[]) => void setKV(DISMISSED, [...new Set(ids)].filter((id) => (all ?? []).some((d) => d.id === id)).slice(-200));
  const dismiss = (id: string) => { save([...dismissed, id]); toast(t("brief.dismissed"), 3500, { label: t("dnd.undo"), run: () => save(dismissed.filter((x) => x !== id)) }); };
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const names = new Map(courses.map((c) => [c.id, courseName(c, prefs)]));
  return (
    <Widget tour="messages" icon="📣" title={t("brief.messages")} action={<a href="#/messages" className={linkCls}>{t("brief.allMessages")}</a>}>
      {!recent.length ? <Empty icon={all?.length ? "✅" : "📭"} text={all?.length ? t("brief.allRead") : t("brief.noMessages")} /> : (
        <ul className="-mx-2 space-y-0.5">
          {recent.map((d) => (
            <li key={d.id} className={`group/msg relative ${dismissed.includes(d.id) ? "opacity-60" : ""}`}>
              {!dismissed.includes(d.id) && (
                <button type="button" onClick={() => dismiss(d.id)} title={t("brief.markRead")} aria-label={`${t("brief.markRead")}: ${decodeEntities(d.subject)}`}
                  className="absolute end-1 top-1.5 z-10 flex h-8 w-8 items-center justify-center rounded-lg text-sm text-slate-400 transition hover:bg-emerald-50 hover:text-emerald-700 focus:opacity-100 sm:opacity-0 sm:group-hover/msg:opacity-100">✓</button>
              )}
              <a href={`#/course/${encodeURIComponent(d.courseId)}?tab=forums&d=${encodeURIComponent(d.id)}`} onClick={() => { if (!dismissed.includes(d.id)) save([...dismissed, d.id]); }} className="flex gap-2.5 rounded-xl px-2 py-2 pe-10 transition hover:bg-slate-50">
                <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${d.read ? "bg-transparent" : "bg-brand-500"}`} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className={`min-w-0 flex-1 truncate text-sm ${d.read ? "text-slate-700" : "font-semibold text-slate-900"}`}>{d.kind === "announcement" && <span aria-hidden className="me-1">📌</span>}{decodeEntities(d.subject)}</span>
                    <span className="shrink-0 text-xs text-slate-400">{ago(d.modified, lang)}</span>
                  </span>
                  <span className="block truncate text-xs text-brand-700/80">{names.get(d.courseId) ?? ""}</span>
                  <span className="line-clamp-2 text-xs leading-relaxed text-slate-500">{htmlText(d.message).slice(0, 220)}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {(shown.length > 0 || put.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {shown.length > 1 && <button type="button" onClick={() => { const ids = shown.map((d) => d.id); save([...dismissed, ...ids]); toast(t("brief.dismissedAll"), 3500, { label: t("dnd.undo"), run: () => save(dismissed) }); }} className="font-medium text-slate-500 hover:text-brand-700">✓ {t("brief.markAllRead")}</button>}
          {put.length > 0 && <button type="button" onClick={() => setShowRead(!showRead)} aria-pressed={showRead} className="font-medium text-slate-500 hover:text-brand-700">{showRead ? t("brief.hideRead") : t("brief.showRead", { count: put.length })}</button>}
        </div>
      )}
    </Widget>
  );
}

function GradesWidget() {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const data = useLiveQuery(async () => {
    const all = await db.grades.filter((g) => g.itemtype !== "course" && g.itemtype !== "category" && g.raw != null && !isHidden(g.courseId, prefs)).toArray();
    const courses = new Map((await db.courses.toArray()).map((c) => [c.id, courseName(c, prefs)]));
    return all.sort((a, b) => (b.graded ?? 0) - (a.graded ?? 0)).slice(0, 4).map((g) => ({ g, course: courses.get(g.courseId) ?? "" }));
  }, [prefs]);
  const pill = (p: number) => p >= 85 ? "pill-ok" : p >= 60 ? "pill-info" : p >= 55 ? "pill-warn" : "pill-urgent";
  return (
    <Widget icon="📊" title={t("brief.grades")} action={<a href="#/grades" className={linkCls}>{t("brief.allGrades")}</a>}>
      {!data?.length ? <Empty icon="📈" text={t("brief.noGrades")} /> : (
        <ul className="-mx-2 space-y-0.5">
          {data.map(({ g, course }: { g: Grade; course: string }) => {
            const p = pct(g);
            return (
              <li key={g.id}>
                <a href={`#/course/${encodeURIComponent(g.courseId)}?tab=grades`} className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-slate-50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-800">{g.isNew && <span aria-hidden className="me-1 inline-block h-2 w-2 rounded-full bg-amber-400" />}{decodeEntities(g.name)}</span>
                    <span className="block truncate text-xs text-slate-500">{course}</span>
                  </span>
                  {p == null ? <span className="text-sm text-slate-400">—</span> : (
                    <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-sm font-semibold tabular-nums ${pill(p)}`}>{Math.round(p)}</span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Widget>
  );
}

function CoursesStrip({ courses }: { courses: Course[] }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const recCounts = useLiveQuery(async () => {
    const { findRecordings } = await import("../moodle/recordings");
    const out: Record<string, number> = {};
    for (const c of courses) {
      const block = await getKV<{ links: unknown[]; hasBlock: boolean } | null>(`recBlocks.${c.id}`, null);
      out[c.id] = findRecordings(await db.sections.where("courseId").equals(c.id).toArray()).length + (block?.links.length ?? 0) + (block?.hasBlock ? 1 : 0);
    }
    return out;
  }, [courses.map((c) => c.id).join()]) ?? {};
  if (!courses.length) return null;
  const quick = "rounded-lg p-1.5 text-sm text-slate-500 transition hover:bg-slate-100 hover:text-brand-700";
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold text-slate-600">📚 {t("brief.myCourses")}</h2>
        <a href="#/courses" className={linkCls}>{t("brief.allCourses")}</a>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {courses.map((c) => {
          const base = `#/course/${encodeURIComponent(c.id)}`;
          return (
            <li key={c.id} className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-2 pe-1 shadow-sm transition hover:border-brand-200">
              <a href={base} className="flex min-w-0 flex-1 items-center gap-2.5">
                <CourseAvatar course={c} size={34} />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-800">{courseName(c, prefs)}</span><QuotaPills courseId={c.id} compact /></span>
              </a>
              <a href={`${base}?tab=materials`} className={quick} title={t("course.materials")} aria-label={t("course.materials")}>📂</a>
              {!!recCounts[c.id] && <a href={`${base}?tab=recordings`} className={quick} title={t("rec.tab")} aria-label={t("rec.tab")}>🎥</a>}
              {!c.id.startsWith("local:") && <a href={`${base}?tab=forums`} className={quick} title={t("forums.tab")} aria-label={t("forums.tab")}>📣</a>}
              <button type="button" className={quick} title={t("brief.hideCourse")} aria-label={`${t("brief.hideCourse")}: ${courseName(c, prefs)}`}
                onClick={async () => { await setHidden(c.id, true); toast(t("brief.courseHidden"), 4000, { label: t("dnd.undo"), run: () => void setHidden(c.id, false) }); }}>🙈</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function Briefing({ courses }: { courses: Course[] }) {
  const [draft, setDraft] = useState<PersonalDraft | null>(null);
  useEffect(() => {
    const open = () => setDraft(newDraft(new Date(), undefined, "task"));
    window.addEventListener("havruta:add-task", open);
    return () => window.removeEventListener("havruta:add-task", open);
  }, []);
  return (
    <div className="space-y-6">
      <Changes />
      <div className="grid gap-4 lg:grid-cols-2">
        <DeadlinesWidget />
        <AgendaWidget onAdd={setDraft} />
        <MessagesWidget />
        <GradesWidget />
        <Suspense fallback={null}><HoursWidget /></Suspense>
      </div>
      <CoursesStrip courses={courses} />
      {draft && <Suspense fallback={null}><PersonalItemDialog draft={draft} onClose={() => setDraft(null)} /></Suspense>}
    </div>
  );
}
