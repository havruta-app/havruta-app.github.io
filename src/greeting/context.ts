/**
 * The line under the greeting on the home screen: chosen on the device from what Havruta already knows. No AI, no network.
 * Pure: the same state at the same time of day always gives the same line, so it never flickers between renders.
 */
export type DayPart = "morning" | "noon" | "evening" | "night" | "late";
export type WeatherMood = "rain" | "storm" | "snow" | "cloud" | "wind" | "clear";
export interface CampusWeather { city: string; temp: number; mood: WeatherMood }

export interface GreetingState {
  now: Date;
  /** Exams around now, by local calendar day: -1 yesterday, 0 today, 1 tomorrow. `at` in ms. */
  exams?: { name: string; at: number }[];
  /** Open deadlines of the next 7 days (ms). */
  open?: { name: string; at: number }[];
  /** The open list can be trusted to be complete (every institution synced lately, during a semester). */
  complete?: boolean;
  doneToday?: number;
  focusMinutes?: number;
  /** The best new grade of the last week, when grades are not hidden on this device. */
  grade?: { name: string; pct: number };
  degreePct?: number;
  teachingWeek?: number | null;
  /** Teaches and doesn't study. */
  staffOnly?: boolean;
  weather?: CampusWeather | null;
}
/** A translation key under `greet.` (without the variant number) and its values. */
export interface GreetingLine { key: string; vars: Record<string, string | number> }

/** How many phrasings each signal has, in the language files: `greet.<key>.1` … `greet.<key>.<n>`. */
export const POOL = {
  late: 4, examToday: 2, examTomorrow: 2, examIn2: 2, examIn3: 2, examDone: 2, dueSoon: 2, clear: 4, momentum: 3, focus: 2, grade: 3, heavy: 3,
  degreeHalf: 2, degreeFar: 2, rain: 2, snow: 1, hot: 2, crisp: 2, firstWeek: 2, friday: 3, saturday: 2, staff: 3, general: 7,
} as const;
type Signal = keyof typeof POOL;

export function dayPart(d = new Date()): DayPart {
  const h = d.getHours();
  return h >= 1 && h < 5 ? "late" : h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "noon" : h >= 17 && h < 21 ? "evening" : "night";
}

const dayNo = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const PARTS: DayPart[] = ["late", "morning", "noon", "evening", "night"];
/** Changes with the date and the part of the day, and with nothing else. */
export const seedOf = (d: Date) => dayNo(d) * PARTS.length + PARTS.indexOf(dayPart(d));

const short = (s: string) => (s.trim().length > 30 ? `${s.trim().slice(0, 29).trimEnd()}…` : s.trim());

/** Every line that fits now, the best one first. A tap on the line walks through the rest. Never empty. */
export function greetingLines(s: GreetingState): GreetingLine[] {
  const seed = seedOf(s.now), part = dayPart(s.now), today = dayNo(s.now), now = +s.now;
  const found: [Signal, Record<string, string | number>][] = [];
  const add = (k: Signal, vars: Record<string, string | number> = {}) => { found.push([k, vars]); };

  if (part === "late") add("late");

  const exams = (s.exams ?? []).filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at).map((e) => ({ ...e, in: dayNo(new Date(e.at)) - today }));
  const next = exams.find((e) => e.at > now && e.in <= 3);
  if (next) add(next.in <= 0 ? "examToday" : next.in === 1 ? "examTomorrow" : next.in === 2 ? "examIn2" : "examIn3", { course: short(next.name) });
  const open = (s.open ?? []).filter((d) => d.at > now && d.at <= now + 7 * 864e5).sort((a, b) => a.at - b.at);
  const soon = open.find((d) => d.at <= now + 8 * 36e5);
  if (soon) add("dueSoon", { task: short(soon.name), time: `${String(new Date(soon.at).getHours()).padStart(2, "0")}:${String(new Date(soon.at).getMinutes()).padStart(2, "0")}` });
  const past = exams.filter((e) => e.at <= now && e.in >= -1).at(-1);
  if (past && !next && now - past.at > 3 * 36e5) add("examDone", { course: short(past.name) }); // not while sitting in it

  if (s.complete && open.length === 0 && !next) add("clear");
  if ((s.doneToday ?? 0) >= 2) add("momentum", { n: s.doneToday! });
  else if ((s.focusMinutes ?? 0) >= 50) add("focus", { n: Math.round(s.focusMinutes!) });
  if (s.grade && s.grade.pct >= 90) add("grade", { course: short(s.grade.name), grade: Math.round(s.grade.pct) });
  if (open.length >= 4) add("heavy", { n: open.length });

  // From here on nothing is news: these take turns from day to day instead of the same one staying on top for weeks.
  const calm: typeof found = [];
  const pct = Math.floor(s.degreePct ?? 0);
  if (pct >= 50 && pct < 100) calm.push([pct >= 75 ? "degreeFar" : "degreeHalf", { pct }]);
  if (s.weather) {
    const { mood, temp, city } = s.weather, v = { city };
    if (mood === "snow") calm.push(["snow", v]);
    else if (mood === "rain" || mood === "storm") calm.push(["rain", v]);
    else if (temp >= 32) calm.push(["hot", v]);
    else if (temp <= 14 && (part === "evening" || part === "night")) calm.push(["crisp", v]);
  }
  if (s.teachingWeek === 1) calm.push(["firstWeek", {}]);
  if (s.now.getDay() === 5 && s.now.getHours() >= 12) calm.push(["friday", {}]);
  if (s.now.getDay() === 6 && s.now.getHours() < 19) calm.push(["saturday", {}]);
  if (s.staffOnly) calm.push(["staff", {}]);
  const turn = calm.length ? seed % calm.length : 0;
  found.push(...calm.slice(turn), ...calm.slice(0, turn));
  if (!s.staffOnly) add("general");

  // One phrasing of each signal first, then the other phrasings.
  const variant = (k: Signal, i: number) => ((seed + i) % POOL[k]) + 1;
  const most = Math.max(...found.map(([k]) => POOL[k]));
  const out: GreetingLine[] = [];
  for (let i = 0; i < most; i++) for (const [k, vars] of found) if (i < POOL[k]) out.push({ key: `${k}.${variant(k, i)}`, vars });
  return out;
}
