import { demoTable, enterDemo, expect, go, prepare, test } from "./fixtures";

for (const phone of [true, false]) {
  test(`what students say about a course is ${phone ? "not in the way on a phone" : "in the ratings tab on a computer"}`, async ({ page }) => {
    await page.setViewportSize(phone ? { width: 375, height: 760 } : { width: 1280, height: 900 });
    await prepare(page); await enterDemo(page);
    const c = (await demoTable<{ id: string; accountId: string; shortname: string }>(page, "courses")).find((x) => /^0\d{7}/.test(x.shortname))!;
    await go(page, `#/course/${encodeURIComponent(c.id)}?tab=reviews`);
    await expect(page.getByRole("tablist").first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.getByText("מה אומרים על הקורס")).toHaveCount(phone ? 0 : 1);
  });
}

test("a course opens with a few main tabs, each one with its own parts, and remembers the last part", async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await prepare(page); await enterDemo(page);
    const c = (await demoTable<{ id: string }>(page, "courses"))[0];
    await go(page, `#/course/${encodeURIComponent(c.id)}?tab=ai`);
    const main = page.locator('[data-tour="tabs"]'), parts = page.locator("[data-parts]");
    await expect(main.getByRole("tab")).toHaveCount(5);
    await expect(main.getByRole("tab", { name: "לימוד" })).toHaveAttribute("aria-selected", "true");
    await expect(parts.getByRole("tab", { name: "עוזר AI" })).toHaveAttribute("aria-selected", "true");
    // The lit pill is exactly under the open tab, also after icons and counters arrive.
    await expect.poll(() => main.evaluate((row) => { const a = row.querySelector(".seg-on")!.getBoundingClientRect(), b = row.querySelector('[aria-selected="true"]')!.getBoundingClientRect(); return Math.abs(a.left - b.left) + Math.abs(a.width - b.width); })).toBeLessThan(2);
    expect(await main.evaluate((row) => row.scrollWidth - row.clientWidth), `the five tabs fit at ${width}`).toBeLessThanOrEqual(1);
    await main.getByRole("tab", { name: /חומרים/ }).click();
    await expect(page).toHaveURL(/tab=materials/);
    await main.getByRole("tab", { name: "לימוד" }).click();
    await expect(page).toHaveURL(/tab=ai/);
  }
});

test("a link to another tab of the open group switches to it, and the post form is one line until it is used", async ({ page }) => {
  await prepare(page); await enterDemo(page);
  await go(page, "#/groups/demo-group-ds");
  await expect(page.locator("main textarea")).toHaveCount(0);
  await page.locator("[data-compose]").click();
  await expect(page.locator("main textarea").first()).toBeFocused();
  await page.evaluate(() => { location.hash = "#/groups/demo-group-ds?tab=tasks"; });
  await expect(page.getByRole("tab", { name: "משימות" })).toHaveAttribute("aria-selected", "true");
});
