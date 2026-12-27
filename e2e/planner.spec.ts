/** The automatic study plan: spread over days, inside the daily limit, with a learned estimate. Nothing is saved before the student says so. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, test, type Lang } from "./fixtures";
const SHOTS = process.env.SHOTS;
for (const [w, h, lang, dark] of [[375, 812, "he", false], [1440, 900, "en", true]] as [number, number, Lang, boolean][]) {
  test(`study plan (${w}, ${lang})`, async ({ page, errors }) => {
    const he = lang === "he"; await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark });
    await go(page, "#/calendar?view=planner");
    await page.getByLabel(he ? "הכי הרבה ביום" : "Most in one day").selectOption("2");
    await page.locator("summary").filter({ hasText: he ? /כמה שעות/ : /hours/i }).first().click();
    await expect(page.locator("[data-learned]").first()).toContainText(he ? "לפי ההיסטוריה" : "from your history");
    await expectNoOverflow(page, "estimates"); if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-a-${w}.png` });
    const before = (await demoTable(page, "studyBlocks")).length;
    await page.getByRole("button", { name: he ? /הצעת תכנית/ : "Suggest a two-week plan" }).click();
    const save = page.getByRole("button", { name: he ? "שמירה ביומן" : /save to calendar|save/i }).last(); await expect(save).toBeVisible();
    expect((await demoTable(page, "studyBlocks")).length).toBe(before);
    await expectNoOverflow(page, "plan"); await save.scrollIntoViewIfNeeded(); if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-b-${w}.png` });
    await save.click(); await expect.poll(async () => (await demoTable(page, "studyBlocks")).length).toBeGreaterThan(before);
    const hours: Record<string, number> = {}; for (const b of await demoTable<{ start: number; end: number; deleted?: boolean }>(page, "studyBlocks")) if (!b.deleted && b.start > Date.now()) { const k = new Date(b.start).toDateString(); hours[k] = (hours[k] ?? 0) + (b.end - b.start) / 3600_000; }
    expect(Object.keys(hours).length).toBeGreaterThan(2); for (const x of Object.values(hours)) expect(x).toBeLessThanOrEqual(2.01);
    expect(errors).toEqual([]);
  });
}
