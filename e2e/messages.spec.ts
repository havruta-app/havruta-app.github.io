/** What course messages say reaches the calendar as the right step, and an email can be put in its course by hand. */
import { enterDemo, expect, expectNoOverflow, go, test, type Lang } from "./fixtures";
const SHOTS = process.env.SHOTS;
for (const [w, h, lang, dark] of [[375, 812, "he", false], [1440, 900, "en", true]] as [number, number, Lang, boolean][]) {
  const he = lang === "he";
  test(`suggestions: more time, a cancelled class, and undo (${w}, ${lang})`, async ({ page, errors }) => {
    await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark }); await go(page, "#/calendar?suggest=1");
    const more = page.locator('li[data-intent="extend"]'), off = page.locator('li[data-intent="cancel"]');
    await expect(more).toHaveCount(1); await expect(off).toHaveCount(1);
    await expectNoOverflow(page, "suggestions"); if (SHOTS) await off.locator("xpath=ancestor::section[1]").screenshot({ path: `${SHOTS}/msg-${w}.png` });
    await more.getByRole("button", { name: he ? /^עדכון הדדליין/ : /^Move the deadline/ }).click(); await expect(more).toHaveCount(0);
    await page.getByRole("status").getByRole("button").last().click(); await expect(more).toHaveCount(1);
    await off.getByRole("button", { name: he ? "סימון כמבוטל" : "Mark as cancelled" }).click(); await expect(off).toHaveCount(0);
    expect(errors).toEqual([]);
  });
  test(`an email is put in a course by hand (${w}, ${lang})`, async ({ page, errors }) => {
    await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark }); await go(page, "#/mail");
    await page.locator('[data-tour="mail"] ul li button').first().click();
    const box = page.locator("[data-mail-course]"), pick = box.locator("select"); await expect(pick).toBeVisible();
    const id = await pick.locator("option").nth(2).getAttribute("value"); await pick.selectOption(id!); await expect(pick).toHaveValue(id!); await expect(box.locator("a")).toBeVisible();
    await expectNoOverflow(page, "mail"); if (SHOTS) await page.screenshot({ path: `${SHOTS}/mail-${w}.png` });
    await pick.selectOption(""); await expect(box.locator("a")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
