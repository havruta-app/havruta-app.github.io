/** The front door on a real phone size: the 3D scene must be there, alive, above the fold, and must never trap the scroll. */
import { expect, test, type Page } from "@playwright/test";

const PHONES = [{ width: 375, height: 812 }, { width: 360, height: 780 }];
/** How much of the canvas is drawn, and a fingerprint of what is on it. */
const look = (p: Page) => p.locator("[data-orbit]").evaluate((c: HTMLCanvasElement) => {
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data; let on = 0, sum = 0;
  for (let i = 3; i < d.length; i += 4 * 7) { if (d[i] > 20) on++; sum = (sum * 31 + d[i] + d[i - 1]) % 1e9; }
  return { part: on / (d.length / 28), sum };
});

for (const theme of ["light", "dark"]) for (const viewport of PHONES) test.describe(`${viewport.width}px ${theme}`, () => {
  test.use({ viewport, hasTouch: true, isMobile: true });
  test("3D core, duo and buttons on the first screen; a thumb spins it and slides the blade", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load|net::/.test(m.text())) errors.push(m.text()); });
    await page.addInitScript((t) => { localStorage.setItem("havruta.theme", t); localStorage.setItem("havruta.lang", "he"); }, theme);
    await page.goto("./");
    const canvas = page.locator("[data-orbit]"), duo = page.locator("[data-mascot] img");
    await expect(canvas).toBeVisible(); await expect(duo).toBeVisible();
    await expect.poll(async () => (await look(page)).part).toBeGreaterThan(0.15);
    await page.waitForTimeout(1300);
    const c = (await canvas.boundingBox())!, d = (await duo.boundingBox())!;
    expect(c.y).toBeLessThan(600); expect(c.width).toBeGreaterThanOrEqual(260); expect(c.height).toBeGreaterThanOrEqual(200);
    expect(d.height).toBeGreaterThan(180); expect(d.y).toBeGreaterThan(c.y); expect(d.y + d.height).toBeLessThan(viewport.height);
    for (const b of await page.locator(".l-hero .l-btn").all()) { const r = (await b.boundingBox())!; expect(r.y + r.height).toBeLessThan(620); }

    // It turns by itself, with no touch at all
    const one = await look(page); await page.waitForTimeout(250); expect((await look(page)).sum).not.toBe(one.sum);
    // A sideways swipe spins it; the browser keeps the vertical one for scrolling
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (x: number, y: number, dx: number, dy: number) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 12, y: y + (dy * i) / 12 }] }); await page.waitForTimeout(16); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const hold = page.locator("[data-mascot]");
    await swipe(300, d.y + 90, -170, 4);
    await expect(hold).toHaveAttribute("data-yaw", /./); expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(page.locator(".l-hint")).toHaveAttribute("data-gone", "true");
    await swipe(190, d.y + 150, 3, -260);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(80);

    // The blade
    const cmp = page.locator("[data-compare]");
    await cmp.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 120));
    await page.waitForTimeout(400);
    const box = (await cmp.boundingBox())!, x = () => cmp.evaluate((e: HTMLElement) => parseFloat(e.style.getPropertyValue("--x")));
    await swipe(box.x + box.width * 0.55, box.y + 200, -120, 2);
    const a = await x(); expect(a).toBeGreaterThan(60); // Hebrew: the line starts on the right, so sliding left uncovers more of 2009
    await swipe(box.x + box.width * 0.25, box.y + 200, 180, 2);
    expect(await x()).toBeLessThan(40);
    await page.getByRole("slider", { name: /Moodle/ }).press("ArrowUp");

    // The toys work under a thumb too
    const flip = page.locator(".l-flip"); await flip.scrollIntoViewIfNeeded(); await flip.tap(); await expect(flip).toHaveAttribute("aria-pressed", "true");
    const grade = page.locator("[data-magen] input"); await grade.fill("60"); await expect(page.locator("[data-magen] output")).toHaveText("63.6");
    for (let y = 0; y < 9000; y += 700) { await page.evaluate((n) => scrollTo(0, n), y); await page.waitForTimeout(40); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
});

test("with reduced motion the scene is still drawn, and stays still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect.poll(async () => (await look(page)).part).toBeGreaterThan(0.15);
  const a = await look(page); await page.waitForTimeout(300); expect((await look(page)).sum).toBe(a.sum);
});

test("the page does not jump while it loads", async ({ page }) => {
  for (const [width, height] of [[1350, 940], [375, 812]]) {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number }; w.__cls = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("./");
    await page.waitForSelector("main h1");
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls), `${width}px`).toBeLessThan(0.05);
  }
});
