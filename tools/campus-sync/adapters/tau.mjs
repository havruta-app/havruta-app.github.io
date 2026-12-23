/** Tel Aviv: grade distributions published by the Arazim Project (TAU Factor data), for the whole course and for each lecturer's own group. */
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
/** Who taught what: every lecturer of a semester, and the average of a group that had one lecturer of its own. */
export function buildStaff(all, offerings, sinceYear) {
  const staff = {}, groups = {};
  for (const [s, courses] of Object.entries(offerings)) {
    const sem = semester(s);
    if (!sem || Number(sem.slice(0, 4)) < sinceYear) continue;
    for (const [code, c] of Object.entries(courses ?? {})) {
      if (!all?.[code]?.[s]) continue;
      const who = new Map();
      for (const g of c?.groups ?? []) {
        const name = String(g?.lecturer ?? "").trim();
        if (name && !(g.lessons ?? []).every((l) => /תרגיל|תרגול|מעבדה/.test(l?.type ?? "") )) who.set(g.group, name);
      }
      if (!who.size) continue;
      (staff[code] ??= {})[sem] = [...new Set([...who.values()].flatMap((x) => x.split(/\s*,\s*/)))];
      for (const [id, name] of who) {
        const r = id !== "00" && !name.includes(",") && (all[code][s][id] ?? []).map((g) => row(sem, g)).find((x) => x?.[1] === "final");
        if (r && r[4] !== null) (groups[code] ??= []).push([name, sem, r[2], r[4]]);
      }
    }
  }
  return { staff, groups };
}

/** Which semester files to ask for: a missing one is only a gap, never a failure. */
async function offeringsOf(all, base, sinceYear, fetchImpl) {
  const sems = [...new Set(Object.values(all).flatMap((c) => Object.keys(c ?? {})))].filter((s) => { const x = semester(s); return x && Number(x.slice(0, 4)) >= sinceYear && Number(x.slice(0, 4)) <= new Date().getFullYear(); });
  const out = {};
  for (const s of sems) {
    try { const r = await fetchImpl(new URL(`courses-${s}.json`, base), { signal: AbortSignal.timeout(60_000), headers: { "User-Agent": "havruta-campus-sync" } }); if (r.ok) out[s] = await r.json(); } catch { /* a gap */ }
  }
  return out;
}

export async function collect({ sinceYear, fetchImpl = fetch }) {
  let last;
  for (const u of URLS) {
    try {
      const r = await fetchImpl(u, { signal: AbortSignal.timeout(120_000), headers: { "User-Agent": "havruta-campus-sync" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const all = await r.json();
      return { source, courses: build(all, sinceYear), ...buildStaff(all, await offeringsOf(all, u, sinceYear, fetchImpl), sinceYear) };
    } catch (e) { last = e; }
  }
  throw last;
}
