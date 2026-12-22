// Helpers for multi-user social tests: each user is a separate browser context with its own account,
// talking only to the local relay (public wss:// is blocked so nothing leaks to real relays).
// import { openBrowser, newUser } from "./.claude/skills/havruta-social-qa/users.mjs";
import { createRequire } from "module";
import fs from "fs";
const req = createRequire(import.meta.url);
let pw; try { pw = req("playwright"); } catch { pw = createRequire("/home/user/")("playwright"); }
export const BASE = process.env.HAVRUTA_URL ?? "http://localhost:5173/";
export const RELAY = process.env.HAVRUTA_RELAY ?? "ws://localhost:7777";

export async function openBrowser() {
  const opts = fs.existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {};
  return pw.chromium.launch({ ...opts, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] }).catch(() => pw.chromium.launch());
}

/** A fresh user: new context, Hebrew, account with a throwaway PIN, relays set to the local one. */
export async function newUser(browser, { lang = "he", width = 390, pin = "test-pin-1234", incognito = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, permissions: ["microphone", "camera"] });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^wss:\/\//, (r) => r.abort());
  await ctx.addInitScript((l) => { localStorage.setItem("havruta.lang", l); sessionStorage.setItem("havruta.tour.seen", "1"); }, lang);
  await page.goto(BASE); await page.waitForTimeout(800);
  if (!incognito) {
    await page.getByRole("button", { name: lang === "he" ? /מתחילים בחינם/ : /Start free|Get started/i }).first().click();
    const pins = page.locator('input[autocomplete="new-password"]');
    await pins.nth(0).fill(pin); await pins.nth(1).fill(pin); await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    await setRelay(page);
    await page.reload(); await page.waitForTimeout(1000);
  }
  return { ctx, page, errors };
}

export async function setRelay(page, url = RELAY) {
  await page.evaluate(async (u) => {
    const q = indexedDB.open("havruta"); await new Promise((r) => (q.onsuccess = r));
    const tx = q.result.transaction(["kv"], "readwrite");
    tx.objectStore("kv").put({ key: "settings.relays", value: [u], updatedAt: Date.now() });
    await new Promise((r) => (tx.oncomplete = r));
  }, url);
}

/** Events the local relay has seen (from its log line "events:N"). */
export function relayEvents() {
  const log = `${process.env.XDG_CACHE_HOME ?? process.env.HOME + "/.cache"}/havruta-relay/relay.log`;
  const m = fs.existsSync(log) ? [...fs.readFileSync(log, "utf8").matchAll(/events:(\d+)/g)].pop() : null;
  return m ? Number(m[1]) : 0;
}
