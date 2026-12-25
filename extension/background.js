/**
 * Havruta Moodle connector (MV3 service worker).
 *
 * Flow:
 *  1. The Havruta page asks (via content.js) for a token for siteUrl.
 *  2. We open connect.html, where the user sees the site and clicks Allow
 *     (a real user gesture, so we can request host permission for just that site).
 *  3. That tab navigates to Moodle's own mobile launch page
 *     (/admin/tool/mobile/launch.php). If needed, the user logs in there, SSO included.
 *  4. Moodle redirects to moodlemobile://token=BASE64(md5(wwwroot+passport):::TOKEN[:::PRIVATE]).
 *     We read that redirect with webRequest, verify the signature, and send the token
 *     only to the Havruta tab that asked. Nothing is stored or sent anywhere else.
 *
 * Moodle hands the token over in one of two ways (admin/tool/mobile/launch.php):
 *  - an HTTP redirect to <scheme>://token=… (most browsers), caught with webRequest;
 *  - an HTML page with <a id="launchapp" href="<scheme>://token=…"> clicked by script
 *    (after a "confirmed" SSO login, or for iOS user agents), read from the page with scripting.
 * The login may also end in another tab (some identity providers open one): any tab whose token
 * is signed with a pending request's one-time passport is accepted.
 *
 * It can also bring a submitted file to the grading screen (see sendFile below), and read the deadlines page of a
 * university system the student connected (see readPortal below).
 *
 * For Moodle sites that give no token at all, it can read the student's own pages with the login the browser already
 * has, after a separate approval (see session.js).
 *
 * All state of a login in progress lives in chrome.storage.session so the worker can be suspended mid-login (2FA can take minutes).
 */
import { decodeTokenUrl, signedFor } from "./token.js";
import { MAX_PAGES, PORTALS, readPage, portalPage, selectorsOk, SELECTORS_URL } from "./portals.js";
import { launchUrl, logoutUrl, nextStep, pageKind, ssoBack } from "./relogin.js";
import { createReminders, REMIND_ALARM } from "./reminders.js";
import { createWatch, WATCH_ALARM } from "./watch.js";
import { cleanPhone, isFirefox, phoneAccess, sendPush } from "./webpush.js";
import { ALARM, createSessions, nextToken, rescueToken, ssoPath, ssoStart } from "./session.js";
export { parseLaunchRedirect, siteVariants } from "./token.js";

const APP_ORIGINS = ["https://havruta-app.github.io"];
const isLocal = (u) => ["localhost", "127.0.0.1"].includes(u.hostname);
const TIMEOUT_MS = 10 * 60 * 1000;

function appAllowed(senderUrl) {
  try {
    const u = new URL(senderUrl);
    if (isLocal(u)) return true;
    // The organization site serves only Havruta, at the root: the origin alone identifies it.
    return APP_ORIGINS.includes(u.origin);
  } catch {
    return false;
  }
}

export function normaliseSite(siteUrl) {
  const u = new URL(siteUrl);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && isLocal(u))) throw new Error("HTTPS_REQUIRED");
  return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
}

/**
 * A submitted file for the grading screen. Moodle forbids showing its files inside other sites, so the Havruta page
 * asks for the bytes. Only for Havruta pages, only token-protected file addresses of a Moodle site the user allowed,
 * without cookies. The bytes go straight back to the tab that asked; nothing is stored or logged.
 */
