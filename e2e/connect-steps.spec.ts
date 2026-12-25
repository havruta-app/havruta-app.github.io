import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Counting works only on the live address, so the built files are served under it here. Nothing leaves this machine.
test.use({ serviceWorkers: "block" });
const LIVE = "https://havruta-app.github.io/";
const TYPE: Record<string, string> = { js: "text/javascript", css: "text/css", html: "text/html", json: "application/json", svg: "image/svg+xml" };

test("the steps before a connection are counted once each, by fixed names only", async ({ page, context }) => {
  const sent: string[] = [];
  await context.route(/^https?:\/\//, (r) => r.abort());
  await context.route("https://havruta.goatcounter.com/**", (r) => { sent.push(new URL(r.request().url()).searchParams.get("p") ?? ""); return r.fulfill({ status: 200, contentType: "image/gif", body: "" }); });
  await context.route(`${LIVE}**`, (r) => {
    const f = new URL(r.request().url()).pathname.slice(1) || "index.html";
    try { return r.fulfill({ status: 200, contentType: TYPE[f.split(".").pop()!] ?? "application/octet-stream", body: readFileSync(`dist/${f}`) }); } catch { return r.fulfill({ status: 404, body: "" }); }
  });
  await page.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); sessionStorage.setItem("havruta.from", "tau"); });
  await page.goto(`${LIVE}#/connect`);
  const pin = page.locator('input[type="password"]'), begin = page.getByRole("button", { name: /חברו את ה/ }).first();
  await expect(pin.first().or(begin)).toBeVisible();
  if (!(await pin.first().isVisible())) await begin.click();
  await pin.first().fill("test-pin-1"); await pin.nth(1).fill("test-pin-1"); await pin.nth(1).press("Enter");
  const link = page.locator("#link-login");
  await expect(page.locator("#ext-install")).toBeVisible();
  const steps = () => sent.filter((p) => p.startsWith("do/connect-")).sort();
  await expect.poll(steps).toEqual(["do/connect-pick/il-tau"]);

  await page.getByRole("link", { name: "התקן תוסף מ-Chrome Web Store" }).click();
  await expect.poll(() => sent.filter((p) => p.includes("onboarding"))).toEqual(["do/onboarding/desktop-extension-click"]);
  await page.locator("[data-connect-other]").click();
  await page.getByRole("button", { name: "פתיחת Moodle להתחברות" }).click();
  const paste = link.locator("xpath=ancestor::section[1]").locator("input:not([type=password]), textarea").first();
  await paste.fill("https://moodle.tau.ac.il/my/?secret=abc123", { timeout: 5000 });
  await paste.fill("https://moodle.tau.ac.il/my/?secret=abc1234");
  await expect.poll(steps).toEqual(["do/connect-install/il-tau", "do/connect-login/il-tau-link", "do/connect-pick/il-tau", "do/connect-stuck/il-tau-paste-pageurl"]);
  expect(sent.join()).not.toMatch(/abc123|https?:|secret/);
});
