/**
 * The course page's side panel (desktop: sticky beside the content; phone: below it).
 * The course average so far, the latest messages, the next thing to hand in, and the recordings.
 */
import { useNarrow } from "../workspace/pane";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Course } from "../db/db";
import { pct, standing } from "../grades/calc";
import { useQuotaRules } from "./useQuota";
import Changes from "./Changes";
import { dueBetween, timeLeftText, type DueItem } from "../reminders";
import { decodeEntities } from "../util/text";
import { AppIcon } from "./ui/AppIcons";
import CourseInsights from "../campus/CourseInsights";
import { campusOf } from "../campus/registry";
import { courseCodeOf } from "../mail/match";

type Tab = "grades" | "forums" | "assignments" | "recordings";

function Panel({ icon, title, action, children }: { icon: string; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2">
        <span aria-hidden><AppIcon n={icon} /></span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const more = "shrink-0 rounded-lg px-1.5 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-50";

export default function CourseSidePanel({ course, recCount, onTab, onOpenMessage }: { course: Course; recCount: number; onTab: (t: Tab) => void; onOpenMessage: (id: string) => void }) {
  // On a phone the panel sits above the whole course: grades and opinions stay in the timetable and on the computer.
  const phone = useNarrow(640);
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const student = course.role !== "staff";
  const grades = useLiveQuery(() => db.grades.where("courseId").equals(course.id).toArray(), [course.id]) ?? [];
  const messages = useLiveQuery(async () => (await db.discussions.where("courseId").equals(course.id).toArray()).sort((a, b) => b.modified - a.modified).slice(0, 3), [course.id]) ?? [];
  const assignCount = useLiveQuery(() => db.assignments.where("courseId").equals(course.id).count(), [course.id]) ?? 0;
  const stamp = useLiveQuery(async () => `${await db.assignments.where("courseId").equals(course.id).count()}:${(await db.plannerItems.where("courseId").equals(course.id).toArray()).map((p) => p.updatedAt).join()}:${course.lastSync}`, [course.id]);
  const campus = useLiveQuery(async () => { const a = await db.accounts.get(course.accountId); return campusOf(a?.institutionId, a?.siteUrl); }, [course.accountId]);
  const code = courseCodeOf(course);
  const [next, setNext] = useState<DueItem | null | undefined>(undefined);
  useEffect(() => {
    const from = Math.floor(Date.now() / 1000);
    void dueBetween(from, from + 120 * 86400).then((all) => setNext(all.find((i) => i.courseId === course.id && i.personal?.kind !== "meeting" && i.personal?.kind !== "task") ?? null));
  }, [stamp, course.id]);

  const st = standing(grades, useQuotaRules(course.id));
  const latest = grades.filter((g) => g.itemtype !== "course" && g.itemtype !== "category" && pct(g) !== null).sort((a, b) => (b.graded ?? 0) - (a.graded ?? 0)).slice(0, 3);

  return (
    <div className="space-y-3">
      <Changes courseId={course.id} />
      {student && (
        <Panel icon="chart" title={t("side.grades")} action={<button type="button" className={more} onClick={() => onTab("grades")}>{t("side.all")}</button>}>
          {st.shown == null ? <p className="text-sm text-slate-500">— {t("grades.noneYet")}</p> : (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold tabular-nums text-slate-900">{st.shown.toFixed(1)}</span>
                <span className="text-xs text-slate-500">{t("side.average")}</span>
              </div>
              {st.graded < st.items && <p className="mt-1 text-xs leading-relaxed text-slate-500">{t("grades.basedOn", { x: st.graded, y: st.items, z: st.items - st.graded })}</p>}
            </>
          )}
          {latest.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-slate-100 pt-2">
              {latest.map((g) => (
                <li key={g.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-slate-700">{decodeEntities(g.name)}</span>
                  <span className="tabular-nums font-semibold text-slate-800">{Math.round(pct(g)!)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      <Panel icon="megaphone" title={t("side.messages")} action={<button type="button" className={more} onClick={() => onTab("forums")}>{t("side.all")}</button>}>
        {!messages.length ? <p className="text-sm text-slate-500">{t("side.noMessages")}</p> : (
          <ul className="-mx-1.5 space-y-0.5">
            {messages.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => onOpenMessage(d.id)} className="flex w-full items-start gap-2 rounded-lg px-1.5 py-1.5 text-start hover:bg-slate-50">
                  <span aria-hidden className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${d.read ? "bg-transparent" : "bg-brand-500"}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${d.read ? "text-slate-700" : "font-semibold text-slate-900"}`}>{d.kind === "announcement" && <><AppIcon n="pin" />{" "}</>}{decodeEntities(d.subject)}</span>
                    <span className="block truncate text-xs text-slate-400">{d.author}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {student && (
        <Panel icon="alarm" title={t("side.next")}>
          {(next ? (
            <button type="button" onClick={() => onTab("assignments")} className="block w-full rounded-xl bg-slate-50 p-3 text-start hover:bg-slate-100">
              <span className="block text-sm font-medium text-slate-800">{next.name}</span>
              <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-xs ${next.due - Date.now() / 1000 < 86400 ? "pill-urgent" : next.due - Date.now() / 1000 < 3 * 86400 ? "pill-warn" : "pill-quiet"}`}>{timeLeftText(next.due - Date.now() / 1000, lang)}</span>
            </button>
          ) : next === null && assignCount > 0 ? (
            <p className="pill-ok rounded-xl border px-3 py-2 text-sm font-medium"><AppIcon n="check" /> {t("side.allDone")}</p>
          ) : next === null ? <p className="text-sm text-slate-500">{t("side.nothingDue")}</p> : <div aria-hidden className="h-14 animate-pulse rounded-xl bg-slate-100" />)}
        </Panel>
      )}
      {recCount > 0 && (
            <button type="button" onClick={() => onTab("recordings")} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-brand-200 hover:text-brand-700">
              <AppIcon n="video" /> {t("side.recordings", { count: recCount })}
            </button>
          )}
      {!phone && campus && code && <Panel icon="chart" title={t("campus.about")}><CourseInsights institutionId={`il-${campus}`} code={code} own={false} /></Panel>}
    </div>
  );
}
