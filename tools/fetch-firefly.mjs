/**
 * Havruta's collector for colleges whose public "ידיעון" runs on the Firefly engine (yedion/fireflyweb.aspx):
 * Tel Aviv-Yafo Academic College, Braude, Emek Yezreel, Afeka, Colman, Reichman, Ono… One collector for all: the course list by first
 * letter (S_LOOK_FOR_NOSE_AB), then each course's timetable page (S_LOOK_FOR_NOSE). No login.
 *
 * Usage: node tools/fetch-firefly.mjs <out-dir> <site e.g. https://mtamn.mta.ac.il> [appname]
 */
import { createHash } from "node:crypto";
import { clean, combine, fetchRetry, pool, sleep, writeSource } from "./lib/timetable.mjs";

const ENT = { nbsp: " ", quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", "#39": "'" };
const text = (h) => clean(String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&(#?\w+);/g, (m, e) => ENT[e] ?? m));
const DAY = { "ראשון": 0, "שני": 1, "שלישי": 2, "רביעי": 3, "חמישי": 4, "שישי": 5 };
const SEM = { "א": 1, "ב": 2, "ג": 3, "קיץ": 3, 1: 1, 2: 2, 3: 3 };
const LABEL = { 1: "סמסטר א׳", 2: "סמסטר ב׳", 3: "סמסטר קיץ" };
const mins = (s) => { const m = /(\d{1,2}):(\d{2})/.exec(s); return m ? +m[1] * 60 + +m[2] : null; };

/** The letters the search offers, and the year in the page title ("תשפ"ז"). */
export function parseSearchPage(html) {
  const sel = /<select name="R1C2"[\s\S]*?<\/select>/.exec(html)?.[0] ?? "";
  const letters = [...sel.matchAll(/<option[^>]*value="([^"]+)"/g)].map((m) => m[1]);
  const year = /חיפוש קורסים במערכת\s+(תש[\u05d0-\u05ea"״']+)/.exec(text(html))?.[1] ?? "";
  const ys = /<select name="ChangeYear"[\s\S]*?<\/select>/.exec(html)?.[0] ?? "";
  const years = [...ys.matchAll(/<option[^>]*value="(\d{4})"[^>]*>([\s\S]*?)<\/option>/g)].map((m) => ({ year: +m[1], label: text(m[2]).replace(/^\d+\s*-\s*/, "") }));
  return { letters, year, years };
}
/** Our own name for a group, from what is public about it: the same meetings and teacher give the same name every week. */
const ownId = (type, cells) => `x${createHash("sha256").update([type, ...cells].join("|")).digest("hex").slice(0, 8)}`;
/** Course list of one letter → [{code, name}] (courses marked "לא נלמד" are left out) */
export function parseList(html) {
  const out = [];
  for (const m of html.matchAll(/<div class="col">\s*(\d{3,9})\s*<\/div>\s*<div class="col">([\s\S]*?)<\/div>\s*<div class="col">([\s\S]*?)<\/div>/g)) {
    if (/לא נלמד/.test(text(m[3]))) continue;
    out.push({ code: m[1], name: text(m[2]) });
  }
  return out;
}
/** A course's timetable page → {sem: parts[]} */
export function parseCourse(html) {
  const bySem = new Map();
  const seen = new Map(); // some colleges repeat one group number for a lecture and its tutorials
  const blocks = html.split(/קורס מסוג/).slice(1);
  for (const b of blocks) {
    const type = clean(text(b.slice(0, 200)).split(/[/\n]|קבוצה|מרצה הקורס/)[0]).replace(/^-\s*/, "").replace(/^סופי\s*-\s*/, "").replace(/^ציון סופי$/, "שיעור").replace("תירגול", "תרגול").replace("שעור", "שיעור") || "שיעור";
    // The group number is written out, or (Colman) only inside the "more details" button: -N<course>,-N1,-N1,-N<group>,-N<sub-group>.
    // Ono puts other numbers there too, which may identify a person: only a plain group number (year 2xx + 6 digits) is ever kept.
    const hidden = /S_CourseDetails"\s+data-arguments="-N\d+,-N\d*,-N\d*,-N(2[2-4]\d{7}),-N(\d*)/.exec(b);
    const num = /קבוצה\s*:\s*(\d+)/.exec(text(b.slice(0, 600)))?.[1] ?? (hidden ? hidden[1] + (Number(hidden[2]) ? `.${hidden[2]}` : "") : undefined);
    const lessonsBy = new Map();
    // the timetable: header "סמסטר | יום בשבוע | שעת התחלה | שעת סיום | מרצה | חדר לימוד", then 6 cells a meeting
    const cells = [...b.matchAll(/<div class="col">([\s\S]*?)<\/div>/g)].map((c) => text(c[1]));
    const h = cells.indexOf("סמסטר");
    const key = num ?? (h >= 0 ? ownId(type, cells.slice(h)) : null);
    if (!key) continue;
    const n = (seen.get(key) ?? 0) + 1; seen.set(key, n);
    const id = n === 1 ? key : `${key}-${n}`;
    const width = h >= 0 && cells[h + 5]?.startsWith("חדר") ? 6 : 5;
    for (let i = h < 0 ? cells.length : h + width; i + 4 <= cells.length; i += width) {
      const cols = cells.slice(i, i + width);
      const day = DAY[cols[1].replace(/^יום\s+/, "")], start = mins(cols[2]), end = mins(cols[3]);
      const sem = SEM[cols[0]];
      if (day == null || start == null || end == null || end <= start || !sem) continue;
      const l = { type, day, start, end };
      if (cols[5]) l.where = cols[5];
      if (cols[4]) l.who = cols[4];
      lessonsBy.set(sem, [...(lessonsBy.get(sem) ?? []), l]);
    }
    for (const [sem, lessons] of lessonsBy) bySem.set(sem, [...(bySem.get(sem) ?? []), { type, id, lessons }]);
  }
  return bySem;
}

async function main() {
  const [out, site, app] = process.argv.slice(2);
  if (!out || !site) throw new Error("usage: fetch-firefly.mjs <out> <site> [appname]");
  const base = `${site.replace(/\/$/, "")}/yedion/fireflyweb.aspx`;
  const q = (prg, args) => `${base}?${new URLSearchParams({ ...(app ? { appname: app } : {}), prgname: prg, ...(args ? { arguments: args } : {}) })}`;
  // No session: once a session has opened course pages, this site answers its course lists with nothing,
  // while every request on its own gets the full answer.
  // The site also blocks for a while after a burst (it answers with a ~100 byte page), so on such an answer wait and try again.
  const gap = Number(process.env.FF_GAP_MS ?? 300);
  let blocks = 0, cookie = "";
  const get = async (url, init = {}, tries = 5) => {
    for (let wait = 20000; ; wait *= 2) {
      await sleep(gap);
      const html = await (await fetchRetry(url, cookie ? { ...init, headers: { ...init.headers, Cookie: cookie } } : init, tries)).text();
      if (html.length > 1000) return html;
      if (wait > 320000) throw new Error("the site keeps blocking");
      blocks++; await sleep(wait);
    }
  };
  const front = parseSearchPage(await get(q("Enter_Search")));
  const { letters, years } = front;
  const now = new Date();
  let y = now.getUTCMonth() + 1 >= 8 ? now.getUTCFullYear() + 1 : now.getUTCFullYear(), year = front.year;
  // Reichman opens on an old year: choose this one, which the site remembers in a session cookie.
  const bare = (s) => s.replace(/["״'׳]/g, ""), wanted = years.find((o) => o.year === y), shown = years.find((o) => bare(o.label) === bare(year));
  if (wanted && bare(wanted.label) !== bare(year)) {
    const jar = new Map();
    const send = async (init = {}) => {
      const res = await fetchRetry(init.body ? base : q("Enter_Search"), { ...init, redirect: "manual", headers: { ...init.headers, ...(jar.size ? { Cookie: [...jar].map((c) => c.join("=")).join("; ") } : {}) } });
      for (const c of res.headers.getSetCookie()) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c) ?? []; if (k) jar.set(k, v); }
      await res.text();
    };
    await send(); await sleep(gap);
    await send({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...(app ? { APPNAME: app } : {}), PRGNAME: "Enter_Search", ARGUMENTS: "-A,,-A,ChangeYear", R1C19: "0", ChangeYear: String(y) }).toString() });
    cookie = [...jar].map((c) => c.join("=")).join("; ");
    year = parseSearchPage(await get(q("Enter_Search"))).year;
    if (bare(year) !== bare(wanted.label)) throw new Error(`could not switch the site to ${wanted.label} (it shows ${year})`);
  } else if (!wanted && shown) y = shown.year;
  if (Math.abs(y - now.getUTCFullYear()) > 1) throw new Error(`the site only offers ${year}`);
  if (letters.length < 10) throw new Error(`search page changed (${letters.length} letters)`);
  const list = new Map();
  const sems = { 1: [], 2: [], 3: [] };
  let missed = []; // courses whose page didn't load; tried again at the end
  const collect = async (c) => {
    try {
      for (const [sem, parts] of parseCourse(await get(q("S_LOOK_FOR_NOSE", `-N${c.code}`), {}, 2))) {
        sems[sem].push({ code: c.code, name: c.name, groups: combine(parts) });
      }
    } catch (e) { missed.push(c); console.warn(`  ! ${c.code}: ${e.message}`); }
  };
  for (const L of process.env.FF_LETTERS ? [...process.env.FF_LETTERS] : letters) { // FF_LETTERS=אב for a short trial
    const html = await get(base, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...(app ? { APPNAME: app } : {}), PRGNAME: "S_LOOK_FOR_NOSE_AB", ARGUMENTS: "R1C2", R1C2: L }).toString() });
    const fresh = parseList(html).filter((c) => !list.has(c.code));
    for (const c of fresh) list.set(c.code, c);
    if (process.env.FF_DEBUG) console.warn(`  ${L}: ${fresh.length}`);
    for (const c of fresh) await collect(c);
    await sleep(150);
  }
  // The site sometimes drops connections for some minutes: wait, then go over what was missed.
  for (let round = 1; round <= 3 && missed.length; round++) {
    const again = missed; missed = [];
    console.log(`  round ${round}: ${again.length} courses to try again`);
    await sleep(Number(process.env.FF_REST_MS ?? 180_000) * round);
    for (const c of again) await collect(c);
  }
  const failed = missed.length;
  if (list.size < 50 && !process.env.FF_LETTERS) throw new Error(`only ${list.size} courses`);
  console.log(`${site}: ${list.size} courses (${year})`);
  if (failed > list.size * 0.1) throw new Error(`${failed} of ${list.size} failed`);
  // a semester with only a handful of courses is not published yet
  const semesters = [1, 2, 3].filter((s) => sems[s].length >= Math.max(10, list.size * 0.03)).map((s) => ({ id: `${y}.${s}`, label: `${LABEL[s]} ${year}`.trim(), courses: sems[s] }));
  writeSource(out, site, semesters);
  console.log(`wrote ${semesters.map((s) => `${s.id}: ${s.courses.length}`).join(", ")}; ${failed} failed; waited out ${blocks} blocks`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
