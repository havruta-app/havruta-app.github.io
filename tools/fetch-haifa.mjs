/**
 * Collects the University of Haifa course offering from its public course catalog
 * (studapps.haifa.ac.il/catalog) into static JSON files for Havruta's timetable.
 * The catalog does not allow browser requests from other sites, so a weekly GitHub Action runs this
 * and publishes the files; the app reads them like any other static file. Nothing about any user is involved.
 *
 * Usage: node tools/fetch-haifa.mjs <out-dir>
 * Polite by design: at most 3 requests at a time, a short pause between them, retries with back-off.
 */
import { mkdir, writeFile } from "node:fs/promises";

const API = "https://studapps.haifa.ac.il/catalog/CatalogServlet?operation=";
const OUT = process.argv[2] ?? "haifa-data";
const CONCURRENCY = 3, PAUSE_MS = 150;
const DAYS = { "א": 0, "ב": 1, "ג": 2, "ד": 3, "ה": 4, "ו": 5 };
const SEMS = { "001": { n: 1, label: "סמסטר א׳" }, "002": { n: 2, label: "סמסטר ב׳" }, "003": { n: 3, label: "סמסטר קיץ" } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(op, params) {
  const url = `${API}${op}&${new URLSearchParams({ p_lang: "B", ...params })}`;
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": "havruta-timetable (weekly catalog copy)" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      if (j?.return?.type !== "S") throw new Error(`catalog said ${j?.return?.type}: ${j?.return?.message}`);
      return j.data;
    } catch (e) {
      if (i >= 4) throw e;
      await sleep(2000 * 2 ** i);
    }
  }
}

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const mins = (h) => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };
/** "12:00 16:00 יום ד'" (one or more meetings) → [{day, start, end}] */
export function parseWhen(when) {
  const out = [];
  for (const m of clean(when).matchAll(/(\d{1,2}:\d{2})\s+(\d{1,2}:\d{2})\s+יום\s+([א-ו])/g)) {
    const start = mins(m[1]), end = mins(m[2]);
    if (end > start) out.push({ day: DAYS[m[3]], start, end });
  }
  return out;
}
/** "חדו"א 2 - תרגיל" → "תרגיל"; "אנגלית - כיתה 20" → "כיתה" */
export const lessonType = (name) => clean(clean(name).split(" - ").pop()).replace(/\s*\d+$/, "") || "שיעור";

/** One registration = one lesson of each type (lecture, tutorial…), across the course's groups. */
export function toPlanCourse(d, cap = 400) {
  const seen = new Map();
  for (const g of d.groups ?? []) for (const l of g.lessons ?? []) {
    const key = clean(l.lesson) || l.lessonObject;
    if (seen.has(key)) continue;
    const meetings = parseWhen(l.when);
    seen.set(key, {
      id: key.replace(/^[\d.]+/, "") || key, type: lessonType(l.lessonsName),
      lessons: meetings.map((m) => ({ type: lessonType(l.lessonsName), ...m, ...(clean(l.where) && { where: clean(l.where) }), ...(clean(l.lecturer) && { who: clean(l.lecturer) }) })),
    });
  }
  const byType = new Map();
  for (const x of seen.values()) byType.set(x.type, [...(byType.get(x.type) ?? []), x]);
  // Types with hours only, when some have hours (a lesson with no hours is usually a placeholder).
  let lists = [...byType.values()].map((l) => { const t = l.filter((x) => x.lessons.length); return t.length ? t : l; });
  if (lists.some((l) => l.some((x) => x.lessons.length))) lists = lists.filter((l) => l.some((x) => x.lessons.length));
  const groups = [];
  const walk = (i, picked) => {
    if (groups.length >= cap) return;
    if (i === lists.length) { groups.push({ id: picked.map((x) => x.id).join("+"), lessons: picked.flatMap((x) => x.lessons) }); return; }
    for (const x of lists[i]) walk(i + 1, [...picked, x]);
  };
  if (lists.length) walk(0, []);
  const c = { code: clean(d.course), name: clean(d.courseName), groups };
  if (+d.credits) c.points = +d.credits;
  if (clean(d.hugName)) c.faculty = clean(d.hugName);
  const staff = [...new Set([...seen.values()].flatMap((x) => x.lessons.map((l) => l.who)).filter(Boolean))].slice(0, 6).join(", ");
  if (staff) c.staff = staff;
  const syl = clean(d.syllabusHE || d.syllabusEN);
  if (syl) c.syllabus = syl.slice(0, 700);
  return c;
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); await sleep(PAUSE_MS); } }));
}

async function main() {
  const { year, yearHE } = await call("getActiveYear", {});
  const list = await call("getCourses", { p_year: year });
  const todo = list.filter((x) => SEMS[x.semester]);
  console.log(`year ${year} (${yearHE}): ${todo.length} course offerings`);
  const bySem = new Map();
  let done = 0, failed = 0;
  await pool(todo, CONCURRENCY, async (x) => {
    try {
      const d = await call("getCourseData", { p_year: year, p_courseObject: x.courseObject, p_semester: x.semester });
      const c = toPlanCourse(d);
      if (c.code && c.name) bySem.set(x.semester, [...(bySem.get(x.semester) ?? []), c]);
    } catch (e) { failed++; console.warn(`skip ${x.course} ${x.semester}: ${e.message}`); }
    if (++done % 250 === 0) console.log(`${done}/${todo.length}`);
  });
  if (failed > todo.length * 0.1) throw new Error(`too many failures (${failed}); not publishing a partial catalog`);
  await mkdir(OUT, { recursive: true });
  const semesters = [];
  for (const [s, courses] of [...bySem].sort()) {
    const id = `${year}.${SEMS[s].n}`;
    courses.sort((a, b) => a.code.localeCompare(b.code));
    await writeFile(`${OUT}/${id}.json`, JSON.stringify({ semester: id, courses }));
    semesters.push({ id, label: `${SEMS[s].label} ${yearHE}`, count: courses.length });
  }
  await writeFile(`${OUT}/index.json`, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), source: "https://studapps.haifa.ac.il/catalog/", semesters }, null, 1));
  console.log(`wrote ${semesters.map((s) => `${s.id}: ${s.count}`).join(", ")}; ${failed} skipped`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
