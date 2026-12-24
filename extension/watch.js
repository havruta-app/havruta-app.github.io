/**
 * New grades and new assignments while Havruta is closed (off until the student turns it on).
 * The Moodle key is held in memory only (chrome.storage.session): it is gone when the browser closes, and comes back
 * when Havruta is opened. On disk there are only the numbers of items already seen. Never a grade: a notice says that
 * one was published, and in which course.
 */
export const WATCH_ALARM = "watch";
const INFO = "core_webservice_get_site_info";
const LIVE = "watch", SEEN = "watchSeen", EVERY_MIN = 30;
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
const num = (v) => Number.isInteger(v) && v > 0;

export function cleanWatch(raw) {
  const sites = (Array.isArray(raw?.sites) ? raw.sites : []).slice(0, 6).flatMap((s) => {
    try {
      const u = new URL(s.site);
      if (u.protocol !== "https:" || !/^[\w-]{10,200}$/.test(s.token) || !num(s.userId)) return [];
      const courses = (Array.isArray(s.courses) ? s.courses : []).slice(0, 15).flatMap((c) => (num(c?.id) ? [{ id: c.id, name: str(c.name, 100), route: /^#\/course\/[^\s?]{1,200}$/.test(c.route) ? c.route : "#/" }] : []));
      return courses.length ? [{ site: `${u.origin}${u.pathname}`.replace(/\/+$/, ""), token: s.token, userId: s.userId, courses }] : [];
    } catch { return []; }
  });
  const t = raw?.texts ?? {};
  return { sites, texts: Object.fromEntries(["grade", "assign", "many", "manyBody", "expired", "expiredBody"].map((k) => [k, str(t[k], 160)])) };
}

/** A grade counts once it has a value; graded again counts again. The value itself is not kept. */
export const gradeMarks = (items) => items.flatMap((i) => (i.itemtype !== "course" && i.itemtype !== "category" && i.graderaw != null && !i.gradeishidden ? [`${i.id}:${i.gradedategraded ?? 0}`] : []));
/** What was not there last time. A course that is read for the first time announces nothing. */
export const fresh = (before, now) => (before ? now.filter((x) => !before.includes(x)) : []);

export function createWatch({ chrome, fetchImpl = (...a) => fetch(...a), now = Date.now, random = Math.random, announce, renew = async () => null }) {
  const live = async () => (await chrome.storage.session.get(LIVE))[LIVE] ?? null;
  async function ask(s, fn, params) {
    const body = new URLSearchParams({ ...params, wstoken: s.token, wsfunction: fn, moodlewsrestformat: "json" });
    const res = await fetchImpl(`${s.site}/webservice/rest/server.php`, { method: "POST", body, credentials: "omit" });
    const json = await res.json();
    if (json?.errorcode === "invalidtoken") throw new Error("EXPIRED");
    if (json?.errorcode === "accessexception") {
      // Many sites say only this for an ended key. The basic call, open to every key, tells whether it is that.
      if (fn === INFO) throw new Error("EXPIRED");
      await ask(s, INFO, {});
    }
    if (json?.exception || json?.errorcode) throw new Error("REFUSED");
    return json;
  }
  async function readSite(s, seen, texts) {
    const found = [], key = (c) => `${s.site}|${s.userId}|${c.id}`;
    for (const c of s.courses) {
      try {
        const marks = gradeMarks((await ask(s, "gradereport_user_get_grade_items", { courseid: c.id, userid: s.userId })).usergrades?.[0]?.gradeitems ?? []);
        const k = `g|${key(c)}`;
        for (const m of fresh(seen[k], marks)) found.push({ id: `${k}|${m}`, title: texts.grade, body: c.name, route: `${c.route}?tab=grades` });
        seen[k] = marks;
      } catch (e) { if (e.message === "EXPIRED") throw e; }
    }
    try {
      const params = Object.fromEntries(s.courses.map((c, i) => [`courseids[${i}]`, c.id]));
      for (const r of (await ask(s, "mod_assign_get_assignments", params)).courses ?? []) {
        const c = s.courses.find((x) => x.id === r.id);
        if (!c) continue;
        const k = `a|${key(c)}`, ids = (r.assignments ?? []).map((a) => String(a.id));
        for (const id of fresh(seen[k], ids)) found.push({ id: `${k}|${id}`, title: texts.assign, body: `${str(r.assignments.find((a) => String(a.id) === id).name, 100)} · ${c.name}`, route: `${c.route}?tab=assignments` });
        // An assignment hidden for a while and shown again is not new.
        seen[k] = [...new Set([...(seen[k] ?? []), ...ids])].slice(-300);
      }
    } catch (e) { if (e.message === "EXPIRED") throw e; }
    return found;
  }
  /** The key ended: take the next one with the browser's login, if there is one and it is the same student. Opens nothing. */
  async function renewed(s) {
    try {
      const token = await renew(s.site);
      if (!token || (await ask({ ...s, token }, INFO, {})).userid !== s.userId) return false;
      s.token = token;
      return true;
    } catch { return false; }
  }
  let running = null;
  async function check() {
    const w = await live();
    if (!w?.sites.length) return 0;
    const seen = (await chrome.storage.local.get(SEEN))[SEEN] ?? {}, found = [], keep = [];
    for (const s of w.sites) {
      try {
        try { found.push(...await readSite(s, seen, w.texts)); }
        catch (e) {
          if (e.message !== "EXPIRED" || !(await renewed(s))) throw e;
          found.push(...await readSite(s, seen, w.texts));
        }
        keep.push(s);
      } catch (e) {
        if (e.message !== "EXPIRED") { keep.push(s); continue; }
        found.push({ id: `expired|${s.site}`, title: w.texts.expired, body: w.texts.expiredBody, route: "#/settings", local: true });
      }
    }
    // Turned off while reading: leave nothing behind.
    if (!(await live())) return 0;
    await chrome.storage.local.set({ [SEEN]: seen });
    await chrome.storage.session.set({ [LIVE]: { ...w, sites: keep, checkedAt: now() } });
    const news = found.filter((f) => !f.local);
    const show = news.length > 3 ? [{ id: "many", title: w.texts.many, body: w.texts.manyBody.replace("{n}", String(news.length)), route: "#/" }, ...found.filter((f) => f.local)] : found;
    for (const f of show) await announce(f);
    return news.length;
  }
  const checkNow = () => (running ??= check().finally(() => { running = null; }));
  return {
    checkNow, live,
    async set(raw) {
      const data = cleanWatch(raw), old = await live();
      await chrome.storage.session.set({ [LIVE]: { ...data, checkedAt: old?.checkedAt } });
      if (!(await chrome.alarms.get(WATCH_ALARM))) await chrome.alarms.create(WATCH_ALARM, { delayInMinutes: 1 + random() * 4, periodInMinutes: EVERY_MIN });
      return data.sites.length;
    },
    async off() { await chrome.storage.session.remove(LIVE); await chrome.storage.local.remove(SEEN); await chrome.alarms.clear(WATCH_ALARM); },
    /** Nights are left alone, for the student and for Moodle. */
    async tick() { const h = new Date(now()).getHours(); return h < 7 ? 0 : checkNow(); },
  };
}
