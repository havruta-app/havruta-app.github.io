/**
 * Havruta's own collector for Ben-Gurion University's public course offering
 * (bgu4u.bgu.ac.il "!app.ann", the university's public course search, no login).
 * Writes, per semester:  <out>/semesters.json, <out>/<YYYY-N>/index.json, <out>/<YYYY-N>/c/<id>.json
 * in the format src/schedule/bgu.ts reads. A semester the university has not published yet is skipped;
 * a semester whose run fails keeps the previous copy (the workflow copies <prev> first).
 *
 * Usage: node tools/fetch-bgu.mjs <out-dir> [YYYY-N ...]   (default: this academic year's 3 semesters + next fall)
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

const OUT = process.argv[2] ?? "bgu";
const URL_ANN = "https://bgu4u.bgu.ac.il/pls/scwp/!app.ann";
const UA = "Havruta timetable collector (+https://github.com/havruta-app/havruta-app.github.io)";
const CONCURRENCY = 3, PAUSE = 150;
const dec = new TextDecoder("windows-1255");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(form, tries = 6) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(URL_ANN, {
        method: "POST", body: new URLSearchParams(form).toString(), signal: AbortSignal.timeout(60_000),
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return dec.decode(await res.arrayBuffer());
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(Math.min(4000 * i, 30_000));
    }
  }
}

const ENT = { nbsp: " ", quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", "#39": "'" };
export const text = (h) => String(h ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&(#?\w+);/g, (m, e) => ENT[e] ?? (e[0] === "#" ? String.fromCharCode(Number(e.slice(1))) : m))
  .replace(/[ \t\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

/** Search results → [{id "201-1-1011", dept, level, num, name}] */
export function parseIndex(html) {
  const out = [];
  for (const m of html.matchAll(/goCourseSemester\('(\d+)','(\d+)','(\d+)','(\d+)','(\d+)'\)"?>([\s\S]*?)<\/a>/g)) {
    const [, dept, level, num, , , name] = m;
    out.push({ id: `${dept.padStart(3, "0")}-${level}-${num.padStart(4, "0")}`, dept, level, num, name: text(name) });
  }
  return [...new Map(out.map((c) => [c.id, c])).values()];
}

const DAY = { "א": 1, "ב": 2, "ג": 3, "ד": 4, "ה": 5, "ו": 6, "ש": 7 };
/** "זמני לימוד: יום א 14:00 - 16:00מקום לימוד: בניין … חדר 312אופן לימוד: …" → meeting */
export function parseMeeting(cell) {
  const s = text(cell);
  const m = /יום\s+([א-ו])'?\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/.exec(s.replace(/\n/g, " "));
  if (!m) return null;
  const place = /מקום לימוד:\s*([^\n]*?)\s*(?:אופן לימוד:|\n|$)/.exec(s)?.[1]?.replace(/\s+/g, " ").trim();
  return { day: DAY[m[1]], start: m[2], end: m[3], ...(place ? { place } : {}) };
}

/** A course page → {name, credits, groups, exams, prereq, dept, summary, label} */
export function parseCourse(html) {
  // the details list: <li><p class="key">שם הקורס:</p><p class="val">…</p></li>
  const fields = [];
  for (const m of html.matchAll(/<p class="key">([\s\S]*?)<\/p>\s*<p class="val">([\s\S]*?)<\/p>/g)) fields.push([text(m[1]), m[2]]);
  const field = (label) => text(fields.find(([k]) => k.includes(label))?.[1] ?? "");
  const h1 = text(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "");
  const label = /סמסטר\s+(.+?["״]\S)/.exec(h1)?.[1] ?? "";
  const name = field("שם הקורס:") || h1.replace(/^פרטי קורס בסמסטר\s+\S+\s+\S+\s*/, "");
  const credits = Number.parseFloat(field("נקודות זכות")) || null;

  // groups table: the one after "פרטי קבוצות לימוד"
  const groups = [];
  const gi = html.indexOf("פרטי קבוצות לימוד");
  if (gi >= 0) {
    const table = html.slice(gi, html.indexOf("</table>", gi));
    let cur = null;
    for (const row of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...row[1].matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)];
      if (!cells.length) continue;
      if (/scope="row"/.test(cells[0][1]) && cells.length >= 4) {
        const n = Number.parseInt(text(cells[0][2]), 10);
        if (!Number.isFinite(n)) { cur = null; continue; }
        cur = { n, type: text(cells[1][2]), lecturer: text(cells[2][2]) || null, meetings: [] };
        groups.push(cur);
        const mt = parseMeeting(cells[3][2]); if (mt) cur.meetings.push(mt);
      } else if (cur && cells.length === 1) {
        const mt = parseMeeting(cells[0][2]); if (mt) cur.meetings.push(mt);
      }
    }
  }
  // A tutorial "11" belongs to lecture "1" (the university's numbering): nest it, like the registration does.
  const top = [];
  for (const g of groups) {
    const parent = g.n >= 10 ? groups.find((p) => p !== g && p.n === Math.floor(g.n / 10) && p.type !== g.type) : null;
    if (parent) (parent.subs ??= []).push(g); else top.push(g);
  }

  const exams = {};
  const ei = html.indexOf("פרטי בחינה");
  if (ei >= 0) {
    const table = html.slice(ei, html.indexOf("</table>", ei));
    for (const row of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const c = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => text(x[1]));
      if (c.length < 3) continue;
      const when = /\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2})?/.exec(c[2])?.[0]?.replace(/\s+/, " ");
      if (!when) continue;
      if (/^א/.test(c[1]) && !exams.A) exams.A = when;
      else if (/^ב/.test(c[1]) && !exams.B) exams.B = when;
    }
  }
  const prereq = field("חובת קדם:");
  const dept = field("מחלקת אם:");
  const summary = field("תקציר:").slice(0, 700);
  return { name, credits, groups: top, exams, label, ...(prereq ? { prereq } : {}), ...(dept ? { dept } : {}), ...(summary ? { summary } : {}) };
}

