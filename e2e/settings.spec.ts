/** Settings: six categories, rows that open, a search, and every older link still landing on its row. */
import { enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";
import { all, Bench, first, fresh, toFold } from "./syncBench";

const CATS = ["general", "moodle", "sync", "reminders", "tools", "data"];
const shot = (page: import("@playwright/test").Page, n: string) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }) : null;

for (const [w, h, dark] of [[1440, 900, false], [1440, 900, true], [375, 812, false], [375, 812, true], [360, 740, false]] as const) test(`every row opens, nothing runs over, ${w}px ${dark ? "dark" : "light"}`, async ({ page, errors }) => {
  test.setTimeout(90_000); await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { dark }); await go(page, "#/settings");
  for (const c of CATS) {
    const tab = page.locator(`[data-cat=${c}]`); await tab.click(); await expect(tab).toHaveAttribute("aria-current", "true"); await expect(tab).toBeInViewport(); await expect(page.locator(`[data-settings-cat=${c}]`)).toBeVisible();
    for (;;) { const shut = page.locator("[data-settings-cat] h2 > button[aria-expanded=false]").first(); if (!(await shut.count())) break; await shut.click(); }
    await settle(page, 300); await expectNoOverflow(page, `${c} at ${w}`); await shot(page, `all-${w}-${dark ? "dark" : "light"}-${c}`);
    if (w < 700) expect(await page.locator("[data-cat], [data-settings-cat] h2 > button").evaluateAll((l) => l.filter((x) => x.getBoundingClientRect().height < 44).length)).toBe(0);
  }
  expect(errors).toEqual([]);
});

test("a link to a setting opens its category and its row, and the last category is remembered", async ({ page, errors }) => {
  await enterDemo(page);
  for (const [id, cat] of [["cloud", "sync"], ["reminders", "reminders"], ["notesapps", "tools"], ["advanced", "moodle"], ["data", "data"]]) {
    await go(page, `#/settings#set-${id}`); await expect(page.locator(`[data-settings-cat=${cat}]`)).toBeVisible(); await expect(page.locator(`#set-${id}-body`)).toBeVisible(); await expect(page.locator(`#set-${id}`)).toBeInViewport();
  }
  await toFold(page, "outbox"); await go(page, "#/calendar"); await go(page, "#/settings"); await expect(page.locator("[data-settings-cat=moodle]")).toBeVisible();
  await go(page, "#/settings?tab=tools"); await expect(page.locator("[data-settings-cat=tools]")).toBeVisible(); expect(errors).toEqual([]);
});

test("the search finds a setting by what it is called or what it holds", async ({ page, errors }) => {
  await enterDemo(page); await go(page, "#/settings"); const q = page.locator("[data-settings-search]"), hits = page.locator("[data-settings-hits]");
  await q.fill("מצב לילה"); await expect(hits.getByRole("button")).toHaveCount(1); await q.press("Enter"); await expect(page.locator("#set-look-body")).toBeVisible(); await expect(q).toHaveValue("");
  await q.fill("פרוקסי"); await hits.getByRole("button").first().click(); await expect(page.locator("#set-advanced-body")).toBeVisible();
  await q.fill("קקקקק"); await expect(hits).toContainText("לא נמצאה הגדרה כזאת"); await q.press("Escape"); await expect(hits).toHaveCount(0); expect(errors).toEqual([]);
});

test("with a cloud: its state in one row, the rest behind one line, and one place each for the code and for deleting", async ({ browser }) => {
  test.setTimeout(100_000); const b = new Bench(), A = await b.device(browser, "A"), p = A.page; await first(p); await toFold(p, "cloud");
  const cloud = p.locator("#set-cloud"); await expect(cloud.locator("[data-fold-state]")).toContainText("Dropbox"); await expect(cloud.getByRole("button", { name: "סנכרון עכשיו" })).toBeVisible(); await expect(cloud.getByRole("radiogroup")).toBeHidden(); await expect(cloud.getByRole("button", { name: "ניתוק" })).toBeHidden();
  await expect(p.locator("#set-devices [data-fold-state]")).toContainText("מכשיר אחד"); await shot(p, "on-1280");
  await cloud.locator("[data-cloud-more] > summary").click(); await expect(cloud.getByRole("radiogroup")).toBeVisible(); await expect(cloud.getByRole("button", { name: "ניתוק" })).toBeVisible();
  await expect(cloud.locator("[data-keep=dropbox]")).toHaveText("מתחברים פעם אחת ונשארים מחוברים בלי חידוש"); await expect(cloud.locator("[data-keep=onedrive]")).toBeVisible();
  for (const name of ["החלף PIN לכספת", "נתק ומחק הכול מהמחשב הזה"]) await expect(p.getByRole("button", { name })).toHaveCount(0);
  await p.setViewportSize({ width: 360, height: 760 }); await settle(p, 800); await expectNoOverflow(p, "sync at 360"); await expect(p.locator("[data-clash-pref]")).toBeVisible(); await shot(p, "on-360");
  await p.locator("[data-cat=data]").click(); for (const name of ["החלף PIN לכספת", "נתק ומחק הכול מהמחשב הזה"]) await expect(p.getByRole("button", { name })).toHaveCount(1); await expect(p.getByRole("button", { name: "מחיקת כל הנתונים המקומיים" })).toHaveCount(0); await expectNoOverflow(p, "data at 360"); await shot(p, "on-360-data");
  expect(A.errors).toEqual([]); await A.context.close();
});

