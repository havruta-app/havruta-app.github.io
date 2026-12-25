/** The map of institutions on the opening screen: search, pins, turning, and going on to connect with the right one chosen. */
import { expect, test, type Page } from "@playwright/test";

const ink = (p: Page) => p.locator("[data-country] canvas").evaluate((c: HTMLCanvasElement) => { const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data; let on = 0, sum = 0; for (let i = 3; i < d.length; i += 4 * 9) { if (d[i] > 60) on++; sum = (sum * 31 + d[i] + d[i - 1]) % 1e9; } return { part: on / (d.length / 36), sum }; });
async function open(page: Page, lang: string, theme: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load|net::/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(([l, t]) => { localStorage.setItem("havruta.lang", l); localStorage.setItem("havruta.theme", t); sessionStorage.setItem("havruta.tour.seen", "1"); }, [lang, theme]);
  await page.goto("./");
  // The map is built only when someone scrolls towards it.
  await expect(page.locator("[data-country]")).toHaveCount(0); await page.locator(".l-map-wait").evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - innerHeight));
  const map = page.locator("[data-country]"); await map.waitFor();
  const show = () => map.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 90));
  await show(); await page.waitForTimeout(900); await show();
  await expect.poll(async () => (await ink(page)).part).toBeGreaterThan(0.08);
  return { map, errors };
}
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("computer: search by city, choose, the whole country again, and connect to the one that was chosen", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { map, errors } = await open(page, "he", "dark"), find = map.locator("input"), list = map.locator(".l-map-list button");
  await expect(list).toHaveCount(42);
  await find.fill("חיפה"); await expect(list).toHaveCount(5);
  await find.fill("אין כזה"); await expect(list).toHaveCount(0); await expect(map).toContainText("לא מצאנו");
  await find.fill("בצלאל"); await expect(map.locator("[data-place=bezalel]")).toContainText("לפי כתובת ה-Moodle".slice(3));
  await expect(map).toHaveAttribute("data-zoomed", "true");
  await map.getByRole("button", { name: "חזרה לכל הארץ" }).click();
  await expect(list).toHaveCount(42); await expect(find).toHaveValue(""); await expect(map).not.toHaveAttribute("data-zoomed", "true");
  // The mouse turns it; a plain wheel still scrolls the page
  const box = (await map.locator("canvas").boundingBox())!, y0 = await page.evaluate(() => scrollY);
  await page.mouse.move(box.x + 300, box.y + 250); await page.mouse.down(); await page.mouse.move(box.x + 470, box.y + 240, { steps: 6 }); await page.mouse.up();
  await expect(map.locator("[data-place]")).toHaveCount(0); // turning is not choosing
  await page.mouse.wheel(0, 200); await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y0 + 100);
  await list.filter({ hasText: "אוניברסיטת חיפה" }).click();
  await map.locator("[data-place=haifa]").getByRole("button", { name: "להתחבר למוסד הזה" }).click();
  const pin = page.locator('input[type="password"]');
  await pin.first().fill("test-pin-1"); await pin.nth(1).fill("test-pin-1"); await pin.nth(1).press("Enter");
  await expect(page.locator("select").filter({ has: page.locator("option[value=custom]") })).toHaveValue("il-haifa", { timeout: 15_000 });
  expect(await wide(page)).toBeLessThanOrEqual(0); expect(errors).toEqual([]);
});

for (const [width, lang, theme] of [[375, "he", "light"], [360, "en", "dark"]] as const) test.describe(`${width}px ${lang}`, () => {
  test.use({ viewport: { width, height: 800 }, hasTouch: true, isMobile: true });
  test("phone: a thumb scrolls past it, taps on numbers come closer until one institution opens", async ({ page }) => {
    const { map, errors } = await open(page, lang, theme), canvas = map.locator("canvas");
    expect(await wide(page)).toBeLessThanOrEqual(0);
    const cdp = await page.context().newCDPSession(page), box = (await canvas.boundingBox())!, y0 = await page.evaluate(() => scrollY);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 180, y: box.y + 330 }] });
    for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 180, y: box.y + 330 - i * 20 }] }); await page.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y0 + 60);
    // Tap over a grid until something answers
    await map.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 90));
    const b = (await canvas.boundingBox())!, some = map.locator("[data-place]"), before = await map.locator(".l-map-list button").count();
    const hit = async () => (await some.count()) > 0 || (await map.locator(".l-map-list button").count()) < before;
    for (let y = 60; y < b.height - 60 && !(await hit()); y += 26) for (let x = 90; x < b.width - 70 && !(await hit()); x += 26) await page.touchscreen.tap(b.x + x, b.y + y);
    expect(await hit()).toBe(true);
    await map.locator(".l-map-list button").first().tap(); await expect(some).toHaveCount(1);
    for (const x of await map.locator("button:visible").all()) { const r = await x.boundingBox(); if (r) expect(r.height).toBeGreaterThanOrEqual(39.9); }
    expect(await wide(page)).toBeLessThanOrEqual(0); expect(errors).toEqual([]);
  });
});

test("with reduced motion it is drawn once and stays still, and choosing jumps there", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { map } = await open(page, "he", "light");
  const a = await ink(page); await page.waitForTimeout(300); expect((await ink(page)).sum).toBe(a.sum);
  await map.locator("input").fill("אילת"); await expect(map.locator("[data-place=bgu]")).toBeVisible();
  await expect.poll(async () => (await ink(page)).sum).not.toBe(a.sum);
});
