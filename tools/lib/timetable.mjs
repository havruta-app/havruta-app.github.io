/**
 * Shared helpers for Havruta's catalog collectors (tools/fetch-*.mjs): build timetable groups and write
 * the static files src/schedule/static.ts reads (data/<src>/index.json and data/<src>/<sem>.json).
 */
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export const hm = (s) => { const m = /(\d{1,2}):(\d{2})/.exec(String(s)); return m ? +m[1] * 60 + +m[2] : null; };
export const UA = "Havruta timetable collector (+https://github.com/havruta-app/havruta-app.github.io)";

/** fetch with retries and back-off; returns the Response (ok) */
export async function fetchRetry(url, init = {}, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { ...init, headers: { "User-Agent": UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return res;
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(Math.min(3000 * 2 ** (i - 1), 30_000));
    }
  }
}

/** Run fn over items, a few at a time. */
export async function pool(items, n, fn, pause = 150) {
  const queue = items.map((x, i) => [x, i]); const out = new Array(items.length);
  await Promise.all(Array.from({ length: n }, async () => {
    for (let it; (it = queue.shift()); ) { out[it[1]] = await fn(it[0]); await sleep(pause); }
  }));
  return out;
}

/**
 * Registration options of one course: parts = [{type, id, lessons}], one to pick per type
 * (lecture, tutorial, lab…). Every combination becomes a group "1+11". Parts without hours are left out
 * when the same type has parts with hours.
 */
export function combine(parts, cap = 400) {
  const byType = new Map();
  for (const p of parts) byType.set(p.type, [...(byType.get(p.type) ?? []), p]);
  const lists = [...byType.values()].map((l) => { const t = l.filter((p) => p.lessons.length); return t.length ? t : l; });
  let combos = [[]];
  for (const l of lists) {
    const next = [];
    for (const a of combos) for (const p of l) { if (next.length >= cap) break; next.push([...a, p]); }
    combos = next;
  }
  if (!lists.length) return [];
  return combos.map((ps) => ({ id: ps.map((p) => p.id).join("+"), lessons: ps.flatMap((p) => p.lessons) }));
}

/** semesters: [{id "2027.1", label, courses: PlanCourse[]}] → files, swapped in at once */
export function writeSource(dir, site, semesters) {
  const tmp = `${dir}.new`;
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  for (const s of semesters) writeFileSync(`${tmp}/${s.id}.json`, JSON.stringify({ courses: s.courses }));
  writeFileSync(`${tmp}/index.json`, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), source: site,
    semesters: semesters.map((s) => ({ id: s.id, label: s.label, count: s.courses.length, ...(s.start ? { start: s.start } : {}), ...(s.end ? { end: s.end } : {}) })) }, null, 1));
  rmSync(dir, { recursive: true, force: true }); renameSync(tmp, dir);
}
