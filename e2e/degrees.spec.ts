import { demoTable, enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

const MARKS = "[data-degree-switch],[data-degree-tag],[data-dash-degree],[data-degree-card],[data-hero-degree]";

test("one degree: no sign of degrees; a master's separates grades, home and the tree; deleting it loses nothing", async ({ page, errors }) => {
  void errors;
  page.on("dialog", (d) => void d.accept());
  await enterDemo(page);
  for (const r of ["#/", "#/courses", "#/grades"]) { await go(page, r); await expect(page.locator("main")).toBeVisible(); await expect(page.locator(MARKS)).toHaveCount(0); }
  const hero = page.locator("section.print-plain");
  await expect(hero).toContainText("82.23");

  await page.locator("[data-degrees-open]").click();
  const box = page.getByRole("dialog");
  await box.getByRole("button", { name: "יצירת התואר" }).click();
  await box.locator('[data-semester="2026a"] select').first().selectOption({ label: "תואר שני" });
  await expect.poll(async () => (await demoTable<{ degreeId?: string; role: string }>(page, "courses")).filter((c) => c.degreeId).length).toBe(4);
  await box.getByRole("button", { name: "סיום" }).click();

  const pick = (name: string) => page.locator("[data-degree-switch]").first().getByRole("button", { name, exact: true }).click();
  await pick("תואר ראשון"); await expect(hero).toContainText("81.00");
  await pick("תואר שני"); await expect(hero).toContainText("85.63"); await expect(page.getByText("כדורסל")).toHaveCount(0);
  await pick("הכול"); await expect(page.locator("[data-degree-card]")).toHaveCount(2); await expect(hero).toHaveCount(0);
  await expectNoOverflow(page, "grades, all degrees");

  await go(page, "#/");
  await expect(page.locator("[data-dash-degree]")).toContainText("תואר שני");
  await page.locator("[data-dash-degree]").click(); await expect(page.locator("[data-dash-degree]")).toContainText("תואר ראשון");
  await go(page, "#/courses"); await expect(page.locator("[data-degree-tag]").first()).toBeVisible();

  await go(page, "#/grades");
  await page.locator("[data-degrees-open]").click();
  await box.getByRole("button", { name: "מחיקה" }).click();
  await expect(box.getByRole("button", { name: "יצירת התואר" })).toBeVisible(); // back to a single degree
  await page.keyboard.press("Escape");
  await expect(hero).toContainText("82.23"); await expect(page.locator(MARKS)).toHaveCount(0);
});

test("the chosen degree filters home, courses, calendar, messages, flashcards and notes", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/cards");
  await expect(page.locator("[data-degree-switch]")).toHaveCount(0);
  await go(page, "#/grades");
  await page.locator("[data-degrees-open]").click();
  const box = page.getByRole("dialog");
  await box.getByRole("button", { name: "יצירת התואר" }).click();
  await box.getByRole("button", { name: "סיום" }).click();
  const pick = (name: string) => page.locator("[data-degree-switch]").first().getByRole("button", { name, exact: true }).click();

  // Nothing is in the master's yet: no institution, no deadlines; the other degree's are one click away.
  await go(page, "#/courses"); await pick("תואר שני");
  await expect(page.locator('main a[href^="#/course/"]')).toHaveCount(0);
  await go(page, "#/");
  await expect(page.locator("[data-other-degrees]")).toBeVisible();
  await page.locator("[data-other-degrees]").click();
  await expect(page.locator("[data-other-degrees]")).toHaveCount(0);

  await pick("תואר ראשון");
  await go(page, "#/calendar?view=month");
  const items = page.locator("[data-day] [role=button]");
  await expect(items.first()).toBeVisible();
  const before = await items.count();
  await pick("תואר שני"); await expect.poll(() => items.count()).toBeLessThan(before);
  for (const r of ["#/cards", "#/notebooks", "#/messages", "#/recordings"]) {
    await go(page, r); await expect(page.locator("[data-degree-switch]")).toBeVisible();
    await pick("תואר ראשון"); await expectNoOverflow(page, r);
    await pick("תואר שני");
  }
  await go(page, "#/cards"); await pick("הכול");
  await page.getByLabel("סידור").selectOption("degree");
  await expect(page.locator("[data-tools-group]").first()).toContainText("תואר ראשון");
});

test("phone: the gauge never touches the average, also with a long degree name and large text", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 360, height: 780 });
  await enterDemo(page);
  await go(page, "#/grades");
  await page.locator("[data-degrees-open]").click();
  await page.getByRole("dialog").getByRole("button", { name: "יצירת התואר" }).click();
  await page.keyboard.press("Escape");
  await page.locator("[data-degree-switch]").first().getByRole("button", { name: "תואר ראשון", exact: true }).click();
  await page.locator("[data-hero-degree]").evaluate((e) => { e.textContent = " · תואר ראשון בהנדסת חשמל ומחשבים, מסלול מורחב"; });
  for (const size of ["", "130%"]) {
    await page.evaluate((v) => { document.documentElement.style.fontSize = v; }, size);
    await page.waitForTimeout(500);
    const [g, n, d] = await Promise.all(["[data-gauge]", "[data-hero-avg]", "[data-hero-degree]"].map(async (q) => (await page.locator(q).boundingBox())!));
    for (const x of [n, d]) expect(g.x + g.width <= x.x || g.x >= x.x + x.width || g.y >= x.y + x.height || g.y + g.height <= x.y, `size ${size || "normal"}`).toBe(true);
  }
});
