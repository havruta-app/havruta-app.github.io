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
 * All state lives in chrome.storage.session so the worker can be suspended mid-login (2FA can take minutes).
 */
import { decodeTokenUrl, signedFor } from "./token.js";
import { MAX_PAGES, PORTALS, readPage, portalPage, selectorsOk, SELECTORS_URL } from "./portals.js";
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
function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function sendFile(port, url, signal) {
  if (!port.sender?.tab || !appAllowed(port.sender.url) || !fileUrlAllowed(url)) return port.postMessage({ error: "NOT_ALLOWED" });
  const origin = new URL(url).origin;
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) return port.postMessage({ error: "NO_PERMISSION" });
  const res = await fetch(url, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal });
  if (new URL(res.url).origin !== origin) return port.postMessage({ error: "REDIRECTED" });
  if (!res.ok) return port.postMessage({ error: `HTTP_${res.status}` });
  const size = Number(res.headers.get("content-length")) || 0;
  if (size > MAX_FILE) return port.postMessage({ error: "TOO_BIG" });
  port.postMessage({ head: { type: res.headers.get("content-type") ?? "", size } });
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
    sendFile(port, m?.url, ctl.signal).catch(() => { try { port.postMessage({ error: "NETWORK" }); } catch { /* the tab is gone */ } });
  });
});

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

/** Save which tab is doing the login *before* navigating, so a fast redirect can't be missed. */
async function startLaunch(req, tabId) {
  req.passport = String(crypto.getRandomValues(new Uint32Array(1))[0]);
  req.launchTabId = tabId;
  await setReq(req);
  const url = `${req.siteUrl}/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=${req.passport}&urlscheme=moodlemobile`;
  await chrome.tabs.update(tabId, { url });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg?.type === "havruta:request-token" || msg?.type === "havruta:request-access") {
      const files = msg.type === "havruta:request-access";
      if (!sender.tab || !appAllowed(sender.url)) return sendResponse({ ok: false, error: "NOT_ALLOWED" });
      let siteUrl;
      try { siteUrl = normaliseSite(msg.siteUrl); } catch (e) { return sendResponse({ ok: false, error: e.message }); }
      for (const old of await pending()) if (Date.now() - old.created > TIMEOUT_MS) await delReq(old.id);
      const id = crypto.randomUUID();
      const req = { id, siteUrl, requestId: msg.requestId, replyTabId: sender.tab.id, created: Date.now(), files, portal: files && msg.portal === true };
      await setReq(req);
      // Already approved this Moodle site before: skip the approval page and go straight to Moodle.
      if (await chrome.permissions.contains({ origins: [`${new URL(siteUrl).origin}/*`] })) {
        if (files) { await finish(req, { ok: true }); return sendResponse({ ok: true }); }
        const tab = await chrome.tabs.create({ url: "about:blank", openerTabId: sender.tab.id });
        await startLaunch(req, tab.id);
      } else {
        await chrome.tabs.create({ url: chrome.runtime.getURL(`connect.html?id=${id}`), openerTabId: sender.tab.id });
      }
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
      return sendResponse(req ? { ok: true, siteUrl: req.siteUrl, files: !!req.files, portal: !!req.portal } : { ok: false });
    }

    if (msg?.type === "havruta:launch") {
      const req = await getReq(msg.id);
      if (!req || !sender.tab) return sendResponse({ ok: false, error: "EXPIRED" });
      // Access to files only: the permission was just granted, there is nothing to log in to.
      if (req.files) await finish({ ...req, launchTabId: sender.tab.id }, { ok: true });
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
  req ??= reqs.find((r) => r.launchTabId === tabId);
  if (!req) return;
  if (Date.now() - req.created > TIMEOUT_MS) return finish(req, { ok: false, error: "TIMEOUT" });
  if (req.launchTabId !== tabId) chrome.tabs.remove(tabId).catch(() => {});
  await finish(req, { ok: true, siteUrl: req.siteUrl, token: d.token, verified });
}

const isLaunchPage = (url) => { try { return new URL(url).pathname.endsWith("/admin/tool/mobile/launch.php"); } catch { return false; } };

/** Read the token link from Moodle's launch page, for logins that end with a page instead of a redirect. */
async function readLaunchPage(tabId) {
  if (!(await pending()).length) return;
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const a = document.getElementById("launchapp") || document.querySelector('a[href*="://token="]');
        return a ? a.getAttribute("href") : null;
      },
    });
    if (res?.result) await handleTokenUrl(tabId, res.result);
  } catch {
    // No permission for this host (not a Moodle site we were allowed on): ignore.
  }
}

// Registered at top level so the suspended worker wakes up for the redirect.
chrome.webRequest.onBeforeRedirect.addListener((d) => { if (d.tabId >= 0) void handleTokenUrl(d.tabId, d.redirectUrl); }, { urls: ["<all_urls>"], types: ["main_frame"] });

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  // Some setups surface the custom-scheme URL as a navigation of the tab.
  if (info.url) void handleTokenUrl(tabId, info.url);
  if (info.status === "complete" && tab?.url && isLaunchPage(tab.url)) void readLaunchPage(tabId);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const req = await findByLaunchTab(tabId);
  if (req) await finish(req, { ok: false, error: "CANCELLED" }, { closeLaunchTab: false });
});

// Right after install or update, reach Havruta tabs that are already open, so the page sees the
// extension without a reload (content scripts otherwise start only on the next page load).
chrome.runtime.onInstalled.addListener(async () => {
  const matches = chrome.runtime.getManifest().content_scripts?.[0]?.matches ?? [];
  const tabs = await chrome.tabs.query({ url: matches }).catch(() => []);
  for (const tab of tabs) {
    if (tab.id != null) await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["portal-engine.js", "content.js"] }).catch(() => {});
  }
});
