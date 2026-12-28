/** The footer rests at the bottom of a short screen and stays under everything on a long one. */
import { enterDemo, expect, expectNoOverflow, go, prepare, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const measure = (page: Page) => page.evaluate(() => {
  const f = document.querySelector("footer:has(a[href='#/about'])")!, m = document.querySelector("#main")!, nav = [...document.querySelectorAll("nav")].find((n) => getComputedStyle(n).position === "fixed" && n.getBoundingClientRect().height > 0);
  const box = f.getBoundingClientRect(), last = f.lastElementChild!.getBoundingClientRect();
  return { top: box.top, bottom: box.bottom, links: last.bottom, main: m.getBoundingClientRect().bottom, floor: nav ? nav.getBoundingClientRect().top : innerHeight, scroll: document.documentElement.scrollHeight - innerHeight };
});
/** Cuts the screen's content down, so it is short whatever the sample data holds. */
const shorten = (page: Page) => page.addStyleTag({ content: "#main > * { max-height: 200px; overflow: hidden; } .settle-wait { display: none; }" });

for (const [lang, width, height] of [["he", 1440, 900], ["en", 1280, 800], ["he", 375, 812], ["en", 360, 740], ["he", 390, 844]] as const) {
  test(`${lang} ${width}x${height}`, async ({ page, errors }) => {
    void errors;
    await page.setViewportSize({ width, height });
    await enterDemo(page, { lang, dark: lang === "en" });
    await expect(page.locator("[data-settled]")).toHaveCount(1);
    for (const hash of ["#/", "#/courses", "#/settings"]) {
      await go(page, hash);
      // As it is: the whole footer can be reached above the bottom bar, below all the content.
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(async () => { const m = await measure(page); return m.floor - m.bottom; }, { message: hash }).toBeGreaterThanOrEqual(-1);
      let m = await measure(page);
      expect(m.floor - m.bottom, hash).toBeLessThan(6); expect(m.top, hash).toBeGreaterThanOrEqual(m.main - 1);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/footer-${width}-${hash.slice(2) || "home"}.png` });
      if (hash === "#/settings") { expect(m.scroll).toBeGreaterThan(100); await page.evaluate(() => scrollTo(0, 0)); expect((await measure(page)).top).toBeGreaterThan(height); }
      // Short: nothing to scroll, and the footer is at the bottom.
      await page.evaluate(() => scrollTo(0, 0));
      const tag = await shorten(page);
      await expect.poll(async () => (await measure(page)).scroll, { message: `${hash} short` }).toBeLessThanOrEqual(0);
      m = await measure(page);
      expect(m.floor - m.bottom, `${hash} short`).toBeGreaterThanOrEqual(-1); expect(m.floor - m.bottom, `${hash} short`).toBeLessThan(6);
      expect(m.top).toBeGreaterThanOrEqual(m.main - 1);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/footer-${width}-${hash.slice(2) || "home"}-short.png` });
      await tag.evaluate((e) => (e as HTMLElement).remove());
    }
    await expectNoOverflow(page, "footer");
  });
}

test("a student with no courses yet: at the bottom without any help", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page, { lang: "he" }, "empty");
  await go(page, "#/courses");
  const m = await measure(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/footer-empty.png` });
  expect(m.scroll).toBeLessThanOrEqual(0); expect(m.floor - m.bottom).toBeLessThan(6);
});

test("the lock screen of a new visitor: under everything, on a phone too", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 375, height: 812 });
  await prepare(page, { lang: "he" }); await page.goto("./"); await settle(page);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(async () => { const m = await measure(page); return Math.abs(m.floor - m.bottom) < 6 && m.top >= m.main - 1; }).toBe(true);
});

for (const width of [1440, 375]) test(`a full-height page editor in a notebook gets no empty stretch under it (${width}px)`, async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width, height: 900 });
  await enterDemo(page, { lang: "he" }); await go(page, "#/notebooks/general"); await settle(page, 600);
  await page.locator("[data-add]").first().click(); await page.getByRole("menuitem", { name: "דף כתיבה / PDF חדש" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "פתיחת הדף" }).click();
  const pdf = page.locator(width < 768 ? ".ps" : ".nb-studio .ps").first(); await expect(pdf).toBeVisible({ timeout: 20_000 }); await settle(page);
  const m = await measure(page), end = (await pdf.boundingBox())!;
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/footer-notebook-${width}.png` });
  expect(m.top).toBeGreaterThanOrEqual(m.main - 1);
  if (width < 768) expect(end.y + end.height).toBeGreaterThan(890); // on a phone it covers the screen, footer and bar included
  else if (m.scroll > 0) expect(m.main - (end.y + end.height)).toBeLessThan(60); // it scrolls only because of what is on it
  await expectNoOverflow(page, "notebook");
});
