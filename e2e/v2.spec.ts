/** Havruta v2 features, end to end in demo mode. */
import { expect, expectNoOverflow, enterDemo, go, test } from "./fixtures";

test("timetable: generator, constraints and prerequisites tree", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/schedule");
  await expect(page.getByText(/^מערכת 1 מתוך/)).toBeVisible();
  await page.getByText("לאפשר חפיפה בין הרצאות").click();
  await page.getByRole("slider").fill("3");
  await expect(page.getByText("לפחות 3 ימים בין מבחני מועד א׳")).toBeVisible();
  await page.getByRole("button", { name: "🌳 עץ תואר וקדמים" }).click();
  await page.locator('[data-node="02340218"]').click();
  await page.getByLabel("מה אם אדחה או אכשל בקורס הזה?").check();
  await expect(page.getByText(/דחיית .* חוסמת/)).toBeVisible();
  await expectNoOverflow(page, "schedule + tree");
});

test("free time: link opens for a guest with no account", async ({ page, errors, context }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/free");
  await page.getByLabel("השם שיופיע לחברים").fill("דנה");
  await page.getByRole("button", { name: "יצירת קישור והעתקה" }).click();
  const href = await page.getByRole("link", { name: "WhatsApp" }).getAttribute("href");
  const link = decodeURIComponent(href!).match(/#\/s\/u\/\S+/)![0];
  expect(link.length).toBeLessThan(250);
  const guest = await context.newPage();
  await guest.goto(`./${link}`);
  await expect(guest.getByRole("heading", { name: "השעות הפנויות של דנה" })).toBeVisible();
  await expect(guest.getByText(/כולם פנויים \(2\/2\)/).first()).toBeVisible();
  const cell = guest.locator('[data-day="0"][data-slot="0"]');
  await cell.click();
  await expect(cell).toHaveAttribute("aria-label", /מתוך 2/);
  await expectNoOverflow(guest, "free guest");
});

test("catalog import: a pasted table becomes searchable courses", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/schedule");
  await page.getByRole("button", { name: "📥 ייבוא קטלוג" }).click();
  await page.getByLabel("טבלת קורסים").fill("10203; סטטיסטיקה למתחילים; 1; הרצאה; א; 10:00-12:00\n10203; סטטיסטיקה למתחילים; 1; תרגול; ג; 14:00-15:00");
  await page.getByRole("button", { name: "ייבוא קורס אחד" }).click();
  await page.getByLabel("חיפוש קורס").fill("סטטיס");
  await page.getByRole("button", { name: /סטטיסטיקה למתחילים/ }).click();
  await expect(page.locator('[data-lesson="10203"]')).toHaveCount(2);
});