const searchForm = (year, sem, level) => ({
  lang: "he", st: "a", step: "2", oc_course_name: "%", on_course_ins: "0", on_course_ins_list: "0",
  on_course_department: "", on_course_department_list: "", on_course_degree_level: level, on_course_degree_level_list: level,
  on_course: "", on_credit_points: "", on_hours: "", on_year: year, on_semester: sem,
  oc_lecturer_first_name: "", oc_lecturer_last_name: "", oc_start_time: "", oc_end_time: "", on_campus: "",
});
const courseForm = (c, year, sem) => ({
  lang: "he", st: "a", step: "3", rn_course_ins: "0", rn_course_department: c.dept, rn_course_degree_level: c.level,
  rn_course: c.num, rn_course_details: "", rn_year: year, rn_semester: sem, on_course_ins: "0", on_year: year,
  on_semester: sem, oc_course_name: "",
});

async function semester(id) {
  const [year, sem] = id.split("-");
  let list = [];
  for (const level of ["1", "2"]) list.push(...parseIndex(await post(searchForm(year, sem, level))));
  list = [...new Map(list.map((c) => [c.id, c])).values()];
  if (list.length < 50) return null; // not published yet
  const tmp = `${OUT}/.${id}.new`;
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(`${tmp}/c`, { recursive: true });
  const index = []; let label = "", failed = 0, done = 0;
  const queue = [...list];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let c; (c = queue.shift()); ) {
      try {
        const html = await post(courseForm(c, year, sem));
        if (html.includes("ORA-")) throw new Error("no data");
        const p = parseCourse(html);
        label ||= p.label;
        const { label: _l, ...data } = p;
        writeFileSync(`${tmp}/c/${c.id}.json`, JSON.stringify({ id: c.id, ...data, name: p.name || c.name }));
        index.push({ id: c.id, name: p.name || c.name, credits: p.credits, g: p.groups.length });
      } catch (e) {
        failed++; console.warn(`  ! ${id} ${c.id}: ${e.message}`);
      }
      if (++done % 200 === 0) console.log(`  ${id}: ${done}/${list.length}`);
      await sleep(PAUSE);
    }
  }));
  if (failed > list.length * 0.1) { rmSync(tmp, { recursive: true, force: true }); throw new Error(`${failed} of ${list.length} courses failed`); }
  index.sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(`${tmp}/index.json`, JSON.stringify({ semester: id, label, courses: index }));
  rmSync(`${OUT}/${id}`, { recursive: true, force: true });
  renameSync(tmp, `${OUT}/${id}`);
  console.log(`${id} (${label}): ${index.length} courses, ${failed} failed`);
  return { id, label: label || id, updated: new Date().toISOString().slice(0, 10) };
}

async function main() {
  const now = new Date();
  const ay = now.getUTCMonth() + 1 >= 8 ? now.getUTCFullYear() + 1 : now.getUTCFullYear(); // BGU year 2027 = 2026/27
  const ids = process.argv.slice(3).length ? process.argv.slice(3) : [`${ay}-1`, `${ay}-2`, `${ay}-3`, `${ay + 1}-1`];
  mkdirSync(OUT, { recursive: true });
  const semPath = `${OUT}/semesters.json`;
  let sems = existsSync(semPath) ? JSON.parse(readFileSync(semPath, "utf8")) : [];
  let ok = 0;
  for (const id of ids) {
    try {
      const s = await semester(id);
      if (!s) { console.log(`${id}: not published yet`); continue; }
      sems = [...sems.filter((x) => x.id !== s.id), s];
      ok++;
    } catch (e) { console.warn(`${id}: kept the previous copy (${e.message})`); }
  }
  // keep the 5 newest semesters that have files
  sems = sems.filter((s) => existsSync(`${OUT}/${s.id}/index.json`)).sort((a, b) => b.id.localeCompare(a.id));
  for (const old of sems.slice(5)) rmSync(`${OUT}/${old.id}`, { recursive: true, force: true });
  writeFileSync(semPath, JSON.stringify(sems.slice(0, 5), null, 1));
  if (!ok) process.exitCode = 1;
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
