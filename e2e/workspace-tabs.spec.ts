/** Tabs and split view on a computer, in demo mode: opening, dragging, live data in both panes, and nothing of it on a phone. */
import type { Page } from "@playwright/test";
import { settle, expect, prepare, test, type Opts } from "./fixtures";

const WIDE = { width: 1440, height: 900 };
async function start(page: Page, hash = "#/", o: Opts = {}, size = WIDE) {
  await page.setViewportSize(size);
  await prepare(page, o);
  await page.goto(`/?demo=student${hash}`);
  await expect(page.locator("main h1, main h2").first()).toBeVisible();
}
const tabs = (p: Page) => p.locator("[data-tabs] li");
const side = (p: Page, s: "primary" | "secondary") => p.locator(`[data-side="${s}"]`);
const split = (p: Page) => p.locator('button[aria-pressed]:has(svg)').and(p.getByRole("button", { name: /מסך מפוצל|פיצול|[Ss]plit/ })).first();
const box = async (p: Page, s: "primary" | "secondary") => (await side(p, s).boundingBox())!;
const nav = (p: Page, hash: string) => p.locator(`nav a[href="${hash}"], aside a[href="${hash}"]`).first();
const noOverflow = async (p: Page) => {
  const wide = await p.evaluate(() => [document.documentElement, ...document.querySelectorAll("[data-side]")].map((e) => e.scrollWidth - e.clientWidth));
  expect(Math.max(...wide)).toBeLessThanOrEqual(1);
};

