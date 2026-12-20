/**
 * Havruta's collector for the Hebrew University course offering, from the public Shnaton
 * (shnaton.huji.ac.il, its own JSON API; no login). Writes data/huji/ for src/schedule/static.ts.
 * One search for the year's courses, then their groups and meeting times, 100 courses per request.
 *
 * Usage: node tools/fetch-huji.mjs <out-dir> [year]   (default: the Shnaton's current year)
 */
import { clean, combine, fetchRetry, pool, writeSource } from "./lib/timetable.mjs";

const API = "https://shnaton.huji.ac.il/api";
const SITE = "https://shnaton.huji.ac.il/";
const json = { "Content-Type": "application/json" };
const get = async (path) => (await fetchRetry(API + path)).json();
const post = async (path, body) => (await fetchRetry(API + path, { method: "POST", headers: json, body: JSON.stringify(body) })).json();

const ms = (x) => (typeof x === "number" ? Math.round(x / 60000) : null);
const SEM = { 1: "סמסטר א׳", 2: "סמסטר ב׳", 3: "סמסטר קיץ" };

/** One course with its groups → {period: PlanCourse} (a yearly course appears in both semesters) */
export function toPlanCourses(c, groups) {
  const byPeriod = new Map(); // period → parts
  for (const g of groups ?? []) {
    const type = clean(g.studySessionTypeName?.he) || "שיעור";
    const lessonsBy = new Map();
    for (const s of g.studySessions ?? []) {
      const start = ms(s.startTime), end = ms(s.endTime);
      if (s.dayOfWeek == null || s.dayOfWeek < 0 || s.dayOfWeek > 5 || start == null || end == null || end <= start) continue;
      const l = { type, day: s.dayOfWeek, start, end };
      const where = clean(s.room?.name?.he);
      if (where) l.where = where;
      const who = (s.teachers ?? []).map((x) => clean(x.name?.he)).filter(Boolean).join(", ");
      if (who) l.who = who;
      const p = s.period ?? g.period ?? c.coursePeriod;
      lessonsBy.set(p, [...(lessonsBy.get(p) ?? []), l]);
    }
    const periods = lessonsBy.size ? [...lessonsBy.keys()] : [g.period ?? c.coursePeriod];
    for (const p of periods) byPeriod.set(p, [...(byPeriod.get(p) ?? []), { type, id: clean(g.code) || String(g.id), lessons: lessonsBy.get(p) ?? [] }]);
  }
  if (!byPeriod.size) byPeriod.set(c.coursePeriod, []);
  const out = new Map();
  for (const [p, parts] of byPeriod) {
    const periods = p === 1 || p === 2 || p === 3 ? [p] : [1, 2]; // "שנתי" / "א או ב": both semesters
    for (const q of periods) {
      const course = { code: clean(c.code), name: clean(c.name?.he), groups: combine(parts) };
      if (c.academicPoints) course.points = c.academicPoints;
      const fac = clean(c.departmentName?.he);
      if (fac) course.faculty = fac;
      out.set(q, course);
    }
  }
  return out;
}

async function main() {
  const out = process.argv[2] ?? "huji";
  const years = await get("/reference-data/active-years");
  const year = Number(process.argv[3]) || years.find((y) => y.current)?.year || Math.max(...years.map((y) => y.year));
  const yearHE = years.find((y) => y.year === year)?.hebrewYear ?? String(year);
  const courses = await post("/courses/search-advanced?include=1", { year });
  if (!Array.isArray(courses) || courses.length < 1000) throw new Error(`only ${courses?.length} courses`);
  console.log(`${year}: ${courses.length} courses`);
  const batches = [];
  for (let i = 0; i < courses.length; i += 100) batches.push(courses.slice(i, i + 100));
  let failed = 0;
  const groupsById = {};
  await pool(batches, 2, async (b) => {
    try { Object.assign(groupsById, await post(`/courses/groups-with-sessions?year=${year}`, { courseIds: b.map((c) => c.id) })); }
    catch (e) { failed += b.length; console.warn(`  ! batch: ${e.message}`); }
  }, 300);
  if (failed > courses.length * 0.1) throw new Error(`${failed} courses failed`);
  const sems = { 1: new Map(), 2: new Map(), 3: new Map() };
  for (const c of courses) {
    for (const [p, pc] of toPlanCourses(c, groupsById[c.id])) {
      if (!pc.code || !pc.name || !sems[p]) continue;
      const prev = sems[p].get(pc.code);
      if (!prev || pc.groups.length > prev.groups.length) sems[p].set(pc.code, pc);
    }
  }
  const semesters = [1, 2, 3].filter((p) => sems[p].size).map((p) => ({ id: `${year}.${p}`, label: `${SEM[p]} ${yearHE}`, courses: [...sems[p].values()] }));
  writeSource(out, SITE, semesters);
  console.log(`wrote ${semesters.map((s) => `${s.id}: ${s.courses.length}`).join(", ")}; ${failed} without times`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
