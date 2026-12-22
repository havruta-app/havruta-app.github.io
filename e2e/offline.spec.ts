/** Offline: the app keeps working without network, saves locally, and nothing is lost when it returns. */
import { demoTable, enterDemo, go, settle, test, expect } from "./fixtures";

// Offline works through the service worker's precache, like on a real phone.
test.use({ serviceWorkers: "allow" });

test("offline: add a task without network, nothing lost after reconnecting", async ({ page, context, errors }) => {
  void errors;
  await enterDemo(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready), null, { timeout: 30_000 });
  await page.reload(); // now the page is controlled by the service worker
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 30_000 });
  await settle(page, 1500); // precache finished
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  // Move around while offline: already-loaded screens and lazy chunks seen before.
  await go(page, "#/calendar?view=week");
  await go(page, "#/calendar?quickAdd=1");
  const dlg = page.getByRole("dialog");
  await dlg.locator('input[name="title"]').fill("משימה שנוספה בלי רשת");
  await dlg.getByRole("button", { name: "שמירה" }).click();
  await expect(dlg).toBeHidden();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await settle(page);
  await page.reload();
  await settle(page, 800);
  const items = await demoTable<{ title: string; deleted?: boolean }>(page, "plannerItems");
  expect(items.filter((i) => i.title === "משימה שנוספה בלי רשת" && !i.deleted)).toHaveLength(1);
  await go(page, "#/");
  await expect(page.locator("main")).not.toBeEmpty();
});
