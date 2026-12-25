/** "About us": posts and videos open, move and close, for visitors and in the app. */
import { enterDemo, expect, expectNoOverflow, test, type Lang } from "./fixtures";

for (const [w, h, lang, dark] of [[360, 740, "he", false], [375, 812, "en", true], [1280, 800, "he", true], [1280, 800, "en", false]] as [number, number, Lang, boolean][])
  test(`about us ${w}px ${lang}`, async ({ page, errors }) => {
    const he = lang === "he", shot = (n: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/news-${n}-${w}-${lang}.png` });
    await page.setViewportSize({ width: w, height: h });
    await enterDemo(page, { lang, dark });
    if (w > 700) await page.locator("aside").getByRole("link", { name: he ? "עלינו" : "About us" }).click();
    else { await page.getByRole("button", { name: he ? "עוד" : "More", exact: true }).last().click(); await page.waitForTimeout(400); await shot("menu"); await page.getByRole("dialog").getByRole("link", { name: he ? "עלינו" : "About us" }).click(); }
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(he ? "עלינו" : "About us");
    expect(await page.locator("[data-news-post]").count()).toBeGreaterThanOrEqual(26);
    await expect(page.locator("main").getByRole("button", { name: /^(העתקה|פרסום|שיתוף|copy|share|publish)$/i })).toHaveCount(0);
    await expect.poll(() => page.locator("[data-news-post] img").first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100);
    await expectNoOverflow(page, "news"); await shot("grid");

    await page.locator("[data-news-post]").first().click();
    const box = page.getByRole("dialog"), status = box.getByRole("status");
    await expect(status).toContainText("1"); await page.waitForTimeout(400); await shot("post");
    await box.getByRole("button", { name: he ? "התמונה הבאה" : "Next picture" }).click();
    await expect(status).toContainText(he ? "תמונה 2" : "Picture 2");
    await page.keyboard.press("ArrowRight");
    await expect(status).toContainText(he ? "תמונה 1" : "Picture 1");
    const before = await box.getAttribute("data-news-open");
    await box.getByRole("button", { name: he ? "הפוסט הבא" : "Next post" }).click();
    await expect(box).not.toHaveAttribute("data-news-open", before!);
    await expectNoOverflow(page, "post");
    await page.keyboard.press("Escape"); await expect(box).toHaveCount(0);

    await page.locator("[data-news-video]").first().click();
    await expect(box.locator("video")).toBeVisible(); await page.waitForTimeout(400); await shot("video");
    await box.getByRole("button", { name: he ? "סגירה" : "Close" }).click(); await expect(box).toHaveCount(0);
    expect(errors).toEqual([]);
  });

test("a visitor sees it without choosing a code", async ({ page, errors }) => {
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await page.goto("./#/news");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("עלינו");
  await page.locator("[data-news-post]").nth(3).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(errors).toEqual([]);
});