test("a browser that fills a saved name by itself doesn't start a search, and the AI key isn't a sign-in", async ({ page, errors }) => {
  await enterDemo(page); await go(page, "#/settings"); const q = page.locator("[data-settings-search]");
  const fillsItself = () => q.evaluate((e: HTMLInputElement) => { e.blur(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(e, "מחשב משרד"); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
  for (let i = 0; i < 2; i++) {
    await page.locator("[data-cat=tools]").click(); await fillsItself();
    await expect(q).toHaveValue(""); await expect(page.locator("[data-settings-hits]")).toHaveCount(0); await expect(page.locator("[data-settings-cat=tools]")).toBeVisible();
  }
  await toFold(page, "ai"); await expect(page.locator("#set-ai-body [data-secret]")).toBeVisible(); await expect(page.locator("#set-ai-body [data-secret]")).toHaveCSS("-webkit-text-security", "disc");
  await expect(page.locator("#set-ai-body input[type=password]")).toHaveCount(0);
  await q.fill("מצב לילה"); await expect(page.locator("[data-settings-hits]")).toBeVisible(); expect(errors).toEqual([]);
});

/** A phone with a code and no cloud. It must say that it is a phone: on a computer the look at the battery hides a write inside a live query. */
async function newPhone(browser: import("@playwright/test").Browser) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, serviceWorkers: "block", userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" }), page = await context.newPage(), bad: string[] = [];
  await context.route(/^https:\/\/(?!localhost)/, (r) => r.abort()); await context.routeWebSocket(/^wss:/, () => {}); await context.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); });
  page.on("pageerror", (e) => bad.push(e.message)); page.on("console", (m) => { if (/page crashed|liveQuery context|ReadOnlyError/.test(m.text())) bad.push(m.text()); });
  const whole = async (at: string) => { await settle(page, 350); expect(bad, at).toEqual([]); };
  await fresh(page); return { context, page, whole };
}
test("a phone that never synced: every row of the settings opens", async ({ browser }) => {
  test.setTimeout(60_000); const { context, page, whole } = await newPhone(browser); await go(page, "#/settings");
  // The very first look at the devices, before anything gave this one its id.
  await page.locator("[data-cat=sync]").click(); await expect(page.locator('[data-device="this"]')).toBeVisible({ timeout: 10_000 }); await whole("sync");
  const ids = (await all<{ key: string; value: unknown }>(page, "syncMeta")).filter((r) => r.key === "deviceId"); expect(ids).toHaveLength(1);
  for (const c of CATS) {
    await page.locator(`[data-cat=${c}]`).click(); await expect(page.locator(`[data-settings-cat=${c}]`)).toBeVisible();
    for (;;) { const shut = page.locator("[data-settings-cat] h2 > button[aria-expanded=false]").first(); if (!(await shut.count())) break; await shut.click(); }
    await whole(c);
  }
  expect((await all<{ key: string; value: unknown }>(page, "syncMeta")).filter((r) => r.key === "deviceId")).toEqual(ids);
  await context.close();
});

test("a phone that never synced: every screen opens", async ({ browser }) => {
  test.setTimeout(60_000); const { context, page, whole } = await newPhone(browser);
  for (const to of ["", "calendar", "campus", "cards", "courses", "degree", "focus", "free", "grades", "groups", "guides", "hours", "mail", "messages", "miluim", "new", "news", "notebooks", "notes", "pdf", "recordings", "schedule"]) { await page.evaluate((h) => { location.hash = h; }, `#/${to}`); await whole(to || "home"); }
  await context.close();
});
