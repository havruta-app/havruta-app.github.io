import { expect, test } from "@playwright/test";

/** The dictionary comes in two files; a bad connection may lose either one. */
test("losing the second texts file never reloads the page or shows raw keys, and it recovers", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  let core = "", fails = 0, loads = 0;
  page.on("load", () => loads++);
  await page.route("**/assets/he-*.js", (r) => {
    const f = r.request().url().split("/").pop()!.split("?")[0];
    core ||= f; // the first one asked for is the first screen's
    if (f !== core && fails < 2) { fails++; return r.abort(); }
    return r.continue();
  });
  await page.goto("./");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect.poll(() => fails, { timeout: 15_000 }).toBe(2);
  expect(loads).toBe(1);
  expect(await page.locator("body").innerText()).not.toMatch(/\b[a-z]+\.[a-z]+[A-Z]?[a-z]*\b(?!\.)(?<!github\.io)$/m);
  await page.getByRole("button", { name: /נסו במצב הדגמה/ }).first().click();
  await expect(page.locator("#main h1").first()).toBeVisible({ timeout: 30_000 });
});

test("losing the first texts file offers a reload instead of a blank page", async ({ page }) => {
  await page.route("**/assets/he-*.js", (r) => r.abort());
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await page.goto("./");
  await expect(page.locator("#boot-slow")).toBeVisible({ timeout: 20_000 });
});
