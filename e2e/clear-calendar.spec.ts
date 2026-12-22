import { enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

test("the calendar can be emptied completely, and brought back", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page);
  await go(page, "#/calendar?view=month");
  const items = page.locator("[data-day] [role=button]");
  await expect(items.first()).toBeVisible();
  // On a phone the less common tools are under "more".
  const openClear = async () => { await page.locator('main button[aria-haspopup="menu"]').first().click(); await page.getByRole("menuitem", { name: "ניקוי היומן" }).click(); };
  await openClear();
  const box = page.getByRole("dialog");
  await box.getByLabel(/להסתיר גם את ההגשות/).check();
  await expectNoOverflow(page, "clear dialog");
  await box.getByRole("button", { name: "ניקוי", exact: true }).click();
  await expect(items).toHaveCount(0);
  await expect(page.locator("[data-moodle-hidden]")).toBeVisible();
  await openClear();
  await box.getByRole("button", { name: "שחזור הניקוי האחרון" }).click();
  await expect(items.first()).toBeVisible();
  await expect(page.locator("[data-moodle-hidden]")).toHaveCount(0);
});
