/** Links sent in WhatsApp groups: a phone lands in the demo and can send itself the link; a computer gets the page. */
import { expect, expectNoOverflow, test } from "./fixtures";

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, screen: { width: 360, height: 740 }, hasTouch: true, isMobile: true, locale: "en-US" });
  test("opens the demo in Hebrew, and offers to continue on the computer", async ({ page, errors }) => {
    void errors;
    await page.goto("./technion.html");
    const tour = page.getByRole("dialog", { name: "ברוכים הבאים לחברותא" });
    await expect(tour).toBeVisible({ timeout: 25_000 });
    await tour.getByRole("button", { name: "דלג" }).click();
    await page.getByRole("button", { name: "חיבור ה-Moodle שלי" }).click();
    const box = page.getByRole("dialog", { name: "ממשיכים במחשב" });
    const wa = decodeURIComponent((await box.getByRole("link", { name: /וואטסאפ/ }).getAttribute("href"))!);
    expect(wa).toMatch(/^https:\/\/wa\.me\/\?text=/); expect(wa).toContain("https://havruta-app.github.io/technion");
    expect(await box.getByRole("link", { name: /במייל/ }).getAttribute("href")).toMatch(/^mailto:\?subject=.*technion$/);
    await expectNoOverflow(page, "send to computer");
    if (process.env.SHARE_SHOT) await page.screenshot({ path: process.env.SHARE_SHOT });
    await box.getByRole("button", { name: "להתחבר בכל זאת מהטלפון" }).click();
    await expect(page.getByRole("button", { name: /מתחילים בחינם/ }).first()).toBeVisible({ timeout: 20_000 });
  });
  test("the tour ends with the same offer", async ({ page, errors }) => {
    void errors;
    await page.goto("./msc.html");
    const card = page.locator("[aria-labelledby=tour-title]");
    await expect(card).toHaveAttribute("data-tour-step", /^1\//, { timeout: 25_000 });
    for (let i = 0; i < 40 && !(await card.getByRole("button", { name: "סיום" }).isVisible()); i++) await card.getByRole("button", { name: "הבא", exact: true }).click();
    await card.getByRole("button", { name: "לחבר את הקורסים שלי" }).click();
    await expect(page.getByRole("dialog", { name: "ממשיכים במחשב" }).getByText("havruta-app.github.io/msc")).toBeVisible();
  });
});

test("a computer gets the page itself", async ({ page, errors }) => {
  void errors;
  await page.goto("./tau.html");
  await page.waitForTimeout(500);
  expect(page.url()).toContain("tau.html");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("תל אביב");
});
