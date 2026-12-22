/** The tour opens by itself: at every entry to the demo, and once in a new Havruta. */
import { expect, settle, test } from "./fixtures";

test("the demo opens with the tour, again at the next entry, but not on a refresh", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await page.goto("./");
  const tour = page.getByRole("dialog", { name: "ברוכים הבאים לחברותא" });
  await page.getByRole("button", { name: /מצב הדגמה/ }).first().click();
  await expect(tour).toBeVisible({ timeout: 20_000 });
  await tour.getByRole("button", { name: "דלג" }).click();
  await page.reload(); await page.waitForSelector("[data-tour=deadlines]"); await settle(page, 1200);
  await expect(tour).toHaveCount(0);
  await page.getByRole("button", { name: /יציאה/ }).first().click(); // leave the demo, then enter it again
  await page.getByRole("button", { name: /מצב הדגמה/ }).first().click({ timeout: 20_000 });
  await expect(tour).toBeVisible({ timeout: 20_000 });
});

test("a new Havruta starts with a short tour, once", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await page.goto("./");
  await page.getByRole("button", { name: /מתחילים|התחל/ }).first().click();
  for (const i of [0, 1]) await page.locator('input[autocomplete="new-password"]').nth(i).fill("sod-1234-x");
  await page.locator("form button:not([type=button])").first().click();
  const card = page.locator("[aria-labelledby=tour-title]");
  await expect(card).toContainText("שלב 1 מתוך 6", { timeout: 20_000 });
  for (let i = 0; i < 5; i++) await card.getByRole("button", { name: "הבא" }).click();
  await expect(card).toContainText("עכשיו מביאים את הקורסים");
  await card.getByRole("button", { name: "סיום" }).click();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("havruta.tour.due"))).toBeNull();
});
