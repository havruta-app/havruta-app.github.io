/**
 * University systems outside Moodle that a student may let Havruta read deadlines from.
 * The addresses are fixed here: the list of selectors that is refreshed from the site can change where on a page to look,
 * never which sites are read. The selectors are data only; nothing in them is ever run as code.
 */
export const PORTALS = {
  "webcourse": ["https://webcourse.cs.technion.ac.il", "https://grades.cs.technion.ac.il"],
  "webwork": ["https://webwork.technion.ac.il"],
  "tau-portal": ["https://my.tau.ac.il", "https://www.ims.tau.ac.il"],
  "huji-portal": ["https://www.huji.ac.il", "https://wiki.cs.huji.ac.il", "https://www.cs.huji.ac.il"],
  "bgu-portal": ["https://bgu4u.bgu.ac.il", "https://bgu4u22.bgu.ac.il"],
  "haifa-portal": ["https://studapps.haifa.ac.il", "https://www.haifa.ac.il"],
};
export const MAX_PAGES = 8;
const MAX_TEXT = 3 * 1024 * 1024;
export const SELECTORS_URL = "https://havruta-app.github.io/campus-packs/selectors.json";

/** The page's address when it belongs to this system, else null. */
export function portalPage(source, url) {
  try {
    const u = new URL(url);
    return Object.hasOwn(PORTALS, source) && PORTALS[source].includes(u.origin) && !u.username && !u.password ? u.toString() : null;
  } catch { return null; }
}

const strings = (x, max) => Array.isArray(x) && x.length > 0 && x.length <= max && x.every((s) => typeof s === "string" && s.length > 0 && s.length <= 200);
/** A date pattern may name day, month and year, and must not be able to run for long (no repeated groups, no back references). */
function dateOk(p) {
  if (!/\(\?<d>/.test(p) || !/\(\?<m>/.test(p) || !/\(\?<y>/.test(p) || /\)[*+{]|\\[1-9]|\\k|\.\*|\.\+/.test(p)) return false;
  try { new RegExp(p, "i"); return true; } catch { return false; }
}
/** Throws nothing: true only for a complete, well-formed file. */
export function selectorsOk(s) {
  return s?.v === 1 && typeof s.portals === "object" && s.portals !== null && Object.keys(PORTALS).every((k) => {
    const p = s.portals[k];
    return p && Object.keys(p).every((f) => ["rows", "title", "due", "link", "dates"].includes(f)) && strings(p.rows, 10) && strings(p.title, 10) && strings(p.due, 10) && strings(p.link, 10) && strings(p.dates, 6) && p.dates.every(dateOk);
  });
}

/** One page, read with the student's own login in this browser. Any detour to another site means the login has ended. */
export async function readPage(source, url, signal, fetchImpl = fetch) {
  const page = portalPage(source, url);
  if (!page) return { error: "NOT_ALLOWED" };
  const get = (redirect) => fetchImpl(page, { credentials: "include", cache: "no-store", referrerPolicy: "no-referrer", redirect, signal });
  let res;
  try { res = await get("follow"); } catch (e) {
    // Being sent to a login site we may not read looks like a network error. Asking again without following tells them apart.
    if ((await get("manual").catch(() => null))?.type === "opaqueredirect") return { error: "LOGIN" };
    throw e;
  }
  if (!portalPage(source, res.url || page)) return { error: "LOGIN" };
  if (res.status === 401 || res.status === 403) return { error: "LOGIN" };
  if (!res.ok) return { error: `HTTP_${res.status}` };
  if ((Number(res.headers.get("content-length")) || 0) > MAX_TEXT) return { error: "TOO_BIG" };
  const text = await res.text();
  return text.length > MAX_TEXT ? { error: "TOO_BIG" } : { text, url: res.url || page };
}
