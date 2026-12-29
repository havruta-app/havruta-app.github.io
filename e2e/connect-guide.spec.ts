import { expect, test } from "@playwright/test";
import { enterDemo, expectNoOverflow, go } from "./fixtures";

for (const [lang, width] of [["he", 1280], ["he", 360], ["en", 360]] as const) {
  test(`connect: the drawing shows which line to copy (${lang}, ${width})`, async ({ page }) => {
    const he = lang === "he";
    await page.setViewportSize({ width, height: 800 });
    await enterDemo(page, { lang });
    await go(page, "#/connect");
    await page.locator("select").filter({ has: page.locator("option[value=custom]") }).selectOption("il-tau");
    await page.locator("[data-connect-other]").click();
    const guide = page.locator("[data-link-guide]");
    await expect(guide).toContainText(he ? "הקליקו כאן אם יישומון Moodle Mobile" : "Click here if the app does not open");
    await guide.getByText(he ? "בטלפון" : "On a phone", { exact: true }).click();
    await expect(guide).toHaveAttribute("data-link-guide", "phone");
    await expect(guide).toContainText(he ? "לחיצה ארוכה כאן" : "Press and hold here");
    await expectNoOverflow(page, "connect phone");
    const box = (await guide.boundingBox())!, card = (await guide.locator("xpath=ancestor::section[1]").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(card.x); expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
    if (process.env.SHOTS) await guide.locator("xpath=ancestor::section[1]").screenshot({ path: `${process.env.SHOTS}/guide-phone-${lang}-${width}.png` });
    await guide.getByText(he ? "במחשב" : "On a computer", { exact: true }).click();
    await expect(guide).toContainText(he ? "קליק ימני כאן" : "Right-click here");
    await expectNoOverflow(page, "connect computer");
    if (process.env.SHOTS) await guide.locator("xpath=ancestor::section[1]").screenshot({ path: `${process.env.SHOTS}/guide-pc-${lang}-${width}.png` });
  });
}
