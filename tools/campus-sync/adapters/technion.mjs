/** Technion: the public "technion-histograms" repository (shown in CheeseFork). The numbers and the names of the lecturers; e-mails and pictures are not taken. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MIN_STUDENTS } from "../schema.mjs";

const REPO = "https://github.com/michael-maltsev/technion-histograms";
export const source = { name: "Technion Histograms / CheeseFork", url: REPO, license: "Public repository; numbers shown with credit" };
const KIND = { Finals: "final", Final_A: "a", Final_B: "b", Final_C: "c" };

/** "201401" is winter 2014-15: 01 winter, 02 spring, 03 summer. Ours carry the same starting year: "2014a". */
export function semester(s) {
  const m = /^(\d{4})0([123])$/.exec(s);
  return m ? `${m[1]}${"abs"[Number(m[2]) - 1]}` : null;
}
const n = (x, max = 100) => { const v = typeof x === "string" || typeof x === "number" ? Number(x) : NaN; return x !== "" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 10) / 10 : null; };

export function row(sem, kind, j) {
  const students = n(j?.students, 20000), pf = /^(\d+)\/(\d+)$/.exec(j?.passFail ?? "");
  if (!students || students < MIN_STUDENTS) return null;
  const passed = pf && Number(pf[1]) <= students ? Number(pf[1]) : null, mean = n(j.average), median = n(j.median);
  if (mean === null && median === null && passed === null) return null;
  return [sem, kind, Math.round(students), passed, mean, median, n(j.min), n(j.max), 0];
}

/** entries: [path, json text] pairs like "00140003/201401/Finals.json". */
export function build(entries, sinceYear) {
  const courses = {};
  for (const [path, body] of entries) {
    const m = /^(\d{8})\/(\d{6})\/(Finals|Final_[ABC])\.json$/.exec(path), sem = m && semester(m[2]);
    if (!sem || Number(sem.slice(0, 4)) < sinceYear) continue;
    let j; try { j = JSON.parse(body); } catch { continue; }
    const r = row(sem, KIND[m[3]], j);
    if (r) (courses[m[1]] ??= []).push(r);
  }
  return courses;
}

/** Who lectured in each semester, by name only: { code: { "2024a": [name, …] } }. Tutors are left out. */
export function buildStaff(entries, sinceYear) {
  const staff = {};
  for (const [path, body] of entries) {
    const m = /^(\d{8})\/(\d{6})\/Staff\.json$/.exec(path), sem = m && semester(m[2]);
    if (!sem || Number(sem.slice(0, 4)) < sinceYear) continue;
    let j; try { j = JSON.parse(body); } catch { continue; }
    const who = (Array.isArray(j) ? j : []).filter((x) => /^מרצה/.test(x?.title ?? "")).map((x) => x.name);
    if (who.length) (staff[m[1]] ??= {})[sem] = who;
  }
  return staff;
}

export async function collect({ sinceYear }) {
  const dir = mkdtempSync(join(tmpdir(), "th-"));
  try {
    const git = (...a) => execFileSync("git", ["-C", dir, ...a], { maxBuffer: 1 << 28, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, timeout: 600_000 });
    git("init", "-q"); git("remote", "add", "origin", REPO); git("config", "remote.origin.promisor", "true"); git("config", "remote.origin.partialclonefilter", "blob:limit=3k");
    git("fetch", "-q", "--depth", "1", "--filter=blob:limit=3k", "origin", "main"); // the pictures are larger, so they stay there
    const list = git("ls-tree", "-r", "FETCH_HEAD").split("\n").map((l) => /^\d+ blob ([0-9a-f]+)\t(\d{8}\/\d{6}\/(?:Final\w*|Staff)\.json)$/.exec(l)).filter(Boolean);
    const out = spawnSync("git", ["-C", dir, "cat-file", "--batch"], { input: list.map((m) => m[1]).join("\n") + "\n", maxBuffer: 1 << 28, env: { ...process.env, GIT_NO_LAZY_FETCH: "1" } }).stdout;
    const entries = [];
    let at = 0;
    for (const m of list) {
      const nl = out.indexOf(10, at), head = out.toString("utf8", at, nl).split(" ");
      if (head[1] !== "blob") { at = nl + 1; continue; }
      const size = Number(head[2]);
      entries.push([m[2], out.toString("utf8", nl + 1, nl + 1 + size)]);
      at = nl + 1 + size + 1;
    }
    return { source, courses: build(entries, sinceYear), staff: buildStaff(entries, sinceYear) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
