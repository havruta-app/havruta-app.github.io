/**
 * Havruta's collector for the Open University: the public "היצע קורסים" search (open to guests, no login),
 * ten study groups a page, one page at a time.
 *
 * The page's code carries an instructor number that looks like a national ID. It is cut out of the page
 * before anything else reads it, and never stored or printed.
 *
 * Usage: node tools/fetch-openu.mjs <out-dir>     (OU_MAX_PAGES=3 for a short trial)
 */
import { clean, combine, fetchRetry, hm, sleep, writeSource } from "./lib/timetable.mjs";

const SITE = "https://sheilta.apps.openu.ac.il/CoursesRegistration/pages";
const OURS = "https://raw.githubusercontent.com/havruta-app/havruta-app.github.io/data/openu";
const DAYS = "אבגדהו", SEMS = { "א": [1, "סתיו"], "ב": [2, "אביב"], "ג": [3, "קיץ"] };
const ENT = { nbsp: " ", quot: '"', amp: "&", lt: "<", gt: ">", "#39": "'" };
const text = (h) => clean(String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&(#?\w+);/g, (m, e) => ENT[e] ?? m));
export const scrub = (html) => html.replace(/\s*InstructorID\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi, "");

/** The semesters the search offers: "2027א" → {value, id: "2027.1", label} */
export function parseSemesters(html) {
  const sel = /<select name="[^"]*lstSemester"[\s\S]*?<\/select>/.exec(html)?.[0] ?? "";
  return [...sel.matchAll(/value="((\d{4})([אבג]))"[^>]*>([^<]*)/g)].map(([, value, y, s, label]) =>
    ({ value, id: `${y}.${SEMS[s][0]}`, label: clean(text(label).replace(/\s*[אבג]\d{4}\s*$/, "")) }));
}
/** A results page → {total, rows: [{code, name, part}]}, only study groups of this semester anyone may join. */
export function parseResults(raw, sem) {
  const html = scrub(raw), rows = [];
  const total = Number(/נמצאו\s*([\d,]+)/.exec(text(html))?.[1]?.replace(/,/g, "") ?? NaN);
  for (const [row] of html.matchAll(/<tr CourseID=[\s\S]*?<\/tr>/g)) {
    if (/semester='([^']*)'/.exec(row)?.[1] !== sem) continue; // self-paced courses are listed in every semester
    if (/אך ורק לסטודנטים הלומדים במוסד/.test(row)) continue; // groups inside another college
    const c = [...row.replace(/<i [\s\S]*?<\/i>/g, "").matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1])).slice(2);
    const [code, name, center, place, num, kind, tech, days, hours] = c;
    if (!/^\d{5}$/.test(code ?? "") || !name) continue;
    const ds = [...(days ?? "")].map((d) => DAYS.indexOf(d)).filter((d) => d >= 0);
    // "21:00-18:00": written right to left, so the smaller one is the start
    const hs = [...(hours ?? "").matchAll(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/g)].map((m) => [hm(m[1]), hm(m[2])].sort((a, b) => a - b));
    const where = [place, tech, kind && kind !== "רגילה" ? `הנחיה ${kind}` : ""].filter(Boolean).join(" · ");
    const lessons = hs.length && (hs.length === 1 || hs.length === ds.length)
      ? ds.map((day, i) => ({ type: "הנחיה", day, start: hs[hs.length === 1 ? 0 : i][0], end: hs[hs.length === 1 ? 0 : i][1], where })).filter((l) => l.end > l.start) : [];
    rows.push({ code, name, part: { type: "הנחיה", id: `${center}-${num}`, lessons } });
  }
  return { total, rows };
}
export function toCourses(rows) {
  const by = new Map();
  for (const r of rows) { const c = by.get(r.code) ?? { code: r.code, name: r.name, parts: new Map() }; c.parts.set(r.part.id, r.part); by.set(r.code, c); }
  return [...by.values()].map((c) => ({ code: c.code, name: c.name, groups: combine([...c.parts.values()]) }));
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("usage: fetch-openu.mjs <out>");
  const max = Number(process.env.OU_MAX_PAGES ?? Infinity);
  const get = async (url) => { await sleep(1000); return scrub(await (await fetchRetry(url)).text()); };
  const offered = parseSemesters(await get(`${SITE}/GroupsSearch.aspx`));
  if (!offered.length) throw new Error("search page changed: no semesters");
  const old = await fetch(`${OURS}/index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const semesters = [];
  for (const s of offered.filter((x) => Number(x.id.slice(0, 4)) >= new Date().getUTCFullYear())) {
    const page = (n) => get(`${SITE}/GroupSearchResults.aspx?${new URLSearchParams({ Semester: s.value, Degree: "0", InstructionHours: "00:01", Days: "111111", Page: String(n) })}`);
    const first = parseResults(await page(1), s.value);
    if (!Number.isFinite(first.total)) throw new Error("results page changed: no total");
    const pages = Math.ceil(first.total / 10), rows = [...first.rows], missed = [];
    console.log(`${s.id}: ${first.total} groups, ${pages} pages`);
    if (first.total >= 100) for (let n = 2; n <= Math.min(pages, max); n++) {
      try { rows.push(...parseResults(await page(n), s.value).rows); } catch (e) { missed.push(n); console.warn(`  ! page ${n}: ${e.message}`); }
    }
    if (missed.length > pages * 0.03) throw new Error(`${missed.length} of ${pages} pages failed`);
    const courses = first.total >= 100 ? toCourses(rows) : [];
    // Once registration closes the search empties out: keep the copy from before.
    const prev = old?.semesters?.find((x) => x.id === s.id);
    if (prev && courses.length < prev.count / 2) {
      const j = await (await fetchRetry(`${OURS}/${s.id}.json`)).json();
      semesters.push({ id: s.id, label: prev.label, courses: j.courses }); console.log(`  kept the earlier copy (${prev.count} courses)`);
    } else if (courses.length >= (Number.isFinite(max) ? 1 : 20)) semesters.push({ id: s.id, label: s.label, courses });
  }
  if (!semesters.length) throw new Error("no semester with courses");
  writeSource(out, "https://sheilta.apps.openu.ac.il", semesters);
  console.log(`wrote ${semesters.map((s) => `${s.id}: ${s.courses.length}`).join(", ")}`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
