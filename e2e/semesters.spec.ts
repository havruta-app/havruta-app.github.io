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
  await groups.first().locator("input[type=checkbox]").nth(1).check();
  const n = 2;
  await groups.first().locator("input[type=checkbox]").last().check(); // one stays in its semester
  await box.locator("select").last().selectOption("2022S");
  await expect(box.locator('[data-sem-group="2022S"] li')).toHaveCount(n);
  await page.reload();
  await go(page, "courses");
  await page.locator("[data-semesters-open]").first().click();
  await expect(page.locator('[data-sem-group="2022S"] li')).toHaveCount(n);
  // The institution's own list: a fold per semester, which stays as the student left it.
  await page.getByRole("dialog").getByRole("button").first().click();
  const folds = page.locator("[data-course-sem]");
  await expect(folds.first()).toBeVisible();
  const old = page.locator('[data-course-sem="2022S"]').first(), head = old.getByRole("button", { expanded: false }).or(old.getByRole("button", { expanded: true })).first();
  const before = await head.getAttribute("aria-expanded");
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", before === "true" ? "false" : "true");
  await expect(old.locator('a[href^="#/course/"]')).toHaveCount(before === "true" ? 0 : await old.locator('a[href^="#/course/"]').count());
  await expectNoOverflow(page, "courses by semester");
  if (process.env.SEM_SHOTS) await page.screenshot({ path: `${process.env.SEM_SHOTS}/semlist-${page.viewportSize()!.width}.png`, fullPage: true });
  await page.reload();
  await go(page, "courses");
  await expect(head).toHaveAttribute("aria-expanded", before === "true" ? "false" : "true");
  // "My courses" on the Today screen has the same folds.
  await go(page, "");
  const today = page.locator('section [data-course-sem="2022S"]');
  await expect(today).toBeVisible();
  await expect(today.locator("li")).toHaveCount(0);
  await today.getByRole("button").first().click();
  await expect(today.locator("li")).toHaveCount(n);
  await today.scrollIntoViewIfNeeded();
  await expectNoOverflow(page, "today by semester");
  if (process.env.SEM_SHOTS) await page.screenshot({ path: `${process.env.SEM_SHOTS}/semtoday-${page.viewportSize()!.width}.png` });
  expect(errors).toEqual([]);
});
