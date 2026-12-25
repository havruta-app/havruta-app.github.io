/** What the cards of the home screen share: days, urgency, the card itself and course colors. */
import { useMemo, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Course } from "../../db/db";
import { KEEP_OLD, OVERRIDES_KEY, type DueItem } from "../../reminders";
import { courseLook } from "../look";
import { IconBadge } from "../ui/AppIcons";
import { Duo } from "../ui/Duo";
import { toneVars, type Tone } from "../ui/palette";
import type { useLens } from "../../grades/degreeStore";

export const DAY = 86400;
export const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const fmtTime = (sec: number, lang: string) => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit" }).format(sec * 1000);

/** `n` calendar days after a day, at an hour. Not +24 h: twice a year a day has 23 or 25. */
export const daysOn = (day: Date, n: number, hour = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + n, hour);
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

export function Widget({ icon, tone, title, sub, action, children, className = "", tour }: { icon: string; tone: Tone; title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; tour?: string }) {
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
export const ROW = "row -mx-2 px-2";
export const Stripe = ({ dim }: { dim?: boolean }) => <span aria-hidden className={`h-8 w-1 shrink-0 rounded-full ${dim ? "opacity-40" : ""}`} style={{ background: "var(--course-accent)" }} />;
/** The course's colors as CSS variables; neutral for items without a course. */
export const varsOf = (c: Course | undefined, tone: Tone = "slate") => (c ? courseLook(c).vars : toneVars(tone));
export const useCourseMap = () => { const list = useLiveQuery(() => db.courses.toArray(), []); return useMemo(() => new Map((list ?? []).map((c) => [c.id, c])), [list]); };
export const codeOf = (c: Course | undefined) => c?.courseCode || (c && !c.id.startsWith("local:") ? c.shortname : "");

export function Empty({ icon, text, children, mood }: { icon: string; text: string; children?: ReactNode; mood?: "celebrate" | "welcome" }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-4 text-center">
      {mood ? <Duo mood={mood} size={52} /> : <IconBadge n={icon} tone="mint" size={32} />}
      <p className="max-w-xs text-sm text-slate-500">{text}</p>
      {children}
    </div>
  );
}

export const linkCls = "shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600 transition hover:bg-brand-50 hover:text-brand-700";

/** The re-read key: changes whenever Moodle data, personal items or extensions change. */
export function useDueStamp() {
  return useLiveQuery(async () => {
    const [d, a, p, cs, o, k] = await Promise.all([db.deadlines.count(), db.assignments.count(), db.plannerItems.toArray(), db.courses.toArray(), getKV(OVERRIDES_KEY, {}), getKV(KEEP_OLD, [])]);
    return `${d}:${a}:${p.map((x) => x.updatedAt).join()}:${cs.map((c) => c.lastSync).join()}:${JSON.stringify([o, k])}`;
  }, []);
}

export type Lens = ReturnType<typeof useLens>;

export const NO_DUE: DueItem[] = [];
