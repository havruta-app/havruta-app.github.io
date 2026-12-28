/** After an update to a new release: what changed opens once on the home screen, with pictures, and then quiet. */
import type { Page } from "@playwright/test";
import { enterDemo, expect, expectNoOverflow, go, test, type Lang } from "./fixtures";

const PIN = "test-pin-1";
for (const [w, h, lang, dark] of [[360, 740, "he", false], [1280, 800, "en", true]] as [number, number, Lang, boolean][])
  test(`what's new: once for someone who comes back, ${w}px ${lang}`, async ({ page, errors }) => {
    const he = lang === "he", shot = (n: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/whatsnew-${n}-${w}-${lang}.png` });
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript(([l, d]) => { localStorage.setItem("havruta.lang", l as string); localStorage.setItem("havruta.theme", d ? "dark" : "light"); sessionStorage.setItem("havruta.tour.seen", "1"); }, [lang, dark] as const);
    const box = page.getByRole("dialog").filter({ has: page.locator("[data-release]") }), pin = page.locator('input[type="password"]');
    const home = async () => { await page.evaluate(() => { location.hash = "#/"; }); await expect(page.locator("h1").first()).toBeVisible(); await page.waitForTimeout(1200); };
    // A new person hears nothing.
    await page.goto("./#/connect");
    const begin = page.getByRole("button", { name: /connect moodle|חברו את ה/i }).first();
    await expect(pin.first().or(begin).first()).toBeVisible();
    if (!(await pin.first().isVisible())) await begin.click();
    await pin.first().fill(PIN); await pin.nth(1).fill(PIN); await pin.nth(1).press("Enter");
    await expect(page.locator("select").filter({ has: page.locator("option[value=custom]") })).toBeVisible();
    await home(); await expect(box).toHaveCount(0);
    // The same person after an update.
    await page.evaluate(() => localStorage.setItem("havruta.seenVersion", "1.0.0"));
    const back = async () => { await page.reload(); if (await pin.first().isVisible({ timeout: 4000 }).catch(() => false) || await pin.first().waitFor({ timeout: 4000 }).then(() => true, () => false)) { await pin.first().fill(PIN); await pin.first().press("Enter"); await expect(pin).toHaveCount(0); } await home(); };
    await back();
    // It opens by itself: a screen with a real picture for each improvement, and one for the rest.
    await expect(box).toBeVisible();
    const step = (n: number) => expect(box.locator("[data-step]")).toHaveAttribute("data-step", String(n)), next = box.getByRole("button", { name: he ? "הבא" : "Next" });
    for (let i = 1; i <= 9; i++) {
      await step(i);
      const pic = box.locator("img"); await expect(pic).toHaveAttribute("src", new RegExp(`-${lang}-${dark ? "dark" : "light"}\\.webp$`));
      await expect.poll(() => pic.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThanOrEqual(880);
      await expectNoOverflow(page, `what's new ${i}`); if (process.env.SHOTS) await page.waitForTimeout(500); await shot(String(i));
      await next.click();
    }
    await step(10); expect(await box.locator("h4").count()).toBeGreaterThan(2); await shot("10");
    await page.keyboard.press(he ? "ArrowRight" : "ArrowLeft"); await step(9);
    await page.keyboard.press(he ? "ArrowLeft" : "ArrowRight"); await step(10);
    await box.getByRole("button", { name: he ? "הבנתי" : "Got it" }).click();
    await expect(box).toHaveCount(0);
    await back(); await expect(box).toHaveCount(0);
    expect(errors).toEqual([]);
  });

