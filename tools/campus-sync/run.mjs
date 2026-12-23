/**
 * Refreshes public/campus-packs/<id>/histograms.json from open sources. Each campus runs alone: one that fails keeps its
 * last good file and only its line in manifest.json changes. Run: node tools/campus-sync/run.mjs [--only=tau,technion]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkHistograms, checkStaff, countRows, keepsUp, packStaff, sameData } from "./schema.mjs";

export const CAMPUSES = ["technion", "tau", "huji", "bgu", "haifa"];
/** Campuses with an open source of grade statistics. The others show links only until there is one. */
export const ADAPTERS = { technion: () => import("./adapters/technion.mjs"), tau: () => import("./adapters/tau.mjs") };
const YEARS = 6;

const read = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const day = (d) => d.toISOString().slice(0, 10);

/** Returns the manifest after the run. `adapters` can be replaced in tests. */
export async function run({ root, only, now = new Date(), adapters = ADAPTERS, log = console.log }) {
  const manifestPath = join(root, "manifest.json"), old = read(manifestPath);
  const manifest = { v: 1, packs: { ...(old?.packs ?? {}) } };
  await Promise.all(CAMPUSES.filter((id) => !only || only.includes(id)).map(async (id) => {
    const prev = old?.packs?.[id], file = join(root, id, "histograms.json"), current = read(file);
    if (!adapters[id]) { manifest.packs[id] = { status: "no-source" }; return; }
    try {
      const { source, courses, staff, groups } = await (await adapters[id]()).collect({ sinceYear: now.getFullYear() - YEARS });
      // A semester that has not started yet is a typing mistake at the source.
      for (const [c, r] of Object.entries(courses)) { courses[c] = r.filter((x) => Number(x[0].slice(0, 4)) <= now.getFullYear()); if (!courses[c].length) delete courses[c]; }
      const next = { v: 1, id, source, updatedAt: day(now), courses: Object.fromEntries(Object.entries(courses).sort(([a], [b]) => (a < b ? -1 : 1)).map(([c, r]) => [c, r.sort((x, y) => (x[0] < y[0] ? 1 : x[0] > y[0] ? -1 : x[1] < y[1] ? 1 : -1))])) };
      checkHistograms(next, id); keepsUp(next, current);
      if (!sameData(next, current)) { mkdirSync(join(root, id), { recursive: true }); writeFileSync(file, JSON.stringify(next) + "\n"); log(`${id}: ${countRows(next)} rows, written`); } else log(`${id}: no change`);
      if (staff && Object.keys(staff).length) {
        const f = join(root, id, "staff.json"), had = read(f), s = packStaff({ id, updatedAt: day(now), staff, groups, codes: new Set(Object.keys(next.courses)) });
        checkStaff(s, id);
        const size = (x) => Object.keys(x?.courses ?? {}).length;
        if (size(s) < size(had) / 2) log(`${id}: too few lecturers, keeping the last file`);
        else if (JSON.stringify({ ...s, updatedAt: 0 }) !== JSON.stringify({ ...had, updatedAt: 0 })) writeFileSync(f, JSON.stringify(s) + "\n");
      }
      manifest.packs[id] = { status: "ok", lastSuccessAt: day(now), courses: Object.keys(next.courses).length };
    } catch (e) {
      const why = String(e?.message ?? e).split("\n")[0].slice(0, 160);
      log(`${id}: FAILED, keeping the last good file (${why})`);
      manifest.packs[id] = { status: current ? "stale" : "failed", ...(prev?.lastSuccessAt ? { lastSuccessAt: prev.lastSuccessAt } : {}), ...(current ? { courses: Object.keys(current.courses ?? {}).length } : {}), lastError: why };
    }
  }));
  manifest.packs = Object.fromEntries(CAMPUSES.filter((id) => manifest.packs[id]).map((id) => [id, manifest.packs[id]]));
  mkdirSync(root, { recursive: true });
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

if (process.argv[1]?.endsWith("campus-sync/run.mjs")) {
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
  const m = await run({ root: new URL("../../public/campus-packs", import.meta.url).pathname, only });
  console.log(Object.entries(m.packs).map(([k, v]) => `${k}: ${v.status}`).join(" · "));
}
