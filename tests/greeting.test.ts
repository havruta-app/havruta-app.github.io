import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayPart, greetingLines, POOL, seedOf, type GreetingState } from "../src/greeting/context";
import { campusWeather, cityOf, forgetWeather, moodOf } from "../src/greeting/weather";
import he from "../src/i18n/he.json";
import en from "../src/i18n/en.json";

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m); // 22 December 2026 is a Tuesday
const top = (s: Partial<GreetingState>) => greetingLines({ now: at(22, 13), ...s })[0].key.split(".")[0];
const due = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `HW ${i}`, at: +at(24, 10 + i) }));

describe("the line under the greeting", () => {
  it("parts of the day", () => {
    expect([0, 1, 4, 5, 11, 12, 16, 17, 20, 21, 23].map((h) => dayPart(at(22, h)))).toEqual(["night", "late", "late", "morning", "morning", "noon", "noon", "evening", "evening", "night", "night"]);
  });
  it("picks the most pressing thing", () => {
    const exam = [{ name: "Calculus", at: +at(24, 9) }];
    expect(top({ now: at(22, 2), exams: exam })).toBe("late");
    expect(top({ exams: exam, open: due(5), grade: { name: "x", pct: 95 } })).toBe("examIn2");
    expect(top({ exams: [{ name: "C", at: +at(22, 16) }] })).toBe("examToday");
    expect(top({ now: at(22, 23), exams: [{ name: "C", at: +at(23, 9) }] })).toBe("examTomorrow");
    expect(top({ exams: [{ name: "C", at: +at(26, 9) }] })).toBe("general");
    expect(top({ exams: [{ name: "C", at: +at(21, 9) }] })).toBe("examDone");
    expect(top({ exams: [{ name: "C", at: +at(22, 12) }] })).toBe("general"); // probably still sitting in it
    expect(top({ open: [{ name: "HW", at: +at(22, 18, 5) }] })).toBe("dueSoon");
    expect(top({ complete: true, open: [] })).toBe("clear");
    expect(top({ complete: false, open: [] })).toBe("general"); // not synced lately: never claims there is nothing
    expect(top({ doneToday: 2, open: due(4) })).toBe("momentum");
    expect(top({ focusMinutes: 60, open: due(1) })).toBe("focus");
    expect(top({ grade: { name: "x", pct: 90 }, open: due(4) })).toBe("grade");
    expect(top({ grade: { name: "x", pct: 89 }, open: due(4) })).toBe("heavy");
    expect(top({ degreePct: 52 })).toBe("degreeHalf");
    expect(top({ degreePct: 80 })).toBe("degreeFar");
    expect(top({ degreePct: 100 })).toBe("general");
    expect(top({ weather: { city: "Haifa", temp: 12, mood: "rain" } })).toBe("rain");
    expect(top({ weather: { city: "Haifa", temp: 35, mood: "clear" } })).toBe("hot");
    expect(top({ now: at(25, 14) })).toBe("friday");
    expect(top({ staffOnly: true })).toBe("staff");
  });
  it("stays put within a part of the day, and changes between days", () => {
    const one = (d: Date) => greetingLines({ now: d })[0].key;
    expect(one(at(22, 12))).toBe(one(at(22, 16, 59)));
    expect(new Set([20, 21, 22, 23].map((d) => one(at(d, 13)))).size).toBe(4);
    expect(seedOf(at(22, 13))).not.toBe(seedOf(at(22, 18)));
    // Quiet signals take turns.
    const heads = [20, 21, 22, 23].map((d) => greetingLines({ now: at(d, 13), degreePct: 60, weather: { city: "Haifa", temp: 12, mood: "rain" } })[0].key.split(".")[0]);
    expect(new Set(heads)).toEqual(new Set(["degreeHalf", "rain"]));
  });
  it("a tap never repeats a line, and nothing crashes on empty or odd data", () => {
    const keys = greetingLines({ now: at(22, 13), complete: true, grade: { name: "x", pct: 99 } }).map((l) => l.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(greetingLines({ now: at(22, 13), exams: [{ name: "", at: NaN }], open: [], weather: null, degreePct: NaN }).length).toBeGreaterThan(0);
    expect(String(greetingLines({ now: at(22, 13), exams: [{ name: "a".repeat(80), at: +at(23, 9) }] })[0].vars.course)).toHaveLength(30);
  });
  it("every line exists in both languages and is short", () => {
    for (const lang of [he, en]) for (const [k, n] of Object.entries(POOL)) {
      const pool = (lang.greet as unknown as Record<string, Record<string, string>>)[k];
      expect(Object.keys(pool), k).toHaveLength(n);
      for (const s of Object.values(pool)) expect(s.length, s).toBeLessThan(90);
    }
  });
});

describe("campus weather", () => {
  const ok = (current: object) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ current })));
  const where = vi.fn();
  beforeEach(() => { forgetWeather(); vi.stubGlobal("sessionStorage", undefined); vi.stubGlobal("navigator", { onLine: true, geolocation: { getCurrentPosition: where, watchPosition: where } }); });
  afterEach(() => { expect(where).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

  it("knows the campus cities, and only those", () => {
    expect([cityOf("il-technion"), cityOf("il-bgu"), cityOf("uk-ou"), cityOf("constructor"), cityOf()]).toEqual(["haifa", "beerSheva", undefined, undefined, undefined]);
    expect([0, 3, 61, 75, 86, 95].map((c) => moodOf(c))).toEqual(["clear", "cloud", "rain", "snow", "snow", "storm"]);
    expect(moodOf(1, 50)).toBe("wind");
  });
  it("asks once in 3 hours, with the city only", async () => {
    const f = ok({ temperature_2m: 16.7, weather_code: 61, wind_speed_10m: 9 }); vi.stubGlobal("fetch", f);
    expect(await campusWeather("haifa", { now: 1e9 })).toEqual({ temp: 17, mood: "rain" });
    await campusWeather("haifa", { now: 1e9 + 2 * 36e5 });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][1]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    await campusWeather("haifa", { now: 1e9 + 4 * 36e5 });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("fails quietly: offline, blocked, a strange answer", async () => {
    const f = vi.fn(async () => { throw new TypeError("blocked"); }); vi.stubGlobal("fetch", f);
    expect(await campusWeather("haifa", { now: 1e9 })).toBeNull();
    expect(await campusWeather("haifa", { now: 1e9 + 1000 })).toBeNull();
    expect(f).toHaveBeenCalledTimes(1); // no hammering
    forgetWeather(); vi.stubGlobal("fetch", ok({ temperature_2m: "x" }));
    expect(await campusWeather("haifa", { now: 1e9 })).toBeNull();
    forgetWeather(); const g = ok({}); vi.stubGlobal("fetch", g); vi.stubGlobal("navigator", { onLine: false });
    expect(await campusWeather("haifa", { now: 1e9 })).toBeNull();
    expect(await campusWeather("haifa", { cachedOnly: true, now: 1e9 })).toBeNull();
    expect(g).not.toHaveBeenCalled();
  });
});