test("one tab shows no tab bar; Ctrl+click, middle click and + open more; closing goes back to none", async ({ page, errors }) => {
  await start(page);
  await expect(page.locator("[data-tabs]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "פתח לשונית חדשה" })).toBeVisible(); // the tabs' code comes a moment after the screen; before it the browser opens its own tab
  await nav(page, "#/grades").click({ modifiers: ["Control"] });
  await expect(tabs(page)).toHaveCount(2);
  expect(await page.evaluate(() => location.hash)).toBe("#/"); // it opened behind
  await nav(page, "#/calendar").click({ button: "middle" });
  await expect(tabs(page)).toHaveCount(3);
  await page.keyboard.press("Alt+3");
  await expect(page).toHaveURL(/#\/calendar|#\/grades/);
  await page.keyboard.press("Alt+t");
  await expect(tabs(page)).toHaveCount(4);
  await page.locator('main a[href="#/focus"]').first().click();
  await expect(page).toHaveURL(/#\/focus/);
  await expect(tabs(page)).toHaveCount(4); // the new tab became that screen
  await page.keyboard.press("Alt+w");
  await expect(tabs(page)).toHaveCount(3);
  await page.keyboard.press("Alt+Shift+T");
  await expect(page).toHaveURL(/#\/focus/);
  await tabs(page).first().click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveCount(5);
  await page.getByRole("menuitem").last().click();
  await expect(page.locator("[data-tabs]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const lang of ["he", "en"] as const) test(`${lang}: the divider follows the mouse, resets on double click, and survives a refresh`, async ({ page, errors }) => {
  await start(page, "#/grades", { lang, dark: lang === "en" });
  await nav(page, "#/calendar").click({ modifiers: ["Alt"] });
  await expect(side(page, "secondary")).toBeVisible();
  await page.waitForTimeout(600); // the second pane slides open
  const a = await box(page, "primary"), b = await box(page, "secondary");
  expect(a.x > b.x).toBe(lang === "he"); // the first pane starts where reading starts
  expect(Math.abs(a.width - b.width)).toBeLessThan(3);
  await noOverflow(page);
  const bar = page.getByRole("separator"), d = (await bar.boundingBox())!, x = d.x + d.width / 2;
  await page.mouse.move(x, 500); await page.mouse.down(); await page.mouse.move(x - 150, 500, { steps: 5 }); await page.mouse.up();
  const c = await box(page, "primary");
  expect(c.width - a.width).toBeCloseTo(lang === "he" ? 150 : -150, -1);
  expect(Math.abs((await bar.boundingBox())!.x - (d.x - 150))).toBeLessThan(4);
  await noOverflow(page);
  await page.reload();
  await expect(side(page, "secondary")).toBeVisible();
  expect(Math.abs((await box(page, "primary")).width - c.width)).toBeLessThan(3);
  await expect(page).toHaveURL(/#\/calendar/);
  await bar.dblclick();
  expect(Math.abs((await box(page, "primary")).width - a.width)).toBeLessThan(3);
  await bar.focus(); await page.keyboard.press("ArrowLeft");
  expect((await box(page, "primary")).width - a.width).toBeGreaterThan(lang === "he" ? 5 : -100);
  expect(errors).toEqual([]);
});

test("a change in one pane shows in the other at once", async ({ page, errors }) => {
  await start(page, "#/");
  await expect(page.getByRole("button", { name: "פצל מסך" })).toBeVisible(); // the shortcuts load together with the buttons
  await page.keyboard.press("Alt+\\");
  await expect(side(page, "secondary")).toBeVisible();
  await page.evaluate(() => { location.hash = "#/"; }); // the home screen in both
  const box1 = side(page, "primary").locator('input[type="checkbox"]').first(), box2 = side(page, "secondary").locator('input[type="checkbox"]').first();
  await expect(box1).toBeVisible(); await expect(box2).toBeVisible();
  const was = await box1.isChecked(), done = (s: "primary" | "secondary") => side(page, s).locator('input[type="checkbox"]:checked').count();
  await expect(async () => { expect(await done("primary")).toBe(await done("secondary")); }).toPass({ timeout: 8000 }); // both have loaded
  const before = await done("secondary");
  await box1.click();
  await expect.poll(() => done("secondary")).toBe(before + (was ? -1 : 1));
  await expect.poll(() => done("primary")).toBe(before + (was ? -1 : 1));
  expect(errors).toEqual([]);
});

test("a study room opens in one pane only", async ({ page, errors }) => {
  await start(page, "#/groups");
  const group = page.locator('main a[href^="#/groups/"]').first();
  const href = (await group.getAttribute("href"))!;
  await page.evaluate((h) => { location.hash = `${h}?tab=room`; }, href);
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "כניסה לחדר" }).click();
  await expect(page.getByRole("button", { name: "כניסה לחדר" })).toHaveCount(0);
  await page.keyboard.press("Alt+\\");
  await expect(side(page, "secondary")).toBeVisible();
  await page.evaluate((h) => { location.hash = `${h}?tab=room`; }, href);
  await expect(page.getByText("חדר הלמידה כבר פתוח בחלונית השנייה")).toHaveCount(1);
  await page.getByRole("button", { name: "עבור לחלונית" }).click();
  await expect(side(page, "primary")).toHaveAttribute("data-pane-in-use", /.*/);
  expect(errors).toEqual([]);
});

test("each tab keeps its place on the page, also with Back", async ({ page, errors }) => {
  await start(page, "#/grades", {}, { width: 1280, height: 600 });
  await nav(page, "#/calendar").click({ modifiers: ["Control"] });
  await page.evaluate(() => scrollTo(0, 420));
  await page.waitForTimeout(300);
  await tabs(page).nth(1).locator("button").first().click();
  await expect(page).toHaveURL(/#\/calendar/);
  await page.waitForTimeout(400);
  await page.goBack();
  await expect(page).toHaveURL(/#\/grades/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(380);
  await expect(tabs(page)).toHaveCount(2);
  expect(errors).toEqual([]);
});

for (const lang of ["he", "en"] as const) test(`${lang}: nothing of it on a phone, also after a split on a wide window`, async ({ page, errors }) => {
  await start(page, "#/grades", { lang });
  await nav(page, "#/calendar").click({ modifiers: ["Alt"] });
  await expect(side(page, "secondary")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator("[data-side], [data-tabs], [role=separator]")).toHaveCount(0);
  await expect(page.locator("main h1").first()).toBeVisible();
  await noOverflow(page);
  await page.setViewportSize(WIDE);
  await expect(side(page, "secondary")).toBeVisible(); // it comes back
  expect(errors).toEqual([]);
});

test("the screens fit half a window: no sideways scrolling anywhere", async ({ page, errors }) => {
  test.setTimeout(90_000);
  await start(page, "#/", {}, { width: 1100, height: 800 });
  await settle(page);
  await page.keyboard.press("Alt+\\");
  await expect(side(page, "secondary")).toBeVisible();
  const course = await page.evaluate(() => document.querySelector<HTMLAnchorElement>('a[href^="#/course/"]')?.getAttribute("href")?.split("?")[0] ?? "");
  const bad: string[] = [];
  for (const h of ["#/", "#/courses", course, `${course}?tab=grades`, `${course}?tab=examhub`, "#/calendar", "#/schedule", "#/grades", "#/recordings", "#/groups", "#/mail", "#/campus", "#/cards", "#/notebooks", "#/focus", "#/settings"]) {
    await page.evaluate((x) => { location.hash = x; }, h);
    await page.waitForTimeout(700);
    const over = await page.evaluate(() => { const e = document.querySelector("[data-pane-in-use]")!; return e.scrollWidth - e.clientWidth; });
    if (over > 1) bad.push(`${h} +${over}`);
  }
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});
