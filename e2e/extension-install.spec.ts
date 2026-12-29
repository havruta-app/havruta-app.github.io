import { expect, test, type Page } from "@playwright/test";

const STORE = "https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo";
async function toConnect(page: Page, lang: "he" | "en") {
  await page.addInitScript((l) => { localStorage.setItem("havruta.lang", l); sessionStorage.setItem("havruta.tour.seen", "1"); }, lang);
  await page.goto("./#/connect");
  const pin = page.locator('input[type="password"]'), begin = page.getByRole("button", { name: /connect moodle|חברו את ה/i }).first();
  await expect(pin.first().or(begin)).toBeVisible();
  if (!(await pin.first().isVisible())) await begin.click();
  await pin.first().fill("test-pin-1"); await pin.nth(1).fill("test-pin-1"); await pin.nth(1).press("Enter");
  const uni = page.locator("select").filter({ has: page.locator("option[value=custom]") });
  await expect(uni).toHaveValue(""); // nobody is assumed to study anywhere
  await uni.selectOption("il-tau");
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
    // The store's version (0.12.1) installs while the page is open: noticed without a refresh, and not called old.
    await page.evaluate(() => { document.documentElement.dataset.havrutaExtension = "0.12.1"; });
    await expect(page.getByTestId("ext-guide")).toHaveCount(0, { timeout: 5000 });
    await expect(page.locator("[data-ext-ready]").getByRole("button").first()).toBeVisible();
    await expect(page.locator(`a[href="${STORE}"]`)).toHaveCount(0);
  });
}

test.describe("Firefox", () => {
  test.use({ userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0" });
  for (const v of [{ lang: "he", w: 1280, cta: "התקן תוסף מ-Firefox Add-ons", manual: "התקנה ידנית / מפתחים (ZIP)" }, { lang: "en", w: 375, cta: "Install from Firefox Add-ons", manual: "Manual / Developer install (ZIP)" }] as const) {
    test(`one click from Firefox Add-ons, the ZIP folded away (${v.lang}, ${v.w}px)`, async ({ page }) => {
      await page.setViewportSize({ width: v.w, height: 900 });
      await toConnect(page, v.lang);
      const cta = page.getByRole("link", { name: v.cta });
      await expect(cta).toHaveAttribute("href", "https://addons.mozilla.org/addon/havruta-moodle-connector/");
      await expect(cta).toHaveAttribute("target", "_blank");
      await expect(cta).toHaveAttribute("rel", "noopener noreferrer");
      await expect(page.getByText(/coming soon|בקרוב/i)).toHaveCount(0);
      await expect(page.locator(`a[href="${STORE}"]`)).toHaveCount(0);
      await expect(page.locator("#link-login")).toHaveCount(0); // folded, like in Chrome and Edge
      const zip = page.locator('a[href$=".zip"]');
      await expect(zip).toBeHidden();
      expect(await fits(page)).toBe(true);
      if (process.env.EXT_SHOTS) await page.screenshot({ path: `${process.env.EXT_SHOTS}/ff-${v.lang}.png` });
      await page.getByText(v.manual).click();
      await expect(zip).toHaveAttribute("href", "./havruta-extension-firefox.zip");
    });
  }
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

test("Haifa with extension 0.12.0 and nobody logged in to Moodle: asks for that login, then goes on by itself", async ({ page, context }) => {
  // Stands in for the extension: it gives up the first time, as 0.12.0 does on Haifa's error page.
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.havrutaExtension = "0.12.0"; });
    const w = window as unknown as { asked: number }; w.asked = 0;
    addEventListener("message", (e) => {
      if (e.data?.type !== "havruta:request-token") return;
      w.asked++;
      postMessage({ type: "havruta:token-result", requestId: e.data.requestId, ok: false, error: "LAUNCH_BLOCKED" }, location.origin);
    });
  });
  await context.route("https://mw26.haifa.ac.il/**", (r) => r.fulfill({ contentType: "text/html", body: "<h1>login</h1>" }));
  await context.route("https://mw27.haifa.ac.il/**", (r) => r.fulfill({ contentType: "text/html", body: "<h1>login</h1>" }));
  await toConnect(page, "he");
  await page.locator("select").filter({ has: page.locator("option[value=il-haifa]") }).selectOption("il-haifa");
  await page.locator("[data-ext-ready] button").first().click();
  const first = page.locator("[data-sign-in-first]");
  await expect(first).toBeVisible();
  await expect(page.locator("[data-session-connect]")).toHaveCount(0);
  if (process.env.EXT_SHOTS) await page.screenshot({ path: `${process.env.EXT_SHOTS}/signfirst.png` });
  const [tab] = await Promise.all([context.waitForEvent("page"), first.getByRole("button").click()]);
  expect(tab.url()).toMatch(/^https:\/\/mw\d\d\.haifa\.ac\.il\/auth\/saml2\/login\.php\?passive=off&wants=https%3A%2F%2Fmw\d\d\.haifa\.ac\.il%2Fmy%2F$/);
  await tab.close();
  await page.bringToFront();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(2);
  await expect(first).toHaveCount(0);
  await expect(page.locator("[data-session-connect]")).toBeVisible(); // still refused: now the other way in
});

test.describe("Edge", () => {
  test.use({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0" });
  test("installs from Edge's own store", async ({ page }) => {
    await toConnect(page, "he");
    await expect(page.getByRole("link", { name: "התקן תוסף מ-Edge Add-ons" })).toHaveAttribute("href", "https://microsoftedge.microsoft.com/addons/detail/iaeccconmecafdjdhommklnacieoopig");
    await expect(page.locator(`a[href="${STORE}"]`)).toHaveCount(0);
  });
});
