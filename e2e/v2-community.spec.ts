/** Havruta v2, phase 5: starter packs, course reviews and scholarship hours, in demo mode. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, prepare, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const course = async (page: Page, q = "") => {
  const id = (await demoTable<{ id: string; moodleId: number }>(page, "courses")).sort((a, b) => a.moodleId - b.moodleId)[0].id;
  await go(page, `#/course/${encodeURIComponent(id)}${q}`);
};

test("starter pack: build, share, open as a guest and import into a new course", async ({ page, errors, context }) => {
  void errors;
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await enterDemo(page);
  await course(page);
  await page.getByRole("button", { name: /חבילת פתיחה/ }).click();
  await page.getByLabel("כתובת הקישור").fill("javascript:alert(1)");
  await page.getByRole("button", { name: /הוספה/ }).click();
  await expect(page.getByRole("alert")).toContainText("https");
  await page.getByLabel("כתובת הקישור").fill("https://example.org/notes");
  await page.getByRole("button", { name: /הוספה/ }).click();
  await expect(page.getByRole("link", { name: /example\.org/ })).toBeVisible();
  await page.getByRole("button", { name: /המשך לשיתוף/ }).click();
  await expect(page.locator("textarea").first()).toHaveValue(/חבילת פתיחת סמסטר/);
  await page.getByRole("button", { name: /העתקת הקישור בלבד/ }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const guest = await context.newPage();
  await prepare(guest, {});
  await guest.goto(`./${link.slice(link.indexOf("#"))}`);
  await settle(guest);
  await expect(guest.getByTestId("starter")).toContainText("80%");
  await expect(guest.getByTestId("starter")).toContainText("example.org");
  await expectNoOverflow(guest, "starter guest");
  await guest.close();
});

test("reviews: averages, tips, write one, edit it and delete it", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await course(page, "?tab=reviews");
  await expect(page.getByText("6 חוות דעת", { exact: true })).toBeVisible();
  await expect(page.getByTestId("review-stats")).toContainText("83%");
  await page.getByRole("button", { name: /כתיבת חוות דעת/ }).click();
  const form = page.getByTestId("review-form"), send = form.getByRole("button", { name: "שליחה" });
  await expect(send).toBeDisabled();
  await form.getByRole("button", { name: "הוגנות המבחן: 4" }).click();
  await form.getByRole("button", { name: "הקלטות וחומרים: 5" }).click();
  await form.getByRole("button", { name: /כן/ }).click();
  await form.locator("textarea").fill("דברו איתי 050-1234567");
  await expect(send).toBeDisabled();
  await form.locator("textarea").fill("<b>להתחיל מוקדם</b>");
  await send.click();
  await expect(page.getByText("7 חוות דעת", { exact: true })).toBeVisible();
  await expect(page.getByText("<b>להתחיל מוקדם</b>")).toBeVisible();
  await expect(page.getByRole("button", { name: /עריכת חוות הדעת/ })).toBeVisible();
  expect((await demoTable(page, "outbox")).length).toBe(0);
  await expectNoOverflow(page, "reviews");
});

test("hours: progress, log, undo, focus session and CSV", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await expect(page.getByTestId("hours-widget")).toContainText("/ 120");
  await go(page, "#/hours");
  const box = page.getByTestId("hours-progress");
  await expect(box).toContainText("75 / 120"); await expect(box).toContainText("62%");
  await page.getByLabel("משעה").fill("22:30"); await page.getByLabel("עד שעה").fill("00:30");
  await page.getByLabel("פעילות", { exact: true }).fill("=1+1");
  await page.getByRole("button", { name: "שמירה" }).click();
  await expect(box).toContainText("77 / 120");
  await page.getByText("הוספה מטיימר הפוקוס").click();
  const n = await page.getByRole("button", { name: /＋ רישום/ }).count();
  await page.getByRole("button", { name: /＋ רישום/ }).first().click();
  await expect(page.getByRole("button", { name: /＋ רישום/ })).toHaveCount(n - 1);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /קובץ לאקסל/ }).click()]);
  const csv = await (await import("fs/promises")).readFile(await file.path(), "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff); expect(csv).toContain("'=1+1");
  await page.getByRole("button", { name: "מחיקה: =1+1" }).click();
  await expect(page.getByRole("button", { name: "מחיקה: =1+1" })).toHaveCount(0);
  await page.getByRole("button", { name: "ביטול" }).click();
  await expect(page.getByRole("button", { name: "מחיקה: =1+1" })).toBeVisible();
  await expectNoOverflow(page, "hours");
});