/** A second of blue: not every test browser has H.264, which the real clips need. */
const BLUE = Buffer.from("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJYEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggJC7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAxV0GNTGF2ZjYwLjE2LjEwMUSJiECPQAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYg6VMoBKOSACZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAvrwgDgibCBELqBCpqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDFzc9ZjwItjxYg6VMoBKOSACWfIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDEuMDAwMDAwMDAwAB9DtnVAneeBAKO8gQAAgLACAJ0BKhAACgAARwiFhYiFhIgCAgJ1qgP4Agz9KAD+/00S//xYV/FhX8WFf/FhX/z8zu3F/OYAo5WBAMgAsQEAARAQABgAGFgv9AAIAACjlYEBkACxAQABEBAAGAAYWC/0AAgAAKOVgQJYALEBAAEQEAAYABhYL/QACAAAo5WBAyAAsQEAARAQABgAGFgv9AAIAAAcU7trkbuPs4EAt4r3gQHxggGf8IED", "base64");
const story = async (page: Page) => { await enterDemo(page); await go(page, "#/settings"); await page.getByRole("button", { name: "מה חדש בחברותא", exact: true }).click(); const box = page.getByRole("dialog").filter({ has: page.locator("[data-release]") }); await expect(box.locator("img")).toBeVisible(); return box; };
test("a clip plays silently over its picture, can be stopped, and belongs to its own step", async ({ page, errors }) => {
  await page.route("**/whats-new/*.mp4", (r) => r.fulfill({ contentType: "video/webm", body: BLUE }));
  const box = await story(page), clip = box.locator("video"), paused = () => clip.evaluate((v: HTMLVideoElement) => v.paused);
  await expect(clip).toHaveAttribute("data-clip", "notebooks"); expect(await clip.evaluate((v: HTMLVideoElement) => v.muted && v.loop && v.playsInline)).toBe(true); await expect.poll(paused).toBe(false);
  await box.getByRole("button", { name: "עצירת הסרטון" }).click(); await expect.poll(paused).toBe(true); await box.getByRole("button", { name: "הפעלת הסרטון" }).click(); await expect.poll(paused).toBe(false);
  await box.getByRole("button", { name: "הבא" }).click(); await expect(box.locator("img")).toHaveAttribute("src", /sync-he-light/); await expect(clip).toHaveCount(0);
  await box.getByRole("button", { name: "הבא" }).click(); await expect(clip).toHaveAttribute("data-clip", "settings"); await box.getByRole("button", { name: "הקודם" }).click(); await expect(clip).toHaveCount(0); expect(errors).toEqual([]);
});
test("a clip that can't play leaves the picture", async ({ page, errors }) => {
  await page.route("**/whats-new/*.mp4", (r) => r.fulfill({ contentType: "video/mp4", body: "not a video ".repeat(500) }));
  const box = await story(page); await expect(box.locator("video")).toHaveCount(0); await expect.poll(() => box.locator("img").evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(1280); await expect(box.getByRole("button", { name: "עצירת הסרטון" })).toHaveCount(0); expect(errors).toEqual([]);
});
test("less motion: only the picture, and no clip is asked for", async ({ page, errors }) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); const asked: string[] = []; page.on("request", (r) => { if (r.url().endsWith(".mp4")) asked.push(r.url()); });
  const box = await story(page); await page.waitForTimeout(500); await expect(box.locator("video")).toHaveCount(0); expect(asked).toEqual([]); expect(errors).toEqual([]);
});

test("the demo shows nothing by itself, and Settings opens it", async ({ page, errors }) => {
  await page.addInitScript(() => localStorage.setItem("havruta.seenVersion", "1.0.0"));
  await enterDemo(page); await page.waitForTimeout(800);
  await expect(page.locator("[data-release]")).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#/settings"; });
  await page.getByRole("button", { name: "מה חדש בחברותא", exact: true }).click();
  await expect(page.getByRole("dialog").locator("[data-release]")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("the table of final grades scrolls inside itself on a narrow phone", async ({ page, errors }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await enterDemo(page);
  const id = await page.evaluate(async () => { location.hash = "#/courses"; await new Promise((r) => setTimeout(r, 1500)); return [...document.querySelectorAll<HTMLAnchorElement>('a[href*="#/course/"]')].find((a) => /מבני נתונים/.test(a.closest("li,article,section,div")?.textContent ?? a.textContent ?? ""))?.getAttribute("href")?.split("?")[0]; });
  await page.evaluate((h) => { location.hash = `${h}?tab=grades`; }, id);
  await page.getByText("טבלת רגישות").first().click();
  await expect(page.locator("details table").first()).toBeVisible();
  await expectNoOverflow(page, "grade table");
  expect(errors).toEqual([]);
});
