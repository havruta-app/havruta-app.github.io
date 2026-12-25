import { expect, test, type Page } from "@playwright/test";
import { enterDemo, go } from "./fixtures";

const tops = (page: Page, sel: string[]) => page.evaluate((list) => list.map((s) => Math.round(document.querySelector(s)?.getBoundingClientRect().top ?? 1e5)), sel);

test("a computer shows the day, the work, the grades, the messages and the courses on one screen", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);
  await expect(page.locator("[data-dash-courses] li").first()).toBeVisible();
  const at = await tops(page, ['[data-tour="agenda"]', '[data-tour="deadlines"]', ".gpa", '[data-tour="messages"]', "[data-dash-courses]"]);
  for (const y of at) expect(y).toBeLessThan(800);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("the day and the deadlines start on the first screen, and the whole day opens with a tap", async ({ page }) => {
    await enterDemo(page);
    await expect(page.locator('[data-tour="deadlines"] li').first()).toBeAttached();
    const [day, work] = await tops(page, ['[data-tour="agenda"]', '[data-tour="deadlines"]']);
    expect(day).toBeLessThan(330); expect(work).toBeLessThan(740);
    const more = page.locator("[data-whole-day]");
    if (await more.count()) { // late in the evening nothing is left of the day, and all of it is shown
      const before = await page.locator('[data-tour="agenda"] li').count();
      await more.click();
      expect(await page.locator('[data-tour="agenda"] li').count()).toBeGreaterThan(before);
    }
  });

  test("the assistant's button sits above the bottom bar, steps aside while reading, and opens the assistant", async ({ page }) => {
    await enterDemo(page);
    const fab = page.locator("[data-ask-fab]");
    await expect(fab).toBeVisible();
    const [a, nav] = [(await fab.boundingBox())!, (await page.locator("nav").last().boundingBox())!];
    expect(a.y + a.height).toBeLessThanOrEqual(nav.y); expect(a.width).toBeLessThanOrEqual(52);
    await page.evaluate(() => scrollTo(0, 600));
    await expect(fab).toBeHidden();
    await page.evaluate(() => scrollTo(0, 300));
    await expect(fab).toBeVisible();
    await fab.click();
    await expect(page.locator("[data-ask-panel]")).toBeVisible();
    await expect(fab).toHaveCount(0);
  });

  test("the pair shows the mood of the focus timer, with no missing pictures", async ({ page }) => {
    const missing: string[] = [];
    page.on("response", (r) => { if (r.status() === 404 && r.url().includes("/assets/")) missing.push(r.url()); });
    await enterDemo(page);
    await go(page, "#/focus");
    const timer = page.locator("[data-orbit-timer]");
    await expect(timer.locator("[data-duo]")).toHaveAttribute("data-mood", "welcome");
    await page.locator("main").getByRole("button", { name: "התחלה" }).click();
    await expect(timer).toHaveAttribute("data-orbit-timer", "work");
    await expect(timer.locator("[data-duo]")).toHaveAttribute("data-mood", "focus");
    expect(missing).toEqual([]);
  });
});
