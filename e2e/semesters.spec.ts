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

test("a course is dragged to a semester that has no courses yet, back with undo, and onto a fold", async ({ page, errors }) => {
  await enterDemo(page);
  await go(page, "courses");
  // The demo's courses share one semester, so there are no folds to begin with.
  const cards = page.locator('[data-tour="course-list"]').last().locator('a[href^="#/course/"]');
  await expect(cards.nth(2)).toBeVisible();
  const [one, two] = [await cards.nth(0).getAttribute("href"), await cards.nth(1).getAttribute("href")];
  const card = (href: string | null) => page.locator(`[data-tour="course-list"] a[href="${href}"]`);
  const lift = async (href: string | null) => {
    await card(href).hover();
    await page.mouse.down();
    await page.mouse.move(400, 300, { steps: 4 });
    await expect(page.locator("[data-sem-bar]")).toBeVisible();
  };
  const onto = async (sel: string) => { const b = (await page.locator(sel).first().boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 18), { steps: 5 }); };
  await lift(one);
  const summer = (await page.locator("[data-sem-drop$=S]").first().getAttribute("data-sem-drop"))!;
  await onto(`[data-sem-drop="${summer}"]`);
  if (process.env.SEM_SHOTS) await page.screenshot({ path: `${process.env.SEM_SHOTS}/semdrag.png` });
  await page.mouse.up();
  await expect(page.locator("[data-sem-bar]")).toHaveCount(0);
  const fold = page.locator(`[data-course-sem="${summer}"]`), head = fold.locator("button[aria-expanded]").first();
  await expect(fold).toHaveCount(1);
  await expect(page).toHaveURL(/#\/?courses$/); // dragging is not opening
  await page.getByRole("status").getByRole("button").click(); // undo
  await expect(fold).toHaveCount(0);
  await lift(one); await onto(`[data-sem-drop="${summer}"]`); await page.mouse.up();
  await expect(fold).toHaveCount(1);
  // A second course, onto the fold itself.
  await head.scrollIntoViewIfNeeded();
  await lift(two); await onto(`[data-course-sem="${summer}"]`); await page.mouse.up();
  if ((await head.getAttribute("aria-expanded")) === "false") await head.click();
  await expect(fold.locator(`a[href="${one}"]`)).toBeVisible();
  await expect(fold.locator(`a[href="${two}"]`)).toBeVisible();
  if (process.env.SEM_SHOTS) await page.screenshot({ path: `${process.env.SEM_SHOTS}/semdragged.png` });
  // It stays after a reload, and dropping nowhere changes nothing.
  await lift(two); await page.mouse.move(5, 700); await page.mouse.up();
  await expect(page.locator("[data-sem-bar]")).toHaveCount(0);
  await page.reload();
  await go(page, "courses");
  await expect(fold.locator('a[href^="#/course/"]')).toHaveCount(2);
  expect(errors).toEqual([]);
});
