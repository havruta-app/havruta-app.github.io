/**
 * What a published campus file must look like. The app reads the same shape (src/campus/histograms.ts), so a file that
 * passes here is safe to publish, and one that does not never replaces the last good copy.
 *
 * histograms.json: { v:1, id, source:{ name, url, license }, updatedAt, courses: { "<code>": [row, …] } }
 * row: [semester "2026a", exam "final"|"a"|"b"|"c", students, passed|null, mean|null, median|null, min|null, max|null, buckets|0]
 * buckets: 10 counts, for 0-49, 50-59, 60-64, 65-69, 70-74, 75-79, 80-84, 85-89, 90-94, 95-100.
 * No names, no grades of a person: only counts of a whole class, and never of a class under MIN_STUDENTS.
 */
export const MIN_STUDENTS = 10;
export const EXAMS = ["final", "a", "b", "c"];
const num = (x, lo, hi) => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
const opt = (x, lo, hi) => x === null || num(x, lo, hi);
const text = (x, max) => typeof x === "string" && x.length > 0 && x.length <= max;

export function rowOk(r) {
  return Array.isArray(r) && r.length === 9 && /^\d{4}[abs]$/.test(r[0]) && EXAMS.includes(r[1]) && num(r[2], MIN_STUDENTS, 20000) && opt(r[3], 0, r[2])
    && opt(r[4], 0, 100) && opt(r[5], 0, 100) && opt(r[6], 0, 100) && opt(r[7], 0, 100)
    && (r[8] === 0 || (Array.isArray(r[8]) && r[8].length === 10 && r[8].every((n) => Number.isInteger(n) && n >= 0 && n <= 20000)));
}

/** Throws with a short reason. Returns the number of rows. */
export function checkHistograms(d, id) {
  if (!d || d.v !== 1 || d.id !== id) throw new Error("wrong version or id");
  if (!text(d.source?.name, 80) || !/^https:\/\//.test(d.source?.url ?? "") || !text(d.source?.license, 120)) throw new Error("no source credit");
  if (Number.isNaN(Date.parse(d.updatedAt))) throw new Error("no date");
  if (!d.courses || typeof d.courses !== "object") throw new Error("no courses");
  let n = 0;
  for (const [code, rows] of Object.entries(d.courses)) {
    if (!/^\d{5,9}$/.test(code)) throw new Error(`course code ${String(code).slice(0, 20)}`);
    if (!Array.isArray(rows) || !rows.length) throw new Error(`course ${code} is empty`);
    for (const r of rows) { if (!rowOk(r)) throw new Error(`bad row in ${code}: ${JSON.stringify(r).slice(0, 120)}`); n++; }
  }
  return n;
}
/**
 * staff.json: { v:1, id, updatedAt, names: [name, …], courses: { "<code>": { "2026a": [name number, …] } }, groups: { "<code>": [[name number, semester, students, mean], …] } }
 * Names of lecturers as their university publishes them with the course, without e-mails or any other detail.
 */
export function packStaff({ id, updatedAt, staff = {}, groups = {}, codes }) {
  const names = [], at = new Map();
  const no = (raw) => {
    const n = String(raw ?? "").replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069<>]/g, " ").replace(/\s+/g, " ").trim();
    if (n.length < 3 || n.length > 60 || /[@\d]/.test(n)) return -1;
    if (!at.has(n)) at.set(n, names.push(n) - 1);
    return at.get(n);
  };
  const courses = {}, gs = {};
  for (const code of Object.keys(staff).filter((c) => codes.has(c)).sort()) {
    const sems = Object.entries(staff[code]).sort(([a], [b]) => (a < b ? 1 : -1)).map(([s, who]) => [s, [...new Set(who.map(no))].filter((x) => x >= 0).slice(0, 12)]).filter(([, w]) => w.length);
    if (sems.length) courses[code] = Object.fromEntries(sems);
  }
  for (const code of Object.keys(groups).filter((c) => codes.has(c)).sort()) {
    const rows = groups[code].map(([n, s, c, m]) => [no(n), s, c, m]).filter((r) => r[0] >= 0);
    if (rows.length) gs[code] = rows;
  }
  return { v: 1, id, updatedAt, names, courses, groups: gs };
}
export function checkStaff(d, id) {
  if (!d || d.v !== 1 || d.id !== id || !Array.isArray(d.names)) throw new Error("staff: wrong version or id");
  if (!d.names.every((n) => text(n, 60) && !/[@\d<>]/.test(n))) throw new Error("staff: a name with more than a name in it");
  const who = (x) => Number.isInteger(x) && x >= 0 && x < d.names.length, sem = (s) => /^\d{4}[abs]$/.test(s);
  for (const [c, sems] of Object.entries(d.courses)) if (!/^\d{5,9}$/.test(c) || !Object.entries(sems).every(([s, w]) => sem(s) && Array.isArray(w) && w.every(who))) throw new Error(`staff: bad course ${c}`);
  for (const [c, rows] of Object.entries(d.groups)) if (!rows.every((r) => r.length === 4 && who(r[0]) && sem(r[1]) && num(r[2], MIN_STUDENTS, 20000) && num(r[3], 0, 100))) throw new Error(`staff: bad group in ${c}`);
}
export const countRows = (d) => Object.values(d?.courses ?? {}).reduce((n, r) => n + r.length, 0);

/** Last known good: a new file with under half the rows of the current one is more likely a broken source than news. */
export function keepsUp(next, current) {
  const a = countRows(next), b = countRows(current);
  if (a < 1) throw new Error("no rows");
  if (b && a < b / 2) throw new Error(`only ${a} rows, the current file has ${b}`);
}

/** Same content apart from the date: nothing to publish. */
export const sameData = (a, b) => !!a && !!b && JSON.stringify(a.courses) === JSON.stringify(b.courses) && JSON.stringify(a.source) === JSON.stringify(b.source);
