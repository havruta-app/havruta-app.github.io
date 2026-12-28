import { enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

const PHONE = "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";

for (const lang of ["he", "en"] as const) test(`computer (${lang}): a link opens the notification screen, which says honestly what needs the extension`, async ({ page, errors }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await enterDemo(page, { lang });
  await go(page, "#/settings#set-reminders");
  for (const id of ["open", "calendar", "remind", "watch", "phone"]) await expect(page.locator(`[data-notify="${id}"]`)).toHaveAttribute("data-state", "off");
  await expect(page.locator('[data-notify="watch"]')).toContainText("0.10.0");
  await expect(page.locator('[data-notify="watch"] button, [data-notify="phone"] button')).toHaveCount(0);
  await expectNoOverflow(page, "notifications");
  if (process.env.SHOTS) { await page.locator('[data-notify="calendar"]').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/notify-${lang}.png` }); }
  void errors;
});

test.describe("Firefox", () => {
  test.use({ userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0", viewport: { width: 1280, height: 900 } });
  test("the settings offer the extension from Firefox's own store", async ({ page, errors }) => {
    await enterDemo(page, { lang: "en" });
    await go(page, "#/settings#set-reminders");
    const cta = page.locator('[data-notify="remind"]').getByRole("link", { name: "Install from Firefox Add-ons" });
    await expect(cta).toHaveAttribute("href", "https://addons.mozilla.org/addon/havruta-moodle-connector/");
    await expect(cta).toHaveAttribute("rel", "noopener noreferrer");
    if (process.env.SHOTS) await page.locator('[data-notify="remind"]').screenshot({ path: `${process.env.SHOTS}/notify-ff.png` });
    void errors;
  });
});

test.describe("phone", () => {
  test.use({ userAgent: PHONE, viewport: { width: 375, height: 812 } });
  test("shows only what a phone can do, and connects nothing in the demo", async ({ page, errors }) => {
    await enterDemo(page);
    await go(page, "#/settings#set-reminders");
    await expect(page.locator('[data-notify="computer"]')).toBeVisible();
    await expect(page.locator('[data-notify="computer"] button')).toHaveCount(0);
    await expect(page.locator('[data-notify="remind"], [data-notify="watch"], [data-notify="phone"]')).toHaveCount(0);
    await expectNoOverflow(page, "notifications on a phone");
    void errors;
  });
});
