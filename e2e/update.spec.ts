import { test, expect, type Page } from "@playwright/test";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";

// A new version must reach someone who only refreshes the page, but never reload a page in use.
test.use({ serviceWorkers: "allow" });

const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };

/** Serves dist/ the way GitHub Pages does; `publish()` puts a newer version online. */
async function site({ missing = "404" as "404" | "home" } = {}) {
  let version = 1; const gone = new Set<string>();
  const srv = http.createServer((q, r) => {
    const name = decodeURIComponent((q.url ?? "/").split("?")[0]).replace(/\/$/, "/index.html");
    fs.readFile(path.join("dist", name), (e, d) => {
      if (e || [...gone].some((g) => name.includes(g))) {
        if (missing === "404") { r.writeHead(404); r.end(); return; }
        r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync("dist/index.html")); return;
      }
      let body: Buffer | string = d;
      if (name === "/index.html") body = d.toString().replace("<head>", `<head><meta name="test-version" content="${version}">`);
      if (name === "/sw.js") body = d.toString().replace(/(url:\s*"index\.html",\s*revision:\s*"|"?revision"?:\s*")([0-9a-f]+)("(?:,\s*"?url"?:\s*"index\.html")?)/g, (m, a, b, c) => (m.includes("index.html") ? `${a}${b}${version}${c}` : m));
      r.writeHead(200, { "content-type": TYPES[path.extname(name)] ?? "application/octet-stream", "cache-control": missing === "home" ? "no-store" : "max-age=600" });
      r.end(body);
    });
  });
  await new Promise<void>((ok) => srv.listen(0, ok));
  return { url: `http://localhost:${(srv.address() as AddressInfo).port}/`, publish: () => { version++; }, gone, close: () => srv.close() };
}

const version = (p: Page) => p.evaluate(() => document.querySelector('meta[name="test-version"]')?.getAttribute("content")).catch(() => null);
const banner = (p: Page) => p.getByText("גרסה חדשה של חברותא מוכנה");
async function open(p: Page, url: string) {
  await p.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); });
  await p.goto(`${url}?demo=student`);
  await p.waitForSelector("#main h1");
  await p.evaluate(async () => { await navigator.serviceWorker.ready; });
  await p.reload(); await p.waitForSelector("#main h1");
}

test("a refresh is enough to get the new version", async ({ page }) => {
  const s = await site();
  await open(page, s.url); expect(await version(page)).toBe("1");
  s.publish();
  await page.reload(); // downloads it in the background
  await expect(banner(page)).toBeVisible({ timeout: 30_000 });
  expect(await version(page)).toBe("1");
  await page.reload(); // and this one switches
  await expect.poll(() => version(page), { timeout: 15_000 }).toBe("2");
  await expect(banner(page)).toBeHidden();
  s.close();
});

test("with a second tab open nothing reloads until the button is pressed", async ({ page, context }) => {
  const s = await site();
  await open(page, s.url);
  const other = await context.newPage(); await open(other, s.url);
  s.publish();
  await page.reload(); await expect(banner(page)).toBeVisible({ timeout: 30_000 });
  await page.reload(); await expect(banner(page)).toBeVisible({ timeout: 30_000 });
  expect(await version(page)).toBe("1"); expect(await version(other)).toBe("1");
  await page.getByRole("button", { name: "רענון עכשיו" }).click();
  await expect.poll(() => version(page), { timeout: 15_000 }).toBe("2");
  s.close();
});

/** Someone with a password. Returns how often it had to be typed until `done` is on the screen. */
async function login(p: Page, done: string) {
  const pin = p.locator('input[type="password"]').first(); let times = 0;
  for (let i = 0; i < 6; i++) {
    await expect(pin.or(p.locator(done)).or(p.getByRole("alert")).first()).toBeVisible({ timeout: 30_000 });
    if (!(await pin.isVisible())) break;
    times++; await pin.fill("test-pin-1"); await pin.press("Enter"); await expect.poll(async () => ((await pin.isVisible()) ? pin.inputValue().catch(() => "") : ""), { timeout: 20_000 }).toBe(""); await p.waitForTimeout(2500); // in, or a repaired page asking again
  }
  return times;
}
async function withPassword(p: Page, url: string) {
  await p.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); });
  await p.goto(`${url}#/connect`);
  const pin = p.locator('input[type="password"]'), begin = p.getByRole("button", { name: /חברו את ה/ }).first();
  await expect(pin.first().or(begin).first()).toBeVisible();
  if (!(await pin.first().isVisible())) await begin.click();
  await pin.first().fill("test-pin-1"); await pin.nth(1).fill("test-pin-1"); await pin.nth(1).press("Enter");
  await expect(p.locator('a[href="#/settings"]').first()).toBeVisible({ timeout: 30_000 }); // inside: the password was saved
  await p.evaluate(async () => { await navigator.serviceWorker.ready; });
}

test("a code file that was kept as a web page is repaired, not a loop of passwords", async ({ page }) => {
  const s = await site({ missing: "home" });
  await withPassword(page, s.url);
  // What a visit during an upload leaves behind: the home page under the name of the settings screen's code.
  const spoiled = await page.evaluate(async () => {
    let n = 0;
    for (const name of await caches.keys()) { const c = await caches.open(name); for (const q of await c.keys()) if (/SettingsPage-[^/]*\.js/.test(q.url)) { await c.put(q, new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } })); n++; } }
    location.hash = "#/settings"; return n;
  });
  expect(spoiled).toBeGreaterThan(0);
  await page.reload();
  expect(await login(page, "#grp-profile")).toBeLessThanOrEqual(2);
  await expect(page.locator("#grp-profile")).toBeVisible();
  await page.reload(); expect(await login(page, "#grp-profile")).toBe(1); // and it stays repaired
  s.close();
});

test("a file that is really gone shows the way out after one try, not a loop", async ({ page }) => {
  const s = await site({ missing: "home" });
  await withPassword(page, s.url);
  s.gone.add("SettingsPage-");
  await page.evaluate(async () => { for (const name of await caches.keys()) { const c = await caches.open(name); for (const q of await c.keys()) if (/SettingsPage-[^/]*\.js/.test(q.url)) await c.delete(q); } location.hash = "#/settings"; });
  await page.reload();
  expect(await login(page, "#grp-profile")).toBeLessThanOrEqual(2);
  await expect(page.getByRole("alert")).toContainText("משהו השתבש");
  s.gone.clear(); // the upload has finished
  await page.getByRole("button", { name: "טעינה מחדש" }).click();
  await login(page, "#grp-profile"); await expect(page.locator("#grp-profile")).toBeVisible();
  s.close();
});
