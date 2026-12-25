/** The top of the home screen: hello with a small drawing, one line about right now, and the date. */
import "./greeting.css";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Account, type Course } from "../db/db";
import { isDemo } from "../demo/mode";
import { Duo } from "../components/ui/Duo";
import { useAllQuotaRules } from "../components/useQuota";
import { useAllModels } from "../components/useScheme";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { pct, type CourseMeta } from "../grades/calc";
import { readTracks, useLens } from "../grades/degreeStore";
import { activeOf, inDegree, totalTarget } from "../grades/degrees";
import { averageOf, gradeRows, type ManualCourse } from "../grades/overview";
import { decodeEntities, dueBetween } from "../reminders";
import { currentSemester } from "../util/semester";
import { dayPart, greetingLines, seedOf, type GreetingState } from "./context";
import { GreetingEmblem } from "./GreetingEmblem";
import { campusWeather, cityOf, WEATHER_KEY } from "./weather";

const DAY = 864e5;
const NO_META: Record<string, CourseMeta> = {}, NO_MANUAL: ManualCourse[] = [];

/** The time, renewed every 10 minutes and when coming back to the page. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => { if (!document.hidden) setNow(new Date()); };
    const id = setInterval(tick, 6e5);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, []);
  return now;
}

function useCampusWeather(accounts: Account[], courses: Course[], now: Date) {
  const { t } = useTranslation();
  const on = useLiveQuery(() => getKV<boolean>(WEATHER_KEY, true), []) ?? false;
  // The institution of this semester's courses, when there are several.
  const sem = currentSemester(courses, now);
  const here = accounts.find((a) => cityOf(a.institutionId) && courses.some((c) => c.accountId === a.id && c.semester === sem)) ?? accounts.find((a) => cityOf(a.institutionId));
  const city = on ? cityOf(here?.institutionId) : undefined;
  const [got, setGot] = useState<{ city: string; w: Awaited<ReturnType<typeof campusWeather>> } | null>(null);
  useEffect(() => {
    if (!city) return;
    let live = true;
    void campusWeather(city, { cachedOnly: isDemo() }).then((w) => { if (live) setGot({ city, w }); });
    return () => { live = false; };
  }, [city, now]);
  return city && got?.city === city && got.w ? { ...got.w, city: t(`greet.city.${city}`) } : null;
}

export function Greeting({ name, meta, accounts, courses, week }: { name?: string; meta: string; accounts: Account[]; courses: Course[]; week?: number | null }) {
  const { t } = useTranslation();
  const now = useNow(), part = dayPart(now), lens = useLens(), prefs = useCoursePrefs(), rules = useAllQuotaRules(), models = useAllModels();
  const weather = useCampusWeather(accounts, courses, now);

  const state = useLiveQuery(async (): Promise<Omit<GreetingState, "now" | "weather" | "teachingWeek">> => {
    const at = +now, midnight = new Date(now).setHours(0, 0, 0, 0);
    const [due, planner, sessions, tracks, gradesHidden, credits, manual, grades] = await Promise.all([
      dueBetween(at / 1000, at / 1000 + 7 * 86400), db.plannerItems.where("due").above(at / 1000 - 40 * 86400).toArray(), db.studySessions.where("start").aboveOrEqual(midnight).toArray(),
      readTracks(), getKV<boolean>("grades.hidden", false),
      getKV<Record<string, CourseMeta>>("grades.meta", NO_META), getKV<ManualCourse[]>("grades.manual", NO_MANUAL), db.grades.toArray(),
    ]);
    const hidden = (id?: string) => !!id && isHidden(id, prefs);
    const byId = new Map(courses.map((c) => [c.id, c])), learning = courses.filter((c) => c.role !== "staff");
    const label = (id: string | undefined, title: string) => { const c = byId.get(id ?? ""); return c ? courseName(c, prefs) : decodeEntities(title); };
    const mine = planner.filter((p) => !p.deleted);
    const work = due.filter((d) => !["personal-meeting", "personal-exam"].includes(d.kind) && !hidden(d.courseId) && byId.get(d.courseId)?.role !== "staff");
    // Grades hidden on this device stay out of the greeting too, and so does the progress that comes from them.
    const best = gradesHidden ? undefined : grades
      .filter((g) => g.itemtype !== "course" && g.itemtype !== "category" && (g.graded ?? 0) * 1000 > at - 7 * DAY && byId.has(g.courseId) && byId.get(g.courseId)?.role !== "staff" && !hidden(g.courseId))
      .map((g) => ({ name: label(g.courseId, g.name), pct: pct(g) ?? 0 })).sort((a, b) => b.pct - a.pct)[0];
    const track = tracks.length ? (tracks.find((d) => d.id === lens.view) ?? activeOf(tracks)) : undefined, target = totalTarget(track);
    const earned = target && !gradesHidden ? averageOf(gradeRows(inDegree(learning, tracks, track!.id), grades, credits, rules, models), inDegree(manual, tracks, track!.id)).earnedCredits : 0;
    return {
      exams: mine.filter((p) => p.kind === "exam" && !hidden(p.courseId)).map((p) => ({ name: label(p.courseId, p.title), at: p.due * 1000 })),
      open: work.map((d) => ({ name: decodeEntities(d.name), at: d.due * 1000 })),
      complete: accounts.length > 0 && accounts.every((a) => (a.lastSyncOk ?? 0) > at - 2 * DAY && !a.partial?.length) && !!currentSemester(learning, now),
      doneToday: mine.filter((p) => p.status === "done" && p.updatedAt >= midnight).length,
      focusMinutes: sessions.reduce((n, s) => n + s.minutes, 0),
      grade: best, degreePct: target ? (earned / target) * 100 : undefined,
      staffOnly: courses.length > 0 && learning.length === 0,
    };
  }, [now, courses, accounts, prefs, rules, models, lens.view]);

  const lines = useMemo(() => (state ? greetingLines({ ...state, now, weather, teachingWeek: week }) : []), [state, now, weather, week]);
  // Taps count from the line of this part of the day; the next part starts from its own line again.
  const seed = seedOf(now), [tap, setTap] = useState({ seed, n: 0 });
  const shown = lines.length ? lines[(tap.seed === seed ? tap.n : 0) % lines.length] : null;
  const hour = part === "late" ? "night" : part;

  return (
    <div className="contents sm:block sm:min-w-0 sm:flex-1">
      <h1 className="flex min-w-0 items-center gap-2 text-xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-2xl">
        {part === "late" ? <Duo mood="sleepy" size={34} /> : <GreetingEmblem part={part} mood={weather?.mood} />}
        <span className="min-w-0">{name ? t(`dash.greeting.${hour}`, { name }) : t(`dash.greetingNoName.${hour}`)}</span>
      </h1>
      <div className="col-span-2 flex min-w-0 flex-col sm:mt-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-2">
      <button type="button" data-greet={shown?.key} title={t("greet.more")} disabled={!shown} onClick={() => setTap((x) => ({ seed, n: (x.seed === seed ? x.n : 0) + 1 }))}
        className="-ms-1 block min-h-[1.15rem] max-w-full rounded-lg px-1 text-start text-[13px] leading-snug text-slate-700 transition hover:text-slate-900 sm:text-sm">
        {!shown ? "\u00a0" : <span key={shown.key} className="em-line inline-block" aria-live="polite">{t(`greet.${shown.key}`, shown.vars)}</span>}
      </button>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 sm:mt-0">
        <span>{meta}</span>
        {weather && <span data-campus-temp title={t("greet.weatherAt", { city: weather.city })} className="rounded-full bg-slate-100 px-2 py-0.5 font-medium tabular-nums text-slate-600"><bdi dir="ltr">{weather.temp}°</bdi><span className="sr-only"> {t("greet.weatherAt", { city: weather.city })}</span></span>}
      </p>
      </div>
    </div>
  );
}
