/** Settings is a small gear beside Help, and every language switch carries a globe. */
import { enterDemo, expect, expectNoOverflow, test, type Lang } from "./fixtures";
const GLOBE = 'path[d^="M3 12a9 9"]';
for (const [w, h, lang, dark] of [[360, 740, "he", false], [360, 740, "en", true], [1280, 800, "he", true], [1280, 800, "en", false]] as [number, number, Lang, boolean][])
  test(`the gear and the globe, ${w}px ${lang}`, async ({ page, errors }) => {
    const he = lang === "he", name = he ? "הגדרות" : "Settings", shot = (n: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/gear-${n}-${w}-${lang}.png` });
    await page.setViewportSize({ width: w, height: h });
    await enterDemo(page, { lang, dark });
    if (w < 700) { await page.evaluate(() => { location.hash = "#/focus"; }); await page.getByRole("main").getByRole("button", { name: he ? /התחל|להתחיל/ : /start/i }).first().click(); await page.waitForTimeout(300); await expectNoOverflow(page, "header with the timer"); await shot("timer"); }
    const gear = page.locator(w < 700 ? "header" : "aside").getByRole("link", { name, exact: true });
    await expect(gear).toHaveCount(1); await gear.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name); await expect(gear).toHaveAttribute("aria-current", "page");
    const group = page.locator("#grp-profile button[aria-expanded]").first(); if ((await group.getAttribute("aria-expanded")) === "false") await group.click();
    await expect(page.locator("main label").filter({ has: page.locator(GLOBE) }).first()).toBeAttached();
    if (w < 700) { await page.getByRole("button", { name: he ? "עוד" : "More", exact: true }).last().click(); await expect(page.getByRole("dialog").getByRole("link", { name, exact: true })).toHaveCount(0); }
    else await page.locator("aside button[aria-expanded]").last().click();
    const pick = page.locator(w < 700 ? '[role="dialog"]' : "aside").locator("span").filter({ has: page.locator("select") }).last();
    await expect(pick.locator(GLOBE)).toBeVisible(); await page.waitForTimeout(400); await shot("menu");
    await pick.locator("select").selectOption(he ? "en" : "he");
    await expect(page.locator("html")).toHaveAttribute("lang", he ? "en" : "he");
    expect(errors).toEqual([]);
  });
test("a visitor sees the globe before choosing a code", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "en"));
  await page.setViewportSize({ width: 360, height: 740 }); await page.goto("./");
  await expect(page.locator("header").locator(GLOBE)).toBeVisible(); await expectNoOverflow(page, "landing");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/gear-visitor-360-en.png` });
});
