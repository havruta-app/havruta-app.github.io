/**
 * The weather at the campus, for the greeting. The city comes from a fixed list by institution: the browser's location is
 * never asked for. One request at most every 3 hours, with the city's coordinates and nothing about the student.
 */
import type { CampusWeather, WeatherMood } from "./context";

export const WEATHER_KEY = "settings.campusWeather"; // on unless turned off
const CACHE = "havruta.weather", FRESH = 3 * 36e5, RETRY = 15 * 6e4;

const CITIES = { haifa: [32.79, 34.99], telAviv: [32.09, 34.78], jerusalem: [31.78, 35.22], beerSheva: [31.25, 34.79], ramatGan: [32.07, 34.84], ariel: [32.1, 35.17], herzliya: [32.16, 34.84], rishon: [31.97, 34.77], kiryatOno: [32.06, 34.86], raanana: [32.18, 34.87] } as const;
export type City = keyof typeof CITIES;
const CAMPUS: Record<string, City> = {
  "il-technion": "haifa", "il-haifa": "haifa", "il-tau": "telAviv", "il-afeka": "telAviv", "il-huji": "jerusalem", "il-bgu": "beerSheva",
  "il-biu": "ramatGan", "il-ariel": "ariel", "il-runi": "herzliya", "il-colman": "rishon", "il-ono": "kiryatOno", "il-openu": "raanana",
};
export const cityOf = (institutionId?: string): City | undefined => (institutionId && Object.hasOwn(CAMPUS, institutionId) ? CAMPUS[institutionId] : undefined);

/** WMO weather codes, as Open-Meteo reports them. */
export function moodOf(code: number, wind = 0): WeatherMood {
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 51) return "rain";
  if (wind >= 35) return "wind";
  return code >= 3 ? "cloud" : "clear";
}

type Now = Omit<CampusWeather, "city">;
interface Saved extends Now { city: City; at: number }
let memo: Saved | null = null, failedAt = 0;

function read(city: City, now: number): Now | null {
  if (!memo) try { memo = JSON.parse(sessionStorage.getItem(CACHE) ?? "null") as Saved | null; } catch { /* private mode, or not ours */ }
  return memo?.city === city && now - memo.at < FRESH && Number.isFinite(memo.temp) ? { temp: memo.temp, mood: memo.mood } : null;
}

/** Null whenever it isn't known: offline, blocked, a strange answer. Never throws. */
export async function campusWeather(city: City, { cachedOnly = false, now = Date.now() } = {}): Promise<Now | null> {
  const have = read(city, now);
  if (have || cachedOnly || now - failedAt < RETRY || (typeof navigator !== "undefined" && navigator.onLine === false)) return have;
  try {
    const [lat, lon] = CITIES[city];
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m`,
      { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(String(r.status));
    const c = ((await r.json()) as { current?: Record<string, unknown> }).current ?? {};
    const temp = c.temperature_2m, code = c.weather_code;
    if (typeof temp !== "number" || typeof code !== "number") throw new Error("shape");
    memo = { city, at: now, temp: Math.round(temp), mood: moodOf(code, Number(c.wind_speed_10m) || 0) };
    try { sessionStorage.setItem(CACHE, JSON.stringify(memo)); } catch { /* kept in memory */ }
    return { temp: memo.temp, mood: memo.mood };
  } catch { failedAt = now; return null; }
}
/** For tests. */
export const forgetWeather = () => { memo = null; failedAt = 0; };
