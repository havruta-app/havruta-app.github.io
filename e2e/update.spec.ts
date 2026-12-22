import { test, expect, type Page } from "@playwright/test";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";

// A new version must reach someone who only refreshes the page, but never reload a page in use.
test.use({ serviceWorkers: "allow" });

const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };

/** Serves dist/ the way GitHub Pages does; `publish()` puts a newer version online. */
async function site() {
  let version = 1;
  const srv = http.createServer((q, r) => {
    const name = decodeURIComponent((q.url ?? "/").split("?")[0]).replace(/\/$/, "/index.html");
    fs.readFile(path.join("dist", name), (e, d) => {
      if (e) { r.writeHead(404); r.end(); return; }
      let body: Buffer | string = d;
      if (name === "/index.html") body = d.toString().replace("<head>", `<head><meta name="test-version" content="${version}">`);
      if (name === "/sw.js") body = d.toString().replace(/(url:\s*"index\.html",\s*revision:\s*"|"?revision"?:\s*")([0-9a-f]+)("(?:,\s*"?url"?:\s*"index\.html")?)/g, (m, a, b, c) => (m.includes("index.html") ? `${a}${b}${version}${c}` : m));
      r.writeHead(200, { "content-type": TYPES[path.extname(name)] ?? "application/octet-stream", "cache-control": "max-age=600" });
      r.end(body);
    });
  });
  await new Promise<void>((ok) => srv.listen(0, ok));
  return { url: `http://localhost:${(srv.address() as AddressInfo).port}/`, publish: () => { version++; }, close: () => srv.close() };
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
