/** The public pages people reach from a search: the calculators work, nothing overflows, nothing is stored or sent. */
import { expect, test } from "@playwright/test";
import { readdirSync } from "node:fs";
const pages = readdirSync("public/tools").filter((f) => f.endsWith(".html"));

for (const [width, scheme] of [[360, "dark"], [1280, "light"]] as const) test(`every page fits ${width}px and is quiet (${scheme})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 }); await page.emulateMedia({ colorScheme: scheme });
  const errors: string[] = [], away: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("request", (r) => { if (!r.url().includes("localhost") && !r.url().startsWith("data:")) away.push(r.url()); });
  for (const f of pages) {
    await page.goto(`./tools/${f}`); await expect(page.locator("h1")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), f).toBeLessThanOrEqual(0);
    if (process.env.TOOL_SHOTS) await page.screenshot({ path: `${process.env.TOOL_SHOTS}/${f}-${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]); expect(away).toEqual([]); expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test("the calculators answer as people type", async ({ page }) => {
  await page.goto("./tools/magen.html"); const out = page.locator(".out");
  await expect(out).toContainText("80.1"); await expect(out).toContainText("תרגילי בית");
  await page.locator("[name=exam]").fill("50"); await page.locator("[name=min]").fill("55"); await expect(out).toHaveClass(/bad/);
  await page.locator("[data-add]").click(); await page.locator("[data-f=weight]").last().fill("70"); await expect(out).toContainText("110%");
  await page.locator(".del").last().click(); await expect(page.locator(".row")).toHaveCount(2);
  await page.goto("./tools/exam-grade.html"); await page.locator("[name=target]").fill("99"); await expect(out).toContainText("גם 100 במבחן לא מספיק");
  await page.locator("[name=target]").fill("60"); await expect(out).toContainText("55"); await expect(page.locator("tbody tr")).toHaveCount(6);
  await page.goto("./tools/average.html"); await expect(out).toContainText("83.67");
  await page.goto("./tools/exam-plan.html"); await expect(page.locator(".days li")).toHaveCount(14);
  const file = page.waitForEvent("download"); await page.locator("[data-save]").click(); expect((await file).suggestedFilename()).toBe("exam-plan.ics");
  await page.goto("./tools/pomodoro.html"); await page.locator("[data-go]").click(); await expect(page.locator(".clock")).toHaveText(/24:5\d/); await expect(page).toHaveTitle(/^24:5/);
});

test.describe("installed", () => {
  test.use({ serviceWorkers: "allow" });
  test("with the app installed in the browser, the page still opens and not the app", async ({ page }) => {
  await page.goto("./"); await page.evaluate(() => navigator.serviceWorker.ready.then(() => true)); await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.locator('footer a[href="./tools/"]').click(); await expect(page.locator("h1")).toHaveText("כלים ומדריכים לסטודנטים");
  await page.locator('a[href="./magen"]').click(); await expect(page.locator("h1")).toHaveText("מחשבון ציון עם מגן");
});
});
