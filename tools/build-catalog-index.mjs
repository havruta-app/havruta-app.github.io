// Writes catalogs/index.json for the "data" branch: per institution, its semesters, course counts and last update.
// A semester listed without its course file (the open project's Tel Aviv list goes back to 2000) is skipped.
// Usage: node tools/build-catalog-index.mjs <data-branch-checkout> <out-dir>. A source that can't be read is left out.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const [root, out] = process.argv.slice(2);
if (!root || !out) throw new Error("usage: build-catalog-index.mjs <data> <out>");
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const has = (f) => fs.existsSync(path.join(root, f));
/** Every semester that has a file; none at all means the source is broken. */
const found = (list) => { if (!list.length) throw new Error("no semester has a course file"); return { semesters: list }; };
const changed = (dir) => { try { return execFileSync("git", ["-C", root, "log", "-1", "--format=%cs", "--", dir], { encoding: "utf8" }).trim() || undefined; } catch { return undefined; } };
const size = (j) => (Array.isArray(j) ? j.length : Array.isArray(j?.courses) ? j.courses.length : Object.keys(j ?? {}).length);
/** Dates as the source publishes them (the Technion's include its exam period; the app trims that). */
const day = (s) => { const d = s ? new Date(`${s}${/^\d{4}-\d\d-\d\d$/.test(s) ? "T00:00:00Z" : " UTC"}`) : null; return d && !Number.isNaN(+d) ? d.toISOString().slice(0, 10) : undefined; };
const dates = (a, b) => ({ ...(day(a) ? { semesterStartDate: day(a) } : {}), ...(day(b) ? { semesterEndDate: day(b) } : {}) });
const fixed = (id) => { const j = read(`${id}/index.json`); return { lastUpdated: j.updated, semesters: j.semesters.map((s) => ({ id: s.id, courseCount: s.count ?? 0, ...dates(s.start, s.end) })) }; };
const SOURCES = {
  technion: ["community", () => found(read("technion/last_semesters.json").filter((s) => has(`technion/courses_${s.year}_${s.semester}.json`)).map((s) => ({ id: `${s.year}_${s.semester}`, courseCount: size(read(`technion/courses_${s.year}_${s.semester}.json`)), ...dates(s.start, s.end) })))],
  tau: ["community", () => found(Object.entries(read("tau/info.json").semesters ?? {}).filter(([id]) => has(`tau/courses-${id}.json`)).map(([id, s]) => ({ id, courseCount: size(read(`tau/courses-${id}.json`)), ...dates(s.startDate, s.endDate) })))],
  bgu: ["live", () => ({ semesters: read("bgu/semesters.json").map((s) => { const id = String(s.id ?? s); let n = 0; try { n = size(read(`bgu/${id}/index.json`)); } catch { /* count unknown */ } return { id, courseCount: n }; }) })],
  ...Object.fromEntries(["haifa", "huji", "mta", "braude", "yvc", "openu", "afeka", "colman", "runi", "ono"].map((id) => [id, ["live", () => fixed(id)]])),
};
const institutions = [];
for (const [id, [status, get]] of Object.entries(SOURCES)) {
  try { const v = get(); institutions.push({ id, status, ...v, lastUpdated: v.lastUpdated ?? changed(id) }); }
  catch (e) { console.warn(`::warning::${id}: ${e.message}`); }
}
if (!institutions.length) throw new Error("no source could be read");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify({ v: 1, institutions }, null, 1));
console.log(institutions.map((i) => `${i.id}: ${i.semesters.map((s) => `${s.id}=${s.courseCount}`).join(" ")} (${i.lastUpdated})`).join("\n"));
