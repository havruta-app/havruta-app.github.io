/**
 * Keeps Havruta's own copy of public timetable data published by student projects
 * (Technion: technion-sap-info-fetcher; Tel Aviv: tau-tools). The data is the universities' public course
 * offering; this copies the published files only, not the projects' code.
 * A source that fails or looks broken leaves the previous copy in place.
 *
 * Usage: node tools/mirror-schedule-data.mjs <data-dir> [technion|tau ...]  (default: both)
 * Used as a fallback when our own collectors (tools/technion, tools/tau) fail.
 */
import { mkdir, rename, rm, writeFile } from "node:fs/promises";

const DATA = process.argv[2] ?? "data";
const get = async (url) => {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.json();
    } catch (e) { if (i >= 3) throw e; await new Promise((r) => setTimeout(r, 3000 * 2 ** i)); }
  }
};

/** Write files to a fresh folder, then swap it in: never half old, half new. */
async function replaceDir(name, files) {
  const tmp = `${DATA}/.${name}.new`;
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  for (const [f, v] of files) await writeFile(`${tmp}/${f}`, JSON.stringify(v));
  await rm(`${DATA}/${name}`, { recursive: true, force: true });
  await rename(tmp, `${DATA}/${name}`);
}

async function technion() {
  const B = "https://raw.githubusercontent.com/michael-maltsev/technion-sap-info-fetcher/gh-pages";
  const sems = await get(`${B}/last_semesters.json`);
  if (!Array.isArray(sems) || !sems.length) throw new Error("no semesters");
  const files = [["last_semesters.json", sems]];
  for (const s of sems) {
    const key = `${s.year}_${s.semester}`;
    const c = await get(`${B}/courses_${key}.json`);
    if (!Array.isArray(c) || c.length < 100) throw new Error(`semester ${key} looks broken (${c?.length} courses)`);
    files.push([`courses_${key}.json`, c]);
  }
  await replaceDir("technion", files);
  return `${sems.length} semesters`;
}

async function tau() {
  const B = "https://tau-tools.vercel.app/data";
  const info = await get(`${B}/info.json`);
  const ids = Object.keys(info?.semesters ?? {}).filter((x) => /^\d{4}[ab]$/.test(x)).sort().slice(-4);
  if (!ids.length) throw new Error("no semesters");
  const files = [["info.json", info]];
  for (const id of ids) {
    const c = await get(`${B}/courses-${id}.json`);
    if (!c || typeof c !== "object" || Object.keys(c).length < 100) throw new Error(`semester ${id} looks broken`);
    files.push([`courses-${id}.json`, c]);
  }
  await replaceDir("tau", files);
  return `${ids.length} semesters`;
}

const only = process.argv.slice(3);
const jobs = [["technion", technion], ["tau", tau]].filter(([n]) => !only.length || only.includes(n));
let failed = 0;
for (const [name, run] of jobs) {
  try { console.log(`${name}: ${await run()}`); }
  catch (e) { failed++; console.warn(`${name}: kept the previous copy (${e.message})`); }
}
if (failed === jobs.length) process.exitCode = 1;
