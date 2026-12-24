/**
 * Session mode: for Moodle sites that do not hand out an app token (the mobile service is off, or an old version).
 * Havruta then reads the student's own pages through the login the browser already has.
 *
 * What is kept: per approved site (chrome.storage.local) its address, the address of its "institutional login" button,
 * whether to stay connected, and whether a login is needed. The page key (sesskey) lives in chrome.storage.session, is
 * never given to a page and is taken out of every answer. Passwords and cookies are never read: the browser itself adds
 * the cookies to requests (credentials: "include").
 *
 * What can be asked is a fixed list: read-only functions and pages, on the approved site only.
 *
 * The browser's parts (tabs, storage, alarms, fetch, time) are passed in, so the rules can be tested without a browser.
 */
export const ALARM = "havruta:keepalive";
export const KEEPALIVE_MIN = 20;
export const COOLDOWN_MS = 2 * 60_000;
export const SILENT_MS = 10_000;
export const LOGIN_MS = 3 * 60_000;
const MAX_HTML = 8 * 1024 * 1024;

/** Moodle functions that only read (and core_session_touch, which only keeps the session open). */
export const AJAX = new Set([
  "core_session_touch",
  "core_course_get_enrolled_courses_by_timeline_classification",
  "core_calendar_get_action_events_by_timesort",
  "core_calendar_get_calendar_monthly_view",
  "core_courseformat_get_state",
  "mod_forum_get_discussion_posts",
]);
const PAGES = new Set([
  "/my/", "/my/index.php", "/my/courses.php", "/course/view.php", "/grade/report/user/index.php", "/calendar/view.php",
  "/mod/assign/index.php", "/mod/folder/view.php", "/mod/forum/index.php", "/mod/forum/view.php", "/mod/forum/discuss.php",
]);
const PARAMS = new Set(["id", "f", "d", "view", "section", "course", "p", "time"]);
const SSO = /\/auth\/(oidc|saml2|shibboleth|oauth2)\//;

/** The path of an address inside the site ("/my/"), or null when it is elsewhere. */
function inside(siteUrl, url) {
  try {
    const s = new URL(siteUrl), u = new URL(url), root = s.pathname.replace(/\/+$/, "");
    if (u.origin !== s.origin || u.username || u.password || !u.pathname.startsWith(`${root}/`)) return null;
    return { u, path: u.pathname.slice(root.length) };
  } catch { return null; }
}
export function pageAllowed(siteUrl, url) {
  const at = inside(siteUrl, url);
  return !!at && PAGES.has(at.path) && [...at.u.searchParams].every(([k, v]) => PARAMS.has(k) && /^[\w-]{0,40}$/.test(v));
}
export function fileAllowed(siteUrl, url) {
  const at = inside(siteUrl, url);
  if (!at) return false;
  if (/^\/pluginfile\.php\/./.test(at.path)) return true;
  const keys = [...at.u.searchParams.keys()].sort().join();
  return at.path === "/mod/resource/view.php" && keys === "id,redirect" && /^\d+$/.test(at.u.searchParams.get("id"));
}

/** The institutional login links on a Moodle page: this site only, without the one-time key some of them carry. */
export function ssoPath(siteUrl, url) {
  const at = inside(siteUrl, url);
  if (!at || !SSO.test(at.path) || /logout/i.test(at.path)) return null;
  at.u.searchParams.delete("sesskey");
  return `${at.path}${at.u.search}`;
}
/** The way out to the university's login site. The way back has a similar address (…/acs.php) and is good only once: not that. */
export function ssoStart(siteUrl, url, target) {
  try { return new URL(target).origin !== new URL(siteUrl).origin ? ssoPath(siteUrl, url) : null; } catch { return null; }
}
const unescape = (s) => s.replace(/&amp;/g, "&").replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
export function ssoLinks(siteUrl, html) {
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1/gi)) {
    let url;
    try { url = new URL(unescape(m[2]), `${siteUrl}/login/`).href; } catch { continue; }
    const path = ssoPath(siteUrl, url);
    if (path && !out.some((x) => x.path === path)) out.push({ path, url });
  }
  return out;
}