const MAX_FILE = 50 * 1024 * 1024;
export function fileUrlAllowed(url) {
  try {
    const u = new URL(url);
    return (u.protocol === "https:" || (u.protocol === "http:" && isLocal(u))) && /\/webservice\/pluginfile\.php\//.test(u.pathname);
  } catch { return false; }
}
/** An encrypted attachment in Google Drive: this one address, with a file id and nothing else. */
export const CLOUD = "https://drive.usercontent.google.com";
export const cloudUrlAllowed = (url) => typeof url === "string" && /^https:\/\/drive\.usercontent\.google\.com\/download\?id=[\w-]{10,200}&export=download$/.test(url);
function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function sendFile(port, url, signal) {
  if (!port.sender?.tab || !appAllowed(port.sender.url) || !(fileUrlAllowed(url) || cloudUrlAllowed(url))) return port.postMessage({ error: "NOT_ALLOWED" });
  const origin = new URL(url).origin;
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) return port.postMessage({ error: "NO_PERMISSION" });
  const res = await fetch(url, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal });
  if (new URL(res.url).origin !== origin) return port.postMessage({ error: "REDIRECTED" });
  if (!res.ok) return port.postMessage({ error: `HTTP_${res.status}` });
  const size = Number(res.headers.get("content-length")) || 0;
  if (size > MAX_FILE) return port.postMessage({ error: "TOO_BIG" });
  port.postMessage({ head: { type: res.headers.get("content-type") ?? "", size } });
  await passOn(port, res);
}
async function passOn(port, res) {
  const reader = res.body.getReader();
  for (let got = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > MAX_FILE) { void reader.cancel(); return port.postMessage({ error: "TOO_BIG" }); }
    port.postMessage({ chunk: toBase64(value) });
  }
  port.postMessage({ done: true });
}
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "havruta:file") return;
  const ctl = new AbortController();
  port.onDisconnect.addListener(() => ctl.abort());
  port.onMessage.addListener((m) => {
    // The error never carries the address: it contains the token.
    (m?.siteUrl ? sendSessionFile(port, m) : sendFile(port, m?.url, ctl.signal)).catch(() => { try { port.postMessage({ error: "NETWORK" }); } catch { /* the tab is gone */ } });
  });
});

const sessions = createSessions({ chrome, fetch: (...a) => fetch(...a), online: () => navigator.onLine !== false });
const reminders = createReminders({ chrome });
const PHONE = "phone", USES = "uses";
const phone = async () => (await chrome.storage.local.get(PHONE))[PHONE] ?? null;
const accessFor = (p) => phoneAccess(`${new URL(p.endpoint).origin}/*`, isFirefox(chrome.runtime));
/** To the student's phone, if one is connected. A phone that disconnected, or whose approval was taken back, is forgotten. */
async function toPhone(message) {
  const p = await phone();
  if (!p) return "none";
  const r = (await chrome.permissions.contains(accessFor(p))) ? await sendPush(p, message) : "gone";
  if (r === "gone") await chrome.storage.local.remove(PHONE);
  return r;
}
const watch = createWatch({
  chrome,
  renew: (site) => newToken(site, false),
  announce: async (f) => {
    if (await reminders.allowed()) await reminders.show(f);
    if (!f.local) await toPhone({ title: f.title, body: f.body, url: f.route });
  },
});
/** Which of the two uses notifications; when neither does, the permission is given back. */
async function uses(change) {
  const now = { ...(await chrome.storage.local.get(USES))[USES], ...change };
  await chrome.storage.local.set({ [USES]: now });
  if (!now.remind && !now.watch) await chrome.permissions.remove({ permissions: ["notifications"] }).catch(() => {});
}
async function status() {
  const w = await watch.live(), p = await phone(), on = (await chrome.storage.local.get(USES))[USES] ?? {};
  return { ok: true, remind: !!on.remind, watch: !!on.watch, watching: !!w?.sites.length, checkedAt: w?.checkedAt ?? 0, phone: !!p };
}
async function connectPhone(p, tab) {
  await chrome.storage.local.set({ [PHONE]: p.phone });
  const r = await toPhone(p.hello);
  if (r !== "ok") await chrome.storage.local.remove(PHONE);
  if (tab != null) await chrome.tabs.sendMessage(tab, { type: "havruta:session-event", phone: r }).catch(() => {});
  return r;
}
const failure = (e) => ({ ok: false, error: e?.code ?? "NETWORK", ...(e?.detail ? { detail: e.detail } : {}) });
/** A course file, read with the browser's own login. Same rules as above: only to the tab that asked, nothing kept. */
async function sendSessionFile(port, m) {
  if (!port.sender?.tab || !appAllowed(port.sender.url)) return port.postMessage({ error: "NOT_ALLOWED" });
  let f;
  try { f = await sessions.file(normaliseSite(m.siteUrl), m.url, { interactive: m.interactive === true, tabId: port.sender.tab.id }); }
  catch (e) { return port.postMessage({ error: failure(e).error }); }
  const size = Number(f.res.headers.get("content-length")) || 0;
  if (size > MAX_FILE) { void f.res.body?.cancel(); return port.postMessage({ error: "TOO_BIG" }); }
  port.postMessage({ head: { type: f.res.headers.get("content-type") ?? "", size, name: f.name } });
  await passOn(port, f.res);
}

