import { expect, test, type Page } from "@playwright/test";

const STORE = "https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo";
async function toConnect(page: Page, lang: "he" | "en") {
  await page.addInitScript((l) => { localStorage.setItem("havruta.lang", l); sessionStorage.setItem("havruta.tour.seen", "1"); }, lang);
  await page.goto("./#/connect");
  const pin = page.locator('input[type="password"]'), begin = page.getByRole("button", { name: /connect moodle|חברו את ה/i }).first();
  await expect(pin.first().or(begin)).toBeVisible();
  if (!(await pin.first().isVisible())) await begin.click();
  await pin.first().fill("test-pin-1"); await pin.nth(1).fill("test-pin-1"); await pin.nth(1).press("Enter");
  await expect(page.locator("select").filter({ has: page.locator("option[value=custom]") })).toBeVisible();
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const v of [{ lang: "he", w: 1280, cta: "התקן תוסף מ-Chrome Web Store", manual: "התקנה ידנית / מפתחים (ZIP)" }, { lang: "en", w: 375, cta: "Install from Chrome Web Store", manual: "Manual / Developer install (ZIP)" }] as const) {
  test(`one click from the store, the ZIP folded away (${v.lang}, ${v.w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: v.w, height: 900 });
    await toConnect(page, v.lang);
    const cta = page.getByRole("link", { name: v.cta });
    await expect(cta).toHaveAttribute("href", STORE);
    await expect(cta).toHaveAttribute("target", "_blank");
    await expect(cta).toHaveAttribute("rel", "noopener noreferrer");
    // The extension is the way; the others wait folded below it, one click away.
    await expect(page.locator("#link-login")).toHaveCount(0);
    await page.locator("[data-connect-other]").click();
    await expect(page.locator("#link-login")).toBeVisible();
    await page.locator("[data-connect-other]").click();
    await expect(page.locator("#link-login")).toHaveCount(0);
    const zip = page.locator('a[href$=".zip"]');
    await expect(zip).toBeHidden();
    expect(await fits(page)).toBe(true);
    if (process.env.EXT_SHOTS) await page.getByTestId("ext-guide").locator("..").screenshot({ path: `${process.env.EXT_SHOTS}/ext-${v.lang}.png` });
    await page.getByText(v.manual).click();
    await expect(zip).toHaveAttribute("href", "./havruta-extension.zip");
    await expect(page.getByText(/Load unpacked/)).toBeVisible();
    expect(await fits(page)).toBe(true);
    // The store's version (0.9.0) installs while the page is open: noticed without a refresh, and not called old.
    await page.evaluate(() => { document.documentElement.dataset.havrutaExtension = "0.9.0"; });
    await expect(page.getByTestId("ext-guide")).toHaveCount(0, { timeout: 5000 });
    await expect(page.locator("[data-ext-ready]").getByRole("button").first()).toBeVisible();
    await expect(page.locator(`a[href="${STORE}"]`)).toHaveCount(0);
  });
}

test.describe("Firefox", () => {
  test.use({ userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0" });
  test("says the store is coming, with the manual package and the link login", async ({ page }) => {
    await toConnect(page, "en");
    await expect(page.getByText(/coming soon to the Firefox store/)).toBeVisible();
    await expect(page.locator("#link-login")).toBeVisible(); // nothing to install in one click yet, so the other way is open
    await expect(page.locator(`a[href="${STORE}"]`)).toHaveCount(0);
    await page.getByText("Manual / Developer install (ZIP)").click();
    await expect(page.locator('a[href$=".zip"]')).toHaveAttribute("href", "./havruta-extension-firefox.zip");
  });
});

test.describe("phone", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" });
  test("no install button where the extension can't be installed", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await toConnect(page, "he");
    await expect(page.locator("#link-login")).toBeVisible();
    await expect(page.locator(`a[href="${STORE}"]`)).toHaveCount(0);
  });
});
