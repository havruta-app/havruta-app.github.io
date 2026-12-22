// npm run audit:pwa — checks the built app as a PWA: manifest, icons, shortcuts, service worker,
// offline start, phone width. Builds first if dist/ is missing. Uses the machine's Playwright (not a dependency).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";

const req = createRequire(import.meta.url);
let pw; try { pw = req("playwright"); } catch { try { pw = createRequire("/home/user/")("playwright"); } catch { console.error("Playwright is not installed: npx playwright install chromium"); process.exit(1); } }
if (!fs.existsSync("dist/index.html")) spawnSync("npx", ["vite", "build"], { stdio: "inherit", shell: true });

const PORT = 4179, BASE = `http://localhost:${PORT}/`;
const srv = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe", shell: true });
let srvLog = ""; srv.stdout.on("data", (d) => (srvLog += d)); srv.stderr.on("data", (d) => (srvLog += d));
// Wait until the preview server answers (its banner text varies between Vite versions).
for (let i = 0; ; i++) {
  if (await fetch(BASE).then((r) => r.ok, () => false)) break;
  if (i > 60 || srv.exitCode !== null) { console.error("vite preview did not start:\n" + srvLog); process.exit(1); }
  await new Promise((r) => setTimeout(r, 500));
}
const results = [];
const check = (ok, label, detail = "") => results.push(`${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);

const opts = fs.existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {};
const browser = await pw.chromium.launch(opts).catch(() => pw.chromium.launch());
try {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  await page.goto(BASE);
  const href = await page.getAttribute('link[rel="manifest"]', "href");
  check(!!href, "manifest linked", href ?? "");
  const m = href ? await (await page.request.get(new URL(href, BASE).toString())).json() : {};
  check(!!(m.name && m.short_name), "name / short_name", `${m.name} / ${m.short_name}`);
  check(["standalone", "fullscreen", "minimal-ui"].includes(m.display), "display", m.display);
  check(!!m.start_url && !!m.scope, "start_url / scope", `${m.start_url} / ${m.scope}`);
  const sizes = (m.icons ?? []).map((i) => `${i.sizes}${i.purpose ? `(${i.purpose})` : ""}`);
  check(sizes.some((s) => s.startsWith("192")) && sizes.some((s) => s.startsWith("512")), "icons 192 + 512", sizes.join(", "));
  check((m.icons ?? []).some((i) => /maskable/.test(i.purpose ?? "")), "maskable icon");
  check((m.shortcuts ?? []).length > 0, "home-screen shortcuts", (m.shortcuts ?? []).map((s) => s.url).join(" "));
  check(!!m.theme_color && !!(await page.$('meta[name="theme-color"]')), "theme color");
  check(!!(await page.$('link[rel="apple-touch-icon"]')), "apple-touch-icon (iPhone)");
  const sw = await page.evaluate(async () => { if (!("serviceWorker" in navigator)) return "none"; const r = await Promise.race([navigator.serviceWorker.ready, new Promise((ok) => setTimeout(() => ok(null), 15000))]); return r ? "ready" : "timeout"; });
  check(sw === "ready", "service worker", sw);
  await page.reload(); await page.waitForTimeout(1500);
  await ctx.setOffline(true);
  await page.reload().catch(() => {}); await page.waitForTimeout(2000);
  const offlineText = (await page.locator("body").innerText().catch(() => "")).trim().length;
  check(offlineText > 50, "starts offline", `${offlineText} chars on screen`);
  await ctx.setOffline(false);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(over <= 0, "no sideways scroll at 375px", over > 0 ? `${over}px too wide` : "");
} finally {
  await browser.close(); srv.kill();
}
console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("✗")).length;
console.log(bad ? `\n${bad} problem(s)` : "\nPWA checks passed");
process.exit(bad ? 1 : 0);