/** What a Havruta page may ask about a site connected in session mode. */
const SESSION = {
  MOODLE_SESSION_AJAX: async (site, m, who) => ({ data: await sessions.ajax(site, m.method, m.args, who) }),
  MOODLE_SESSION_FETCH_HTML: (site, m, who) => sessions.html(site, m.url, who),
  MOODLE_SESSION_STATUS: (site) => sessions.status(site),
  MOODLE_SESSION_KEEPALIVE: (site, m) => sessions.setKeepAlive(site, m.on === true),
  MOODLE_SESSION_FORGET: async (site, m) => { await sessions.forget(site, m.on === true); return {}; },
  /** Normal token sites: the token ended, take the next one. */
  MOODLE_TOKEN_RENEW: async (site, m) => ({ token: await newToken(site, m.tab === true) }),
};

/** Moodle's token redirect, seen on a request of our own instead of in a tab. */
function redirected(url) {
  return new Promise((resolve) => {
    let link = null;
    const seen = (d) => { if (/^[a-z][a-z0-9+.-]*:\/\/token=/i.test(d.redirectUrl)) link = d.redirectUrl; };
    chrome.webRequest.onBeforeRedirect.addListener(seen, { urls: [`${new URL(url).origin}/*`], types: ["xmlhttprequest", "other"] });
    sessions.get(url, { signal: AbortSignal.timeout(12_000) })
      .then(async (r) => { link ??= /href=["']([a-z][a-z0-9+.-]*:\/\/token=[^"']+)/i.exec(await r.text())?.[1] ?? null; })
      .catch(() => { /* the browser can't follow that address: expected */ })
      .finally(() => setTimeout(() => { chrome.webRequest.onBeforeRedirect.removeListener(seen); resolve(link); }, 50));
  });
}

const rescue = (siteUrl) => rescueToken(siteUrl, {
  redirected, get: sessions.get, decode: decodeTokenUrl, signed: signedFor, passport: () => String(crypto.getRandomValues(new Uint32Array(1))[0]),
});
const newToken = (siteUrl, tab) => nextToken(sessions, siteUrl, { tab, rescue, permitted: (u) => chrome.permissions.contains({ origins: [`${new URL(u).origin}/*`] }) });

/** Session mode, after the approval: log in if needed, try for a normal token once more, else keep the site as a session. */
async function startSession(req, tabId) {
  req.launchTabId = tabId;
  const id = await sessions.identity(req.siteUrl).catch(() => null);
  if (id) return completeSession(req, id);
  const rec = await sessions.site(req.siteUrl);
  req.sso = rec?.sso ?? (await sessions.onlySso(req.siteUrl));
  await setReq(req);
  await chrome.tabs.update(tabId, { url: rec?.sso ? await sessions.loginUrl(req.siteUrl, rec) : `${req.siteUrl}/my/` });
}
const completing = new Set();
async function completeSession(req, id) {
  if (completing.has(req.id)) return;
  completing.add(req.id);
  try {
    let siteUrl = req.siteUrl;
    try { const w = normaliseSite(id.wwwroot); if (new URL(w).origin === new URL(siteUrl).origin) siteUrl = w; } catch { /* the address as typed */ }
    const known = await sessions.site(siteUrl);
    const token = known ? null : await rescue(siteUrl);
    await sessions.add(siteUrl, id, req.sso);
    await finish(req, { ok: true, session: true, siteUrl, user: { id: id.id, fullname: id.fullname }, token: token?.token });
  } finally { completing.delete(req.id); }
}
async function sessionTab(tabId, url) {
  const req = await findByLaunchTab(tabId);
  if (!req?.session || !url.startsWith(`${req.siteUrl}/`) || /\/(login|auth)\//.test(new URL(url).pathname)) return;
  const id = await sessions.identity(req.siteUrl).catch(() => null);
  if (id) await completeSession((await getReq(req.id)) ?? req, id);
}
/** The button the student chose on the login page: used later to renew the login without asking. */
async function noteSso(tabId, url, target) {
  const req = await findByLaunchTab(tabId);
  const path = req?.session ? ssoStart(req.siteUrl, url, target) : null;
  if (path && path !== req.sso) await setReq({ ...req, sso: path });
}

/**
 * The pages a student asked to read deadlines from. The text goes to the content script of the same tab, which takes out
 * titles, dates and links only (portal-engine.js). Nothing of it is stored or logged.
 */
async function selectors() {
  const { sel } = await chrome.storage.session.get("sel");
  if (sel && Date.now() - sel.at < 24 * 3600e3) return sel.data;
  let data = null;
  try {
    const r = await fetch(SELECTORS_URL, { credentials: "omit", cache: "no-cache", signal: AbortSignal.timeout(8000) }), j = r.ok ? await r.json() : null;
    if (selectorsOk(j)) data = j;
  } catch { /* offline: the copy inside the extension */ }
  data ??= await (await fetch(chrome.runtime.getURL("selectors.json"))).json();
  await chrome.storage.session.set({ sel: { at: Date.now(), data } });
  return data;
}
async function readPortal(source, pages) {
  if (!Object.hasOwn(PORTALS, source) || !Array.isArray(pages) || !pages.length || pages.length > MAX_PAGES || !pages.every((p) => portalPage(source, p))) return { error: "NOT_ALLOWED" };
  const origins = [...new Set(pages.map((p) => `${new URL(p).origin}/*`))];
  if (!(await chrome.permissions.contains({ origins }))) return { error: "NO_PERMISSION" };
  const rules = (await selectors()).portals[source], out = [];
  for (const p of pages) out.push(await readPage(source, p, AbortSignal.timeout(25_000)).catch(() => ({ error: "NETWORK" })));
  return { rules, pages: out };
}

const store = chrome.storage.session;
const getReq = async (id) => (await store.get(`req:${id}`))[`req:${id}`];
const setReq = (req) => store.set({ [`req:${req.id}`]: req });
const delReq = (id) => store.remove(`req:${id}`);

async function pending() {
  const all = await store.get(null);
  return Object.values(all).filter((r) => r && r.id && r.siteUrl);
}

async function findByLaunchTab(tabId) {
  return (await pending()).find((r) => r.launchTabId === tabId);
}

async function reply(req, payload) {
  try {
    await chrome.tabs.sendMessage(req.replyTabId, { type: "havruta:token-result", requestId: req.requestId, ...payload });
  } catch (e) {
    console.warn("Havruta tab is gone", e);
  }
}

async function finish(req, payload, { closeLaunchTab = true } = {}) {
  await delReq(req.id);
  await reply(req, payload);
  if (closeLaunchTab && req.launchTabId) chrome.tabs.remove(req.launchTabId).catch(() => {});
  chrome.tabs.update(req.replyTabId, { active: true }).catch(() => {});
}

/**
 * In the approval page's tab, or in a new one. The passport is saved *before* the page opens, so a fast redirect is
 * recognised by its signature. A new tab opens straight at the address: an empty tab that is sent on at once sometimes stays empty.
 */
async function startLaunch(req, tabId, openerTabId) {
  req.passport = String(crypto.getRandomValues(new Uint32Array(1))[0]);
  req.launchTabId = tabId;
  await setReq(req);
  if (tabId) return void (await chrome.tabs.update(tabId, { url: launchUrl(req) }));
  const tab = await chrome.tabs.create({ url: launchUrl(req), openerTabId });
  if (!(await getReq(req.id))) return; // the key is already here
  await setReq({ ...req, launchTabId: tab.id });
  void inTurn(tab.id, () => readLaunchPage(tab.id)); // it may have loaded before we knew its number
}

/** One thing at a time for each tab: two "loaded" events in a row must not act twice, and none may get lost. */
const queue = new Map();
function inTurn(tabId, job) {
  const next = (queue.get(tabId) ?? Promise.resolve()).then(job).catch(() => {});
  queue.set(tabId, next);
  void next.then(() => { if (queue.get(tabId) === next) queue.delete(tabId); });
  return next;
}
/** The app login did not hand over a key: renew the login by itself (relogin.js), or say that this site refuses. */
async function step(tabId, at, logoutHref) {
  const req = await findByLaunchTab(tabId);
  if (!req || req.session || req.files) return;
  const sso = (at === "blocked" && !req.step) || req.step === "logout" ? ssoBack(req, req.sso ?? (await sessions.site(req.siteUrl))?.sso ?? (await sessions.onlySso(req.siteUrl))) : null;
  const logout = logoutUrl(req.siteUrl, logoutHref);
  const next = nextStep(req, at, { sso: !!sso, logout: !!logout });
  if (!next) return;
  if (next === "fail") return finish(req, { ok: false, error: "LAUNCH_BLOCKED" });
  const last = req.step === "logout";
  await setReq({ ...req, step: last ? "last" : next === "launch" ? req.step : next, out: req.out || (at === "blocked" && !req.step && !logout), homed: req.homed || (next === "launch" && !last) });
  await chrome.tabs.update(tabId, { url: next === "sso" ? sso : next === "logout" ? logout : launchUrl(req) }).catch(() => {});
  // Some universities end their own login too and stay on a page of theirs, which the extension cannot see.
  if (next === "logout") setTimeout(() => void inTurn(tabId, async () => { if ((await getReq(req.id))?.step === "logout") await step(tabId, "out"); }), 6000);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (Object.hasOwn(SESSION, msg?.type)) {
      if (!sender.tab || !appAllowed(sender.url)) return sendResponse({ ok: false, error: "NOT_ALLOWED" });
      try { return sendResponse({ ok: true, ...(await SESSION[msg.type](normaliseSite(msg.siteUrl), msg, { interactive: msg.interactive === true, tabId: sender.tab.id })) }); }
      catch (e) { return sendResponse(failure(e)); }
    }

    if (msg?.type === "havruta:request-token" || msg?.type === "havruta:request-access" || msg?.type === "MOODLE_SESSION_LOGIN") {
      const session = msg.type === "MOODLE_SESSION_LOGIN";
      const files = msg.type === "havruta:request-access";
      if (!sender.tab || !appAllowed(sender.url)) return sendResponse({ ok: false, error: "NOT_ALLOWED" });
      let siteUrl;
      try { siteUrl = normaliseSite(msg.siteUrl); } catch (e) { return sendResponse({ ok: false, error: e.message }); }
      for (const old of await pending()) if (Date.now() - old.created > TIMEOUT_MS) await delReq(old.id);
      const id = crypto.randomUUID();
      const req = { id, siteUrl, requestId: msg.requestId, replyTabId: sender.tab.id, created: Date.now(), files, session, sso: ssoPath(siteUrl, `${siteUrl}${typeof msg.sso === "string" ? msg.sso : ""}`), portal: files && msg.portal === true, cloud: files && msg.cloud === true && siteUrl === CLOUD };
      await setReq(req);
      // Already approved this Moodle site before: skip the approval page and go straight to Moodle.
      // Session mode has its own approval, also where the site itself was approved for something else.
      if ((await chrome.permissions.contains({ origins: [`${new URL(siteUrl).origin}/*`] })) && (!session || (await sessions.site(siteUrl)))) {
        if (files) { await finish(req, { ok: true }); return sendResponse({ ok: true }); }
        if (session) await startSession(req, (await chrome.tabs.create({ url: "about:blank", openerTabId: sender.tab.id })).id);
        else await startLaunch(req, undefined, sender.tab.id);
      } else {
        await chrome.tabs.create({ url: chrome.runtime.getURL(`connect.html?id=${id}`), openerTabId: sender.tab.id });
      }
      return sendResponse({ ok: true });
    }

    // Reminders for when Havruta is closed (reminders.js). The approval page asks the browser for notifications.
    if (msg?.type === "havruta:reminders") {
      if (!sender.tab || !appAllowed(sender.url)) return sendResponse({ ok: false, error: "NOT_ALLOWED" });
      const page = new URL(sender.url);
      await reminders.from(`${page.origin}${page.pathname}`);
      if (msg.what === "status") return sendResponse(await status());
      if (msg.what === "phone") {
        if (msg.off) { const p = await phone(); await chrome.storage.local.remove(PHONE); if (p) await chrome.permissions.remove(accessFor(p)).catch(() => {}); return sendResponse({ ok: true }); }
        if (msg.test) return sendResponse({ ok: true, phone: await toPhone(msg.test) });
        const p = cleanPhone(msg.phone);
        if (!p) return sendResponse({ ok: false, error: "BAD_PHONE" });
        const wait = { phone: p, hello: { title: String(msg.hello?.title ?? "").slice(0, 120), body: String(msg.hello?.body ?? "").slice(0, 200), url: "#/" } };
        const origin = `${new URL(p.endpoint).origin}/*`;
        if (await chrome.permissions.contains(accessFor(p))) return sendResponse({ ok: true, phone: await connectPhone(wait) });
        await chrome.storage.session.set({ phoneWait: wait });
        await chrome.tabs.create({ url: chrome.runtime.getURL(`remind.html?for=phone&tab=${sender.tab.id}&origin=${encodeURIComponent(origin)}`), openerTabId: sender.tab.id });
        return sendResponse({ ok: false, error: "NEEDS_PERMISSION" });
      }
      const isWatch = msg.what === "watch";
      if (msg.off) { await (isWatch ? watch : reminders).off(); await uses(isWatch ? { watch: false } : { remind: false }); return sendResponse({ ok: true }); }
      if (!(await reminders.allowed())) {
        if (msg.ask) await chrome.tabs.create({ url: chrome.runtime.getURL(`remind.html?for=${isWatch ? "watch" : "remind"}&tab=${sender.tab.id}`), openerTabId: sender.tab.id });
        return sendResponse({ ok: false, error: "NEEDS_PERMISSION" });
      }
      if (msg.ask) return sendResponse({ ok: true });
      if (isWatch) { if (msg.data) { await watch.set(msg.data); await uses({ watch: true }); } if (msg.now) void watch.checkNow().catch(() => {}); }
      else { await reminders.set(msg.items, msg.next); await uses({ remind: true }); }
      return sendResponse({ ok: true });
    }
    // The toolbar button (popup.js).
    if (msg?.type === "havruta:popup") {
      if (sender.tab || !String(sender.url).startsWith(chrome.runtime.getURL("popup.html"))) return sendResponse({ ok: false });
      if (typeof msg.open === "string" && msg.open.startsWith("#/")) { await reminders.open(msg.open); return sendResponse({ ok: true }); }
      if (msg.check) await watch.checkNow().catch(() => {});
      return sendResponse({ ...(await status()), next: (await reminders.load()).next.filter((r) => r.due > Date.now()).slice(0, 5) });
    }
    if (msg?.type === "havruta:reminders-answer") {
      if (!String(sender.url).startsWith(chrome.runtime.getURL("remind.html"))) return sendResponse({ ok: false });
      if (msg.what === "phone") {
        const { phoneWait } = await chrome.storage.session.get("phoneWait");
        await chrome.storage.session.remove("phoneWait");
        if (msg.on === true && phoneWait) await connectPhone(phoneWait, msg.tab);
        else await chrome.tabs.sendMessage(msg.tab, { type: "havruta:session-event", phone: "cancelled" }).catch(() => {});
      } else await chrome.tabs.sendMessage(msg.tab, { type: "havruta:session-event", reminders: msg.on === true }).catch(() => {});
      chrome.tabs.update(msg.tab, { active: true }).catch(() => {});
      if (sender.tab) chrome.tabs.remove(sender.tab.id).catch(() => {});
      return sendResponse({ ok: true });
    }

    if (msg?.type === "havruta:portal-fetch" || msg?.type === "havruta:portal-disconnect") {
      if (!sender.tab || !appAllowed(sender.url)) return sendResponse({ error: "NOT_ALLOWED" });
      if (msg.type === "havruta:portal-fetch") return sendResponse(await readPortal(msg.source, msg.pages).catch(() => ({ error: "NETWORK" })));
      if (!Object.hasOwn(PORTALS, msg.source)) return sendResponse({ error: "NOT_ALLOWED" });
      for (const o of PORTALS[msg.source]) await chrome.permissions.remove({ origins: [`${o}/*`] }).catch(() => {});
      return sendResponse({ ok: true });
    }

    if (msg?.type === "havruta:get-request") {
      const req = await getReq(msg.id);
      return sendResponse(req ? { ok: true, siteUrl: req.siteUrl, files: !!req.files, session: !!req.session, portal: !!req.portal, cloud: !!req.cloud } : { ok: false });
    }

    if (msg?.type === "havruta:launch") {
      const req = await getReq(msg.id);
      if (!req || !sender.tab) return sendResponse({ ok: false, error: "EXPIRED" });
      // Access to files only: the permission was just granted, there is nothing to log in to.
      if (req.files) await finish({ ...req, launchTabId: sender.tab.id }, { ok: true });
      else if (req.session) void startSession(req, sender.tab.id).catch(() => finish(req, { ok: false, error: "NETWORK" }));
      else await startLaunch(req, sender.tab.id);
      return sendResponse({ ok: true });
    }

    if (msg?.type === "havruta:cancel") {
      const req = await getReq(msg.id);
      if (req) await finish(req, { ok: false, error: "CANCELLED" }, { closeLaunchTab: false });
      if (sender.tab) chrome.tabs.remove(sender.tab.id).catch(() => {});
      return sendResponse({ ok: true });
    }
  })();
  return true; // async sendResponse
});

async function handleTokenUrl(tabId, url) {
  let d;
  try { d = decodeTokenUrl(url); } catch (e) {
    const req = await findByLaunchTab(tabId);
    if (req) await finish(req, { ok: false, error: e.message });
    return;
  }
  if (!d) return;
  const reqs = await pending();
  // Prefer the request whose one-time passport signed this token, whatever tab the login ended in.
  let req = reqs.find((r) => signedFor(d.signature, r.siteUrl, r.passport));
  const verified = !!req;
  req ??= reqs.find((r) => r.launchTabId === tabId && !r.session);
  if (!req) return;
  if (Date.now() - req.created > TIMEOUT_MS) return finish(req, { ok: false, error: "TIMEOUT" });
  if (req.launchTabId !== tabId) chrome.tabs.remove(tabId).catch(() => {});
  await finish(req, { ok: true, siteUrl: req.siteUrl, token: d.token, verified });
}

const isLaunchPage = (url) => { try { return new URL(url).pathname.endsWith("/admin/tool/mobile/launch.php"); } catch { return false; } };

/** Read the token link from Moodle's launch page, for logins that end with a page instead of a redirect. */
async function readLaunchPage(tabId) {
  if (!(await pending()).length) return;
  // The tab as it is now: if it has already moved on, the next page brings an event of its own.
  const tab = await chrome.tabs.get(tabId).catch(() => null), url = tab?.url;
  if (!url || tab.status !== "complete" || tab.pendingUrl) return;
  const mine = await findByLaunchTab(tabId), kind = mine && !mine.session && !mine.files ? pageKind(mine.siteUrl, url) : null;
  if (kind && mine.step === "logout") return step(tabId, "out");
  if (!isLaunchPage(url) && kind !== "home") return;
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const a = document.getElementById("launchapp") || document.querySelector('a[href*="://token="]');
        const logout = document.querySelector('a[href*="/login/logout.php"]')?.href ?? "";
        if (a) return { link: a.getAttribute("href") };
        // Moodle's own error page here: the app service is off, or not set up for logging in through a browser.
        const text = document.body?.innerText ?? "";
        return { logout, blocked: !document.querySelector('input[name="logintoken"], input[type="password"]') && (!!document.querySelector('[data-rel="fatalerror"], .errorbox, #page-admin-tool-mobile-launch .errormessage')
          || /התוסף לא הוגדר|plugin is not (enabled|configured)|not enabled or configured|enablemobilewebservice/i.test(text)) };
      },
    });
    if (res?.result?.link) await handleTokenUrl(tabId, res.result.link);
    else if (kind === "home") { if (res?.result?.logout) await step(tabId, "home", res.result.logout); }
    else if (res?.result?.blocked) await step(tabId, "blocked", res.result.logout);
  } catch {
    // No permission for this host (not a Moodle site we were allowed on): ignore.
  }
}

