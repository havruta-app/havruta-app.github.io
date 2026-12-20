/**
 * After our Tel Aviv collector runs: check the new course files, keep the 4 newest
 * semesters, and write info.json (semester dates). Dates come from the previous
 * info.json; a semester that is new gets the usual TAU dates until we know better.
 *
 * Usage: node tools/tau/finish.mjs <new-files-dir> <previous-tau-dir> <out-dir>
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";

const [NEW, PREV, OUT] = process.argv.slice(2);
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const prevInfo = existsSync(`${PREV}/info.json`) ? read(`${PREV}/info.json`) : { semesters: {} };

const files = new Map(); // id -> path; previous copy first, our new files win
for (const dir of [PREV, NEW]) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    const m = /^courses-(\d{4}[ab])\.json$/.exec(f);
    if (!m) continue;
    const c = read(`${dir}/${f}`);
    if (!c || typeof c !== "object" || Object.keys(c).length < 100) {
      console.warn(`skip ${dir}/${f}: only ${Object.keys(c ?? {}).length} courses`);
      continue;
    }
    files.set(m[1], `${dir}/${f}`);
  }
}
const ids = [...files.keys()].sort().slice(-4);
if (!ids.length) { console.error("no Tel Aviv semesters"); process.exit(1); }

const guess = (id) => {
  const y = Number(id.slice(0, 4));
  return id.endsWith("a")
    ? { startDate: `October 18, ${y - 1} 00:00:00`, endDate: `January 22, ${y} 00:00:00` }
    : { startDate: `March 1, ${y} 00:00:00`, endDate: `June 25, ${y} 00:00:00` };
};
const semesters = {};
for (const id of ids) semesters[id] = prevInfo.semesters?.[id] ?? guess(id);
const now = Date.now();
const started = ids.filter((id) => Date.parse(semesters[id].startDate) <= now);
const info = { ...prevInfo, currentSemester: started.at(-1) ?? ids[0], semesters };

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const id of ids) writeFileSync(`${OUT}/courses-${id}.json`, readFileSync(files.get(id)));
writeFileSync(`${OUT}/info.json`, JSON.stringify(info));
console.log(`tau: ${ids.map((id) => `${id}${files.get(id).startsWith(NEW) ? " (new)" : ""}`).join(", ")}`);
