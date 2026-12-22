import { demoTable, enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

const MARKS = "[data-degree-switch],[data-degree-tag],[data-dash-degree],[data-degree-card],[data-hero-degree]";

test("one degree: no sign of degrees; a master's separates grades, home and the tree; deleting it loses nothing", async ({ page, errors }) => {
  void errors;
  page.on("dialog", (d) => void d.accept());
  await enterDemo(page);
  for (const r of ["#/", "#/courses", "#/grades"]) { await go(page, r); await expect(page.locator("main")).toBeVisible(); await expect(page.locator(MARKS)).toHaveCount(0); }
  const hero = page.locator("section.print-plain");
  await expect(hero).toContainText("81.90");

  await page.locator("[data-degrees-open]").click();
  const box = page.getByRole("dialog");
  await box.getByRole("button", { name: "יצירת התואר" }).click();
  await box.locator('[data-semester="2026a"] select').first().selectOption({ label: "תואר שני" });
  await expect.poll(async () => (await demoTable<{ degreeId?: string; role: string }>(page, "courses")).filter((c) => c.degreeId).length).toBe(4);
  await box.getByRole("button", { name: "סיום" }).click();

  const pick = (name: string) => page.locator("[data-degree-switch]").first().getByRole("button", { name, exact: true }).click();
  await pick("תואר ראשון"); await expect(hero).toContainText("81.00");
  await pick("תואר שני"); await expect(hero).toContainText("84.38"); await expect(page.getByText("כדורסל")).toHaveCount(0);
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
  await expect(hero).toContainText("81.90"); await expect(page.locator(MARKS)).toHaveCount(0);
});
