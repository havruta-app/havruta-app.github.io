/** Quick search in the wrong keyboard, a link that is not a recording, and suggested links on the concept map. */
import { enterDemo, expect, expectNoOverflow, go, test, type Lang } from "./fixtures";
const SHOTS = process.env.SHOTS;
for (const [w, h, lang, dark] of [[375, 812, "he", false], [1440, 900, "en", true]] as [number, number, Lang, boolean][]) {
  const he = lang === "he";
  test(`search and recordings (${w}, ${lang})`, async ({ page, errors }) => {
    await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark });
    await page.evaluate(() => { location.hash = "#/"; }); await page.waitForTimeout(400); await page.keyboard.press("Control+k");
    const box = page.locator("[role=combobox]"); await box.fill(he ? "jsut" : "בשךבוךוד");
    await expect(page.locator("[data-asked]")).toContainText(he ? "חדוא" : "calculus"); await expect(page.locator("#pal-0")).toContainText(he ? "חדו" : "Calculus");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/search-${w}.png` });
    await page.keyboard.press("Escape");
    await go(page, "#/recordings"); await page.locator("[data-rec-course] > summary").first().click(); const open = page.locator("[data-mark-recording] > button").first(); await open.click();
    await page.locator("[data-mark-recording] summary").first().click(); const courses = await page.locator("[data-rec-course]").count(), rows = page.locator("[data-mark-recording] details li"), n = await rows.count(); expect(n).toBeGreaterThan(0);
    await rows.first().getByRole("button").click(); await expect(rows).toHaveCount(n - 1); await expectNoOverflow(page, "recordings");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/recs-${w}.png` });
    await page.getByRole("status").getByRole("button").last().click(); await expect(page.locator("[data-rec-course]")).toHaveCount(courses);
    expect(errors).toEqual([]);
  });
}