const isLogin = (path) => /^\/(login|auth)\//.test(path);
/** Who is logged in, from any Moodle page; null when nobody is (or only a guest). */
export function readIdentity(html) {
  const sesskey = /"sesskey"\s*:\s*"(\w+)"/.exec(html)?.[1] ?? /[?&;]sesskey=(\w+)/.exec(html)?.[1];
  if (!sesskey || /id=["']page-login-index["']|name=["']logintoken["']/i.test(html) || !/\/login\/logout\.php/i.test(html)) return null;
  const id = Number(/"userId"\s*:\s*"?(\d+)/.exec(html)?.[1] ?? /\bdata-user-?id=["'](\d+)["']/i.exec(html)?.[1] ?? /\/user\/(?:profile|view)\.php\?id=(\d+)/.exec(html)?.[1] ?? 0);
  if (id <= 1) return null; // 1 is Moodle's guest account
  const wwwroot = /"wwwroot"\s*:\s*"([^"]+)"/.exec(html)?.[1]?.replace(/\\\//g, "/");
  const text = (s) => unescape(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  const name = [
    /class=["'][^"']*\busertext\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
    /class=["'][^"']*\blogininfo\b[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*\/user\/[^>]*>([\s\S]*?)<\/a>/i,
    /class=["'][^"']*\buserinitials\b[^"']*["'][^>]*\btitle=["']([^"']+)/i,
    /<img\b[^>]*class=["'][^"']*\buserpicture\b[^"']*["'][^>]*\btitle=["']([^"']+)/i,
  ].map((re) => text(re.exec(html)?.[1] ?? "")).find(Boolean) ?? "";
  return { sesskey, id, fullname: name.slice(0, 120), wwwroot };
}
/** A page as it may leave the extension: without the keys that let a request act for the student. */
export const withoutKeys = (html) => html
  .replace(/("sesskey"\s*:\s*")\w+/g, "$1")
  .replace(/([?&;]sesskey=)\w+/g, "$1")
  .replace(/<input\b[^>]*\bname=["'](?:sesskey|logintoken)["'][^>]*>/gi, "");

export class Fail extends Error {
  constructor(code, detail = "", expired = false) { super(code); this.code = code; this.detail = detail; this.expired = expired; }
}
const expired = (code = "EXPIRED") => new Fail(code, "", true);
const LOGIN_CODES = /^(servicerequireslogin|invalidsesskey|requireloginerror|sessionerroruser|sessiontimeout|sessionexpired|forcepasswordchangenotice)$/;

export function createSessions({ chrome, fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), online = () => true }) {
  const local = chrome.storage.local, session = chrome.storage.session;
  const refreshing = new Map(), checking = new Map();
  let writes = Promise.resolve();

  const site = async (url) => (await local.get(`site:${url}`))[`site:${url}`];
  const sites = async () => Object.entries(await local.get(null)).filter(([k, v]) => k.startsWith("site:") && v?.siteUrl).map(([, v]) => v);
  /** One write after the other, so two answers arriving together don't undo each other. */
  const save = (url, patch) => (writes = writes.then(async () => {
    const old = await site(url);
    if (!old && !patch.siteUrl) return; // disconnected meanwhile
    await local.set({ [`site:${url}`]: { keepAlive: true, state: "ok", ...old, ...patch } });
  }).catch(() => {}));
  const setKey = (url, key) => session.set({ [`sk:${url}`]: key });
  const getKey = async (url) => (await session.get(`sk:${url}`))[`sk:${url}`] ?? "";
  const permitted = (url) => chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] });

  const get = (url, init = {}) => fetch(url, { credentials: "include", cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(30_000), ...init });

  /** One call to Moodle's own page functions. Throws Fail; "expired" when a login is what's missing. */
  async function ajaxOnce(url, method, args) {
    const key = await getKey(url);
    let res, body;
    try {
      res = await get(`${url}/lib/ajax/service.php?sesskey=${encodeURIComponent(key)}&info=${method}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([{ index: 0, methodname: method, args }]),
      });
      body = await res.json().catch(() => null);
    } catch { throw new Fail(online() ? "NETWORK" : "OFFLINE"); }
    const one = Array.isArray(body) ? body[0] : body;
    if (!one || typeof one !== "object") throw res.status === 401 || res.status === 403 ? expired(`HTTP_${res.status}`) : new Fail(res.ok ? "NOT_MOODLE" : `HTTP_${res.status}`);
    if (one.error) {
      const code = String(one.exception?.errorcode ?? one.errorcode ?? "").replace(/[^\w/-]/g, "").slice(0, 60);
      throw LOGIN_CODES.test(code) ? expired(code) : new Fail("MOODLE", code);
    }
    return one.data;
  }

  /** Is anyone logged in, as far as Moodle's functions can say? Used when a page could not be read at all. */
  async function probe(url) {
    try { await ajaxOnce(url, "core_session_touch", {}); return "ok"; }
    catch (e) { return e.expired ? "expired" : e.code === "NETWORK" || e.code === "OFFLINE" ? "network" : "unknown"; }
  }

  /** A page or file of the site. A login page instead of it, wherever it is, means the session ended. */
  async function load(url, target) {
    let res;
    try { res = await get(target); }
    catch {
      if (!online()) throw new Fail("OFFLINE");
      // Sent on to the university's login site, which the extension has no access to, looks the same as no network.
      const p = await probe(url);
      throw p === "expired" ? expired() : new Fail("NETWORK");
    }
    const at = inside(url, res.url || target);
    if (!at || isLogin(at.path)) { void res.body?.cancel?.().catch?.(() => {}); throw expired(); }
    if (res.status === 401 || res.status === 403) throw expired(`HTTP_${res.status}`);
    if (!res.ok) throw new Fail(`HTTP_${res.status}`);
    return res;
  }
  async function htmlOnce(url, target) {
    const res = await load(url, target);
    if (Number(res.headers?.get?.("content-length")) > MAX_HTML) throw new Fail("TOO_BIG");
    const html = await res.text();
    if (html.length > MAX_HTML) throw new Fail("TOO_BIG");
    if (/id=["']page-login-index["']/i.test(html)) throw expired();
    return { html, url: res.url || target };
  }

  /** Who is logged in now, asked from the home page; keeps the page key it finds. Null when a login is needed. */
  function identity(url) {
    if (!checking.has(url)) checking.set(url, (async () => {
      try {
        const id = readIdentity((await htmlOnce(url, `${url}/my/`)).html);
        if (id) await setKey(url, id.sesskey);
        return id;
      } catch (e) { if (e.expired) return null; throw e; }
    })().finally(() => checking.delete(url)));
    return checking.get(url);
  }

  /** Where to send a tab so the university logs the student in by itself: the institutional button, else the home page. */
  async function loginUrl(url, rec) {
    const home = `${url}/my/`;
    if (!rec?.sso || !ssoPath(url, `${url}${rec.sso}`)) return home;
    if (!rec.sso.startsWith("/auth/oauth2/")) return `${url}${rec.sso}`;
    // This kind of link carries a key that is good for one visit: take a new one from the login page.
    try {
      const res = await get(`${url}/login/index.php`);
      if (!inside(url, res.url || home)) return home;
      return ssoLinks(url, await res.text()).find((l) => l.path === rec.sso)?.url ?? home;
    } catch { return home; }
  }

  const closeTab = (id) => chrome.tabs.remove(id).catch(() => {});
  const tell = (tabId, url, state) => { if (tabId != null) chrome.tabs.sendMessage(tabId, { type: "havruta:session-event", siteUrl: url, state }).catch(() => {}); };

  async function renew(url, run) {
    const rec = await site(url);
    const { [`cool:${url}`]: last } = await session.get(`cool:${url}`);
    // A university that keeps asking for a login must not get a new tab every few seconds.
    // A click may still try after a quiet attempt: only it can bring the login to the front.
    if (last && now() - last.at < COOLDOWN_MS && (last.asked || !run.interactive)) throw new Fail("NEEDS_LOGIN");
    await session.set({ [`cool:${url}`]: { at: now(), asked: run.interactive } });
    let tab;
    try { tab = await chrome.tabs.create({ url: await loginUrl(url, rec ?? { sso: await onlySso(url) }), active: false }); }
    catch { throw new Fail("NO_WINDOW"); }
    await session.set({ [`tab:${url}`]: tab.id });
    const start = now();
    let shown = 0, looked = "", lookedAt = 0;
    try {
      for (;;) {
        await sleep(500);
        const t = await chrome.tabs.get(tab.id).catch(() => null);
        if (!t) throw new Fail("NEEDS_LOGIN"); // the student closed it
        // The address is visible only on the approved site: anywhere else the login is still going on.
        const at = t.url ? inside(url, t.url) : null;
        if (at && t.status === "complete" && !isLogin(at.path) && (t.url !== looked || now() - lookedAt > 5000)) {
          looked = t.url; lookedAt = now();
          const id = await identity(url);
          if (id) {
            await save(url, { state: "ok", at: now() });
            if (shown) { tell(run.tabId, url, "done"); if (run.tabId != null) chrome.tabs.update(run.tabId, { active: true }).catch(() => {}); }
            return id;
          }
        }
        if (!shown && now() - start >= SILENT_MS) {
          if (!run.interactive) throw new Fail("NEEDS_LOGIN");
          shown = now();
          await chrome.tabs.update(tab.id, { active: true });
          tell(run.tabId, url, "login");
        }
        if (shown && now() - shown >= LOGIN_MS) throw new Fail("NEEDS_LOGIN");
      }
    } catch (e) {
      if (shown) tell(run.tabId, url, "failed");
      if (e.code === "NEEDS_LOGIN") { await save(url, { state: "needs_reauth" }); await arm(); }
      throw e;
    } finally {
      await closeTab(tab.id);
      await session.remove(`tab:${url}`);
    }
  }
  /** One renewal per site at a time. A click that joins a quiet one turns it into one that may show the login. */
  function refresh(url, { interactive = false, tabId } = {}) {
    let r = refreshing.get(url);
    if (r) { if (interactive && !r.run.interactive) { r.run.interactive = true; r.run.tabId = tabId; } return r.done; }
    r = { run: { interactive, tabId } };
    r.done = renew(url, r.run).finally(() => refreshing.delete(url));
    refreshing.set(url, r);
    return r.done;
  }

  /** Runs a request; when the login is gone, renews it and asks once more. */
  async function run(url, task, who = {}) {
    try { return await task(); } catch (e) { if (!e.expired) throw e; }
    // Often only the page key changed (a new login elsewhere in the browser): the home page has the new one.
    const rec = await site(url);
    if (await identity(url)) {
      if (rec && rec.state !== "ok") { await save(url, { state: "ok", at: now() }); await arm(); }
    } else {
      if (rec?.state === "needs_reauth" && !who.interactive) throw new Fail("NEEDS_LOGIN");
      await refresh(url, who);
    }
    try { return await task(); } catch (e) { throw e.expired ? new Fail(e.code) : e; }
  }

  async function check(url) {
    if (!(await site(url))) throw new Fail("NOT_CONNECTED");
    if (!(await permitted(url))) throw new Fail("NO_PERMISSION");
  }
  async function ajax(url, method, args, who) {
    if (!AJAX.has(method)) throw new Fail("NOT_ALLOWED");
    await check(url);
    return run(url, () => ajaxOnce(url, method, args && typeof args === "object" ? args : {}), who);
  }
  async function html(url, target, who) {
    if (!pageAllowed(url, target)) throw new Fail("NOT_ALLOWED");
    await check(url);
    const r = await run(url, () => htmlOnce(url, target), who);
    return { html: withoutKeys(r.html), url: r.url };
  }
  /** The open answer of a file, for the caller to pass on in parts. */
  async function file(url, target, who) {
    if (!fileAllowed(url, target)) throw new Fail("NOT_ALLOWED");
    await check(url);
    const res = await run(url, () => load(url, target), who);
    const at = inside(url, res.url || target);
    if (!at || !/^\/pluginfile\.php\//.test(at.path)) { void res.body?.cancel?.().catch?.(() => {}); throw new Fail("NOT_A_FILE"); }
    let name = at.path.split("/").pop();
    try { name = decodeURIComponent(name); } catch { /* as it is */ }
    return { res, name };
  }

  /** The timer runs only while some site is connected this way and wants to stay so. */
  async function arm() {
    if (!chrome.alarms) return;
    const want = (await sites()).some((s) => s.keepAlive && s.state === "ok");
    const have = await chrome.alarms.get(ALARM);
    if (want && !have) await chrome.alarms.create(ALARM, { periodInMinutes: KEEPALIVE_MIN, delayInMinutes: KEEPALIVE_MIN });
    if (!want && have) await chrome.alarms.clear(ALARM);
  }
  async function keepAlive() {
    if (!online()) return;
    for (const s of await sites()) {
      if (!s.keepAlive || s.state !== "ok" || !(await permitted(s.siteUrl))) continue;
      const p = await probe(s.siteUrl);
      if (p === "network") continue;
      try {
        // "unknown": this Moodle has no such function; reading the home page keeps the session open too.
        if (p === "ok" || (await identity(s.siteUrl))) { await save(s.siteUrl, { at: now() }); continue; }
        await refresh(s.siteUrl);
      } catch { /* marked "needs a login" by renew(); the next click offers it */ }
    }
    await arm();
  }

  /** A site the student just approved and logged in to. */
  async function add(url, id, sso) {
    const old = await site(url);
    await setKey(url, id.sesskey);
    await session.remove(`cool:${url}`);
    await save(url, { siteUrl: url, state: "ok", at: now(), ...(sso ? { sso } : old?.sso ? {} : { sso: null }) });
    await arm();
  }
  /** The login button of a site, as a visitor sees it. Only when there is exactly one is it clear which to use. */
  async function onlySso(url) {
    try {
      const res = await get(`${url}/login/index.php`, { credentials: "omit" });
      if (!inside(url, res.url || `${url}/login/`)) return null;
      const links = ssoLinks(url, await res.text());
      return links.length === 1 ? links[0].path : null;
    } catch { return null; }
  }
  async function forget(url, keepPermission = false) {
    const rec = await site(url);
    if (!rec) return;
    writes = writes.then(() => local.remove(`site:${url}`)).catch(() => {});
    await writes;
    await session.remove([`sk:${url}`, `cool:${url}`]);
    const origin = new URL(url).origin;
    if (!keepPermission && !(await sites()).some((s) => new URL(s.siteUrl).origin === origin)) await chrome.permissions.remove({ origins: [`${origin}/*`] }).catch(() => {});
    await arm();
  }
  async function status(url) {
    const rec = await site(url);
    return rec ? { connected: true, state: rec.state, keepAlive: rec.keepAlive, at: rec.at ?? 0 } : { connected: false };
  }
  async function setKeepAlive(url, on) { await save(url, { keepAlive: !!on }); await arm(); return status(url); }
  /** Tabs left behind when the browser stopped the extension in the middle of a renewal. */
  async function sweep() {
    const all = await session.get(null);
    for (const [k, id] of Object.entries(all)) if (k.startsWith("tab:") && !refreshing.has(k.slice(4))) { await closeTab(id); await session.remove(k); }
  }

  return { ajax, html, file, identity, refresh, keepAlive, arm, add, forget, status, setKeepAlive, onlySso, loginUrl, site, sweep, get };
}

/**
 * Moodle's own ways to give the student an app token, tried once with the login that already exists:
 * the standard app page, the older "local_mobile" plugin, and the student's "Security keys" page.
 * `redirected(url)` resolves to the moodlemobile://token=… address the page sends to, or null.
 */
export async function rescueToken(siteUrl, { redirected, get, decode, signed, passport }) {
  for (const [path, service] of [["/admin/tool/mobile/launch.php", "moodle_mobile_app"], ["/local/mobile/launch.php", "local_mobile"]]) {
    const pass = passport();
    const link = await redirected(`${siteUrl}${path}?service=${service}&passport=${pass}&urlscheme=moodlemobile`).catch(() => null);
    let d = null;
    try { d = link ? decode(link) : null; } catch { /* not a token */ }
    if (d && signed(d.signature, siteUrl, pass)) return { token: d.token, via: service };
  }
  try {
    const res = await get(`${siteUrl}/user/managetoken.php`);
    const at = inside(siteUrl, res.url || `${siteUrl}/user/managetoken.php`);
    if (res.ok && at && at.path === "/user/managetoken.php") {
      const token = mobileKey(await res.text());
      if (token) return { token, via: "managetoken" };
    }
  } catch { /* no such page for students here */ }
  return null;
}
/**
 * The next app token for a site the student approved and is connected to, after the last one ended. Uses the login the
 * browser has; with `tab`, lets the university renew it in a background tab. Never shows a login by itself.
 */
export async function nextToken(sessions, siteUrl, { tab = false, permitted, rescue }) {
  if (!(await permitted(siteUrl))) throw new Fail("NO_PERMISSION");
  if (!(await sessions.identity(siteUrl))) {
    if (!tab) throw new Fail("NEEDS_LOGIN");
    await sessions.refresh(siteUrl);
  }
  const t = await rescue(siteUrl);
  if (!t) throw new Fail("NO_TOKEN");
  return t.token;
}
/** The key of the mobile service on Moodle's "Security keys" page. A switched-off service is shown dimmed: not that one. */
export function mobileKey(html) {
  for (const row of html.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (row.match(/<td\b[\s\S]*?<\/td>/gi) ?? []);
    if (cells.length < 2 || /dimmed_text/.test(cells[1])) continue;
    const text = cells.map((c) => c.replace(/<[^>]*>/g, " ").trim());
    if (/^[a-f0-9]{32}$/.test(text[0]) && /mobile/i.test(text[1])) return text[0];
  }
  return null;
}
