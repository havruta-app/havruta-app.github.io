/** Tel Aviv: grade distributions published by the Arazim Project (TAU Factor data). Whole course only, not per group or lecturer. */
import { MIN_STUDENTS } from "../schema.mjs";

const URLS = ["https://tau-tools.vercel.app/data/grades.json", "https://arazim-project.com/data/grades.json"];
export const source = { name: "Arazim Project / TAU Factor", url: "https://github.com/arazimproject/tau-refactor", license: "MIT project; public data shown with credit" };
const MOED = ["final", "a", "b", "c"];
const n = (x) => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 100 ? Math.round(x * 10) / 10 : null);

/** Tel Aviv names a year by its end ("2025a" is autumn 2024); Havruta by its start, like Moodle course dates. */
export const semester = (s) => (/^\d{4}[abs]$/.test(s) ? `${Number(s.slice(0, 4)) - 1}${s[4]}` : null);

/** The first ten numbers are the grades; an eleventh, when there is one, counts pass/fail students. */
export function row(sem, g) {
  const d = Array.isArray(g?.distribution) ? g.distribution.slice(0, 10) : null, kind = MOED[g?.moed];
  if (!d || d.length !== 10 || !kind || !d.every((x) => Number.isInteger(x) && x >= 0)) return null;
  const students = d.reduce((a, b) => a + b, 0);
  if (students < MIN_STUDENTS) return null;
  // Passing is 60 at Tel Aviv, and the third bucket starts there.
  return [sem, kind, students, students - d[0] - d[1], n(g.mean), n(g.median), null, null, d];
}
export function build(all, sinceYear) {
  const courses = {};
  for (const [code, sems] of Object.entries(all ?? {})) {
    if (!/^\d{8}$/.test(code)) continue;
    const rows = Object.entries(sems ?? {}).map(([s, g]) => [semester(s), g]).filter(([s]) => s && Number(s.slice(0, 4)) >= sinceYear)
      .flatMap(([s, groups]) => (groups?.["00"] ?? []).map((g) => row(s, g)).filter(Boolean));
    if (rows.length) courses[code] = rows;
  }
  return courses;
}
export async function collect({ sinceYear, fetchImpl = fetch }) {
  let last;
  for (const u of URLS) {
    try {
      const r = await fetchImpl(u, { signal: AbortSignal.timeout(120_000), headers: { "User-Agent": "havruta-campus-sync" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { source, courses: build(await r.json(), sinceYear) };
    } catch (e) { last = e; }
  }
  throw last;
}
