/** What still needs submitting. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Account } from "../../db/db";
import { courseName, isHidden, useCoursePrefs } from "../../courses/prefs";
import { dueBetween, timeLeftText, type DueItem } from "../../reminders";
import { isDone } from "../../moodle/submission";
import { accountLabel } from "../../moodle/institutions";
import { decodeEntities } from "../../util/text";
import { complete, setDone } from "../../planner/personal";
import { celebrateAt, toast } from "../fx";
import { ExtendDeadline } from "../Reminders";
import { AppIcon } from "../ui/AppIcons";
import { useHold } from "../settle";
import { ALL } from "../../grades/degrees";
import { type Lens, useDueStamp, NO_DUE, DAY, useCourseMap, Widget, linkCls, Empty, urgency, varsOf, ROW, Stripe, fmtTime } from "./shared";

export function DeadlinesWidget({ lens }: { lens: Lens }) {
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
  const places = useLiveQuery(() => db.accounts.toArray(), []);
  const accounts = (places ?? []).filter((a) => lens.all || [...courses.values()].some((c) => c.accountId === a.id && sees(c.id)));
  const filterSet = useLiveQuery(() => getKV<string>("dash.upcomingFilter", "all"), []), filter = filterSet ?? "all";
  const active = filter !== "all" && accounts.some((a) => a.id === filter) ? filter : "all";
  const shown = active === "all" ? items : items.filter((i) => i.courseId.startsWith(`${active}:`));
  // Recently submitted: peace of mind, folded away by default.
  const sent = useLiveQuery(async () => {
    const now = Date.now() / 1000;
    const list = await db.assignments.where("duedate").between(now - 14 * DAY, now + 60 * DAY, true, true).toArray();
    const courses = new Map((await db.courses.toArray()).map((c) => [c.id, c]));
    return list.filter((a) => isDone(a.submissionStatus) && !isHidden(a.courseId, prefs) && courses.get(a.courseId)?.role !== "staff" && sees(a.courseId))
      .sort((a, b) => b.duedate - a.duedate).map((a) => ({ ...a, course: courseName(courses.get(a.courseId)) }));
  }, [prefs, sees]), submitted = sent ?? [];
  useHold(!loaded || !sent || !places || filterSet === undefined);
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
      {elsewhere > 0 && <button type="button" data-other-degrees onClick={() => void lens.setView(ALL)} className="act mt-2 self-start text-start"><AppIcon n="cap" /> {t("degrees.elsewhere", { count: elsewhere })}</button>}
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
