/** Suggestions from messages have a button of their own on the calendar's toolbar, with how many wait; the menu does not repeat it. */
import { enterDemo, expect, expectNoOverflow, go, test, type Lang } from "./fixtures";
const SHOTS = process.env.SHOTS;
for (const [w, h, lang, dark] of [[360, 780, "en", true], [375, 812, "he", false], [375, 812, "en", true], [700, 900, "en", false], [1440, 900, "he", false], [1440, 900, "en", true]] as [number, number, Lang, boolean][]) {
  const he = lang === "he";
  test(`calendar toolbar: suggestions button (${w}, ${lang}, ${dark ? "dark" : "light"})`, async ({ page, errors }) => {
    await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark }); await go(page, "#/calendar");
    const b = page.locator("[data-suggest]"), n = b.locator("[data-waiting]"), bar = b.locator("xpath=..");
    await expect(n).toHaveText("4"); await expect(b).toHaveAccessibleName(he ? "הצעות מההודעות: 4 ממתינות" : "Suggestions from messages: 4 waiting"); await expect(b).toHaveAttribute("title", he ? "הצעות מההודעות" : "Suggestions from messages");
    if (w < 640) await expect(b.getByText(he ? "הצעות" : "Suggestions", { exact: true })).toBeHidden(); else await expect(b.getByText(he ? "הצעות" : "Suggestions", { exact: true })).toBeVisible();
    // One row, inside the screen.
    const tops = await bar.locator(":scope > *").filter({ visible: true }).evaluateAll((l) => l.map((x) => { const r = x.getBoundingClientRect(); return (r.top + r.bottom) / 2; })); expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(8);
    await expectNoOverflow(page, "calendar toolbar"); if (SHOTS) await page.screenshot({ path: `${SHOTS}/bar-${w}-${lang}.png` });
    await bar.locator('button[aria-haspopup="menu"]').click(); await expect(page.getByRole("menuitem").first()).toBeVisible(); await expect(page.getByRole("menuitem", { name: he ? /הצעות/ : /Suggestions/ })).toHaveCount(0); await page.keyboard.press("Escape");
    await b.click(); await expect(b).toHaveAttribute("aria-expanded", "true"); await expect(page.locator("[data-have]")).toBeVisible();
    // Every answer lowers the number.
    await page.locator('li[data-intent="several"]').getByRole("button", { name: he ? "לא רלוונטי" : "Not relevant" }).click(); await expect(n).toHaveText("3");
    await page.getByRole("button", { name: he ? "דחיית הכול" : "Dismiss all" }).click(); await expect(n).toHaveCount(0); await expect(b).toHaveAccessibleName(he ? "הצעות מההודעות" : "Suggestions from messages");
    await b.click(); await expect(page.locator("[data-have]")).toHaveCount(0); expect(errors).toEqual([]);
  });
}
