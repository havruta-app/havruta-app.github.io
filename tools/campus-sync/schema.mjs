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
export const countRows = (d) => Object.values(d?.courses ?? {}).reduce((n, r) => n + r.length, 0);

/** Last known good: a new file with under half the rows of the current one is more likely a broken source than news. */
export function keepsUp(next, current) {
  const a = countRows(next), b = countRows(current);
  if (a < 1) throw new Error("no rows");
  if (b && a < b / 2) throw new Error(`only ${a} rows, the current file has ${b}`);
}

/** Same content apart from the date: nothing to publish. */
export const sameData = (a, b) => !!a && !!b && JSON.stringify(a.courses) === JSON.stringify(b.courses) && JSON.stringify(a.source) === JSON.stringify(b.source);
