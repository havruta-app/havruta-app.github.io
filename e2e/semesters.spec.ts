import { enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

test("courses move between semesters: one, several, and back to automatic", async ({ page, errors }) => {
  if (process.env.SEM_W) await page.setViewportSize({ width: +process.env.SEM_W, height: 740 });
  await enterDemo(page);
  await go(page, "courses");
  await page.locator("[data-semesters-open]").first().click();
  const box = page.getByRole("dialog"), groups = box.locator("[data-sem-group]");
  await expect(groups.first()).toBeVisible();
  const first = groups.first().locator("li").first(), name = (await first.locator("bdi").innerText()).trim();
  const row = box.locator("li").filter({ hasText: name }).first(), was = await groups.first().getAttribute("data-sem-group");
  await row.locator("select").selectOption("2021B");
  await expect(box.locator('[data-sem-group="2021B"]')).toContainText(name);
  await expectNoOverflow(page, "semesters");
  if (process.env.SEM_SHOTS) await page.screenshot({ path: `${process.env.SEM_SHOTS}/sem-${page.viewportSize()!.width}.png` });
  await box.locator('[data-sem-group="2021B"] li').first().locator("select").selectOption("");
  await expect(box.locator(`[data-sem-group="${was}"]`)).toContainText(name);
  // Several at once.
  const n = await groups.first().locator("li").count();
  await groups.first().locator("input[type=checkbox]").first().check();
  await box.locator("select").last().selectOption("2022S");
  await expect(box.locator('[data-sem-group="2022S"] li')).toHaveCount(n);
  await page.reload();
  await go(page, "courses");
  await page.locator("[data-semesters-open]").first().click();
  await expect(page.locator('[data-sem-group="2022S"] li')).toHaveCount(n);
  expect(errors).toEqual([]);
});
