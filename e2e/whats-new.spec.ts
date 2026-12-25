/** After an update to a new release: one line on the home screen, a short list behind it, and then quiet. */
import { enterDemo, expect, expectNoOverflow, test, type Lang } from "./fixtures";

const PIN = "test-pin-1";
for (const [w, h, lang, dark] of [[360, 740, "he", false], [1280, 800, "en", true]] as [number, number, Lang, boolean][])
  test(`what's new: once for someone who comes back, ${w}px ${lang}`, async ({ page, errors }) => {
    const he = lang === "he", shot = (n: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/whatsnew-${n}-${w}-${lang}.png` });
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript(([l, d]) => { localStorage.setItem("havruta.lang", l as string); localStorage.setItem("havruta.theme", d ? "dark" : "light"); sessionStorage.setItem("havruta.tour.seen", "1"); }, [lang, dark] as const);
    const box = page.locator("[data-whats-new]"), pin = page.locator('input[type="password"]');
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
    await expect(box).toBeVisible(); await expectNoOverflow(page, "what's new line"); await shot("line");
    await box.getByRole("button", { name: he ? "מה חדש?" : "What's new?" }).click();
    const list = page.getByRole("dialog");
    await expect(list.locator("[data-release] li")).toHaveCount(6); await expectNoOverflow(page, "what's new"); await page.waitForTimeout(400); await shot("list");
    await list.getByRole("button", { name: he ? "הבנתי" : "Got it" }).click();
    await expect(list).toHaveCount(0); await expect(box).toHaveCount(0);
    await back(); await expect(box).toHaveCount(0);
    expect(errors).toEqual([]);
  });

test("the demo shows no update line, and Settings opens the list", async ({ page, errors }) => {
  await page.addInitScript(() => localStorage.setItem("havruta.seenVersion", "1.0.0"));
  await enterDemo(page); await page.waitForTimeout(800);
  await expect(page.locator("[data-whats-new]")).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#/settings"; });
  await page.getByRole("button", { name: "מה חדש", exact: true }).click();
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
