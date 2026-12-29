/** The tour opens by itself: at every entry to the demo, and once in a new Havruta. */
import { expect, settle, test } from "./fixtures";

test("the demo opens with the tour, again at the next entry, but not on a refresh", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await page.goto("./");
  const tour = page.getByRole("dialog", { name: "ברוכים הבאים לחברותא" });
  await page.getByRole("button", { name: /מצב הדגמה/ }).first().click();
  await expect(tour).toBeVisible({ timeout: 20_000 });
  await tour.getByRole("button", { name: "דלג" }).click();
  await page.reload(); await page.waitForSelector("[data-tour=deadlines]"); await settle(page, 1200);
  await expect(tour).toHaveCount(0);
  await page.getByRole("button", { name: /יציאה/ }).first().click(); // leave the demo, then enter it again
  await page.getByRole("button", { name: /מצב הדגמה/ }).first().click({ timeout: 20_000 });
  await expect(tour).toBeVisible({ timeout: 20_000 });
});

test("a new Havruta connects first, and the short tour waits on the home screen, once", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await page.goto("./");
  await page.getByRole("button", { name: /חברו את ה/ }).first().click();
  for (const i of [0, 1]) await page.locator('input[autocomplete="new-password"]').nth(i).fill("sod-1234-x");
  await page.locator("form button:not([type=button])").first().click();
  const card = page.locator("[aria-labelledby=tour-title]");
  await expect(page).toHaveURL(/#\/connect$/, { timeout: 20_000 }); // they had asked to connect their Moodle
  await page.waitForTimeout(1200);
  await expect(card).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#/"; });
  await expect(card).toHaveAttribute("data-tour-step", "1/13", { timeout: 20_000 });
  for (let i = 0; i < 12; i++) await card.getByRole("button", { name: "הבא", exact: true }).click();
  await expect(card).toContainText("עכשיו מביאים את הקורסים");
  await card.getByRole("button", { name: "סיום" }).click();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("havruta.tour.due"))).toBeNull();
});

for (const [name, size] of [["computer", { width: 1280, height: 800 }], ["phone", { width: 360, height: 740 }]] as const) test(`every stop finds what it talks about (${name})`, async ({ page, errors }) => {
  void errors;
  await page.setViewportSize(size);
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await page.goto("./?demo=student");
  const card = page.locator("[aria-labelledby=tour-title]");
  await expect(card).toHaveAttribute("data-tour-step", "1/22", { timeout: 20_000 });
  for (let n = 2; n <= 22; n++) {
    await card.getByRole("button", { name: "הבא", exact: true }).click();
    await expect(card).toHaveAttribute("data-tour-step", `${n}/22`);
    await expect(card).toHaveCSS("opacity", "1");
    await expect(page.locator("[data-tour-light]"), `stop ${n}`).toHaveCount(n === 22 ? 0 : 1);
    // The light sits on something the tour marks (8 px around it), also after the page scrolled there.
    if (n < 22) await expect.poll(() => page.evaluate(() => { const l = document.querySelector("[data-tour-light]")!.getBoundingClientRect();
      return Math.min(...[...document.querySelectorAll("[data-tour]")].map((e) => { const b = e.getBoundingClientRect(); return Math.abs(b.top - 8 - l.top) + Math.abs(b.left - 8 - l.left); })); }), { message: `the light of stop ${n}` }).toBeLessThan(3);
    const box = (await card.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    if (n === 21) { const lit = (await page.locator("[data-tour-light]").boundingBox())!; expect(lit.y >= box.y + box.height || lit.y + lit.height <= box.y || lit.x + lit.width <= box.x || lit.x >= box.x + box.width, "the card doesn't cover the help bubble").toBe(true); }
    if (process.env.TOUR_SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.TOUR_SHOTS}/tour-${name}-${String(n).padStart(2, "0")}.png` }); }
  }
});

test("topics: start from one, and jump to the next", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await page.goto("./?demo=student");
  const card = page.locator("[aria-labelledby=tour-title]");
  await card.getByRole("button", { name: "יומן ומערכת שעות" }).click({ timeout: 20_000 });
  await expect(card).toContainText("1/4");
  await card.getByRole("button", { name: "לנושא הבא" }).click();
  await expect(card).toContainText("לומדים יחד");
  await card.getByRole("button", { name: "הבא", exact: true }).click(); // the last stop of a topic offers only "next"
  await expect(card.getByRole("button", { name: "לנושא הבא" })).toHaveCount(0);
});

test("the language can be changed inside the tour, and the sample data follows", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("havruta.lang", "en"));
  await page.goto("./?demo=student");
  const card = page.locator("[aria-labelledby=tour-title]");
  await expect(card).toContainText("Welcome to Havruta", { timeout: 25_000 });
  await card.getByRole("button", { name: "עברית" }).click();
  await expect(card).toContainText("ברוכים הבאים לחברותא", { timeout: 25_000 });
  await expect(page.locator("main")).toContainText("חדו\"א 2מ׳", { timeout: 15_000 }); // sample courses in Hebrew
  if (process.env.SHARE_SHOT) await page.screenshot({ path: process.env.SHARE_SHOT });
  await card.getByRole("button", { name: "הבא", exact: true }).click();
  await card.getByRole("button", { name: "English" }).click(); // later on: same stop, other language
  await expect(card).toHaveAttribute("data-tour-step", /^2\//);
  await expect(card.getByRole("button", { name: "Next", exact: true })).toBeVisible();
});