// Registered at top level so the suspended worker wakes up for the redirect.
chrome.webRequest.onBeforeRedirect.addListener((d) => { if (d.tabId < 0) return; void handleTokenUrl(d.tabId, d.redirectUrl); void noteSso(d.tabId, d.url, d.redirectUrl); }, { urls: ["<all_urls>"], types: ["main_frame"] });

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  // Some setups surface the custom-scheme URL as a navigation of the tab.
  if (info.url) void handleTokenUrl(tabId, info.url);
  if (info.status === "complete" && tab?.url) void inTurn(tabId, () => readLaunchPage(tabId));
  if (info.status === "complete" && tab?.url) void sessionTab(tabId, tab.url);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const req = await findByLaunchTab(tabId);
  if (req) await finish(req, { ok: false, error: "CANCELLED" }, { closeLaunchTab: false });
});

// Right after install or update, reach Havruta tabs that are already open, so the page sees the
// extension without a reload (content scripts otherwise start only on the next page load).
chrome.runtime.onInstalled.addListener(async () => {
  void sessions.arm();
  const matches = chrome.runtime.getManifest().content_scripts?.[0]?.matches ?? [];
  const tabs = await chrome.tabs.query({ url: matches }).catch(() => []);
  for (const tab of tabs) {
    if (tab.id != null) await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["portal-engine.js", "content.js"] }).catch(() => {});
  }
});

// Session mode: keep the login open while the browser is (session.js decides whether there is anything to do).
chrome.alarms?.onAlarm.addListener((a) => { if (a.name === ALARM) void sessions.keepAlive(); if (a.name === REMIND_ALARM) void reminders.fire(); if (a.name === WATCH_ALARM) { void reminders.badge(); void watch.tick().catch(() => {}); } });
chrome.runtime.onStartup.addListener(() => { void sessions.arm(); void reminders.badge(); void reminders.fire(); });
// The notifications API is there only once it was allowed.
const onClick = (id) => void reminders.clicked(id);
const listen = () => { if (chrome.notifications && !chrome.notifications.onClicked.hasListener(onClick)) chrome.notifications.onClicked.addListener(onClick); };
listen();
chrome.permissions.onAdded?.addListener(listen);
void sessions.sweep().catch(() => {});
