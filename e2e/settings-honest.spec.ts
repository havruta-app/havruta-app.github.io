import { enterDemo, expect, go, test } from "./fixtures";

// What the settings screen says is what happens.
test("a provider without a price list says that the budget is not kept", async ({ page }) => {
  await enterDemo(page); await go(page, "#/settings#set-ai");
  const ai = page.locator("#set-ai"), budget = ai.locator('input[type="number"]').last();
  await expect(budget).toBeEnabled(); await expect(ai).toContainText("הוצאה משוערת החודש");
  await ai.locator("select").first().selectOption("openai");
  // OpenAI starts with an estimate that is marked and can be changed; a model we know nothing about has no price.
  await expect(budget).toBeEnabled(); await expect(ai.locator("[data-estimated]")).toContainText("מחיר משוער");
  await expect(ai.getByLabel("מחיר קלט")).toHaveValue("2");
  await ai.locator('input[dir="ltr"]').first().fill("my-own-model");
  await expect(budget).toBeDisabled(); await expect(ai).toContainText("לא עוצר בקשות");
  // With the provider's own prices written, it is kept.
  await ai.getByLabel("מחיר קלט").fill("1.25"); await ai.getByLabel("מחיר פלט").fill("10");
  await expect(budget).toBeEnabled(); await expect(ai).toContainText("הוצאה משוערת החודש");
});

test("deleting everything in the demo leaves the browser's real settings alone", async ({ page }) => {
  await enterDemo(page); await page.evaluate(() => localStorage.setItem("havruta.keepme", "1"));
  await go(page, "#/settings#set-data");
  page.on("dialog", (d) => void d.accept());
  await page.locator("#set-data").getByRole("button", { name: "מחיקת כל הנתונים המקומיים" }).click();
  await expect(page.locator("#set-data")).toBeHidden();
  await expect(page.locator("#main h1").first()).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => [localStorage.getItem("havruta.keepme"), sessionStorage.getItem("havruta.demo")])).toEqual(["1", "1"]);
});

test("a tool that was switched off is gone from the settings too", async ({ page }) => {
  await enterDemo(page); await go(page, "#/settings#set-courses");
  const link = page.locator('#grp-courses a[href="#/hours"]'); await expect(link).toBeVisible();
  await page.locator("#grp-courses").getByLabel("מעקב שעות מלגה").click(); // saved first, then shown: uncheck() looks too early
  await expect(link).toHaveCount(0);
});

test("deleting everything really empties the browser, also outside the database", async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); });
  await page.goto("./#/connect");
  const pin = page.locator('input[type="password"]'), begin = page.getByRole("button", { name: /חברו את ה/ }).first();
  await expect(pin.first().or(begin).first()).toBeVisible();
  if (!(await pin.first().isVisible())) await begin.click();
  await pin.first().fill("test-pin-1"); await pin.nth(1).fill("test-pin-1"); await pin.nth(1).press("Enter");
  await expect(page.locator("select").first()).toBeVisible();
  await page.evaluate(async () => { localStorage.setItem("havruta.mark", "1"); await (await caches.open("havruta-remind")).put("./remind.json", new Response("[]")); });
  await go(page, "#/settings#set-data");
  let asked = ""; page.on("dialog", (d) => { asked = d.message(); void d.accept(); });
  await page.locator("#set-data").getByRole("button", { name: "מחיקת כל הנתונים המקומיים" }).click();
  await expect(page.locator("#set-data")).toBeHidden({ timeout: 20_000 });
  expect(asked).toContain("אי אפשר לבטל");
  await page.waitForLoadState("load");
  await expect.poll(() => page.evaluate(async () => [localStorage.getItem("havruta.mark"), (await caches.keys()).includes("havruta-remind")]).catch(() => null)).toEqual([null, false]);
  await expect(page.getByRole("button", { name: /חברו את ה/ }).first().or(pin.nth(1)).first()).toBeVisible(); // a new visitor again
});
