/** Links sent in WhatsApp groups: a phone lands in the demo and can send itself the link; a computer gets the page. */
import { expect, expectNoOverflow, test } from "./fixtures";

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, screen: { width: 360, height: 740 }, hasTouch: true, isMobile: true, locale: "en-US" });
  test("opens the demo in Hebrew, and offers to continue on the computer", async ({ page, errors }) => {
    void errors;
    await page.goto("./technion.html");
    const tour = page.getByRole("dialog", { name: "ברוכים הבאים לחברותא" });
    await expect(tour).toBeVisible({ timeout: 25_000 });
    await tour.getByRole("button", { name: "דלג" }).click();
    await page.getByRole("button", { name: "חיבור ה-Moodle שלי" }).click();
    const box = page.getByRole("dialog", { name: "איך נוח לכם לחבר את ה-Moodle?" });
    const wa = decodeURIComponent((await box.getByRole("link", { name: /וואטסאפ/ }).getAttribute("href"))!);
    expect(wa).toMatch(/^https:\/\/wa\.me\/\?text=/); expect(wa).toContain("https://havruta-app.github.io/technion");
    await expect(box.getByRole("button", { name: /העתקת הקישור|שיתוף הקישור/ })).toBeVisible();
    await expectNoOverflow(page, "send to computer");
    if (process.env.SHARE_SHOT) await page.screenshot({ path: process.env.SHARE_SHOT });
    await box.getByRole("button", { name: "להתחבר עכשיו מהטלפון" }).click();
    await expect(page.getByRole("button", { name: /חברו את ה-Moodle/ }).first()).toBeVisible({ timeout: 20_000 });
  });
  test("Ben-Gurion on a phone: from the computer first, and never a password field for the university", async ({ page, errors }) => {
    void errors;
    await page.goto("./bgu.html");
    await page.getByRole("dialog", { name: "ברוכים הבאים לחברותא" }).getByRole("button", { name: "דלג" }).click({ timeout: 25_000 });
    await page.getByRole("button", { name: "חיבור ה-Moodle שלי" }).click();
    await expect(page.locator("[data-bridge]")).toBeVisible(); await expect(page.locator("[data-bridge]").getByRole("link", { name: /וואטסאפ/ })).toHaveAttribute("href", /havruta-app\.github\.io%2Fbgu$/);
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  });
  test("the tour ends with the same offer", async ({ page, errors }) => {
    void errors;
    await page.goto("./msc.html");
    const card = page.locator("[aria-labelledby=tour-title]");
    await expect(card).toHaveAttribute("data-tour-step", /^1\//, { timeout: 25_000 });
    for (let i = 0; i < 40 && !(await card.getByRole("button", { name: "סיום" }).isVisible()); i++) await card.getByRole("button", { name: "הבא", exact: true }).click();
    await card.getByRole("button", { name: "לחבר את הקורסים שלי" }).click();
    await expect(page.getByRole("dialog", { name: "איך נוח לכם לחבר את ה-Moodle?" }).getByRole("link", { name: /וואטסאפ/ })).toHaveAttribute("href", /havruta-app\.github\.io%2Fmsc$/);
  });
});

test("Ben-Gurion: chosen already, the extension first, no password; the other addresses that were fixed", async ({ page, errors }) => {
  void errors;
  // The institutions' own sites are not asked from a test.
  await page.route(/^https:\/\/[^/]*\.ac\.il\//, (r) => r.abort());
  await page.addInitScript(() => sessionStorage.setItem("havruta.tour.seen", "1"));
  await page.goto("./bgu.html");
  await page.getByRole("link", { name: "מתחילים בחינם" }).first().click();
  await page.getByRole("button", { name: /חברו את ה-Moodle/ }).first().click();
  for (const i of [0, 1]) await page.locator('input[autocomplete="new-password"]').nth(i).fill("sod-1234-x");
  await page.locator("form button:not([type=button])").first().click();
  await expect(page.locator("form input[autocomplete='new-password']")).toHaveCount(0, { timeout: 20_000 });
  await page.evaluate(() => { location.hash = "#/connect"; });
  await expect(page.locator("form bdi", { hasText: "moodle.bgu.ac.il" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#ext-install")).toBeVisible();
  const secret = page.locator('form input[type="password"], form input[autocomplete="username"]'), url = page.locator('form input[type="url"]'), pick = page.locator("form select").first();
  await page.locator("[data-connect-other]").click(); await expect(page.locator("#link-login")).toBeVisible(); await expect(secret).toHaveCount(0);
  // Without the extension, the university sign-in starts at the login that returns to Moodle's app page.
  await page.evaluate(() => { window.open = (u) => { document.body.dataset.opened = String(u); return null; }; });
  await page.getByRole("button", { name: "פתיחת Moodle להתחברות" }).click();
  expect(await page.evaluate(() => document.body.dataset.opened)).toMatch(/^https:\/\/moodle\.bgu\.ac\.il\/moodle\/auth\/saml2\/login\.php\?passive=off&wants=https%3A%2F%2Fmoodle\.bgu\.ac\.il%2Fmoodle%2Fadmin%2Ftool%2Fmobile%2Flaunch\.php/);
  // The Open University gives apps no key: through the browser's own login, from the first moment.
  await pick.selectOption("il-openu"); await expect(page.locator("[data-session-connect]")).toBeVisible(); await expect(page.locator("#ext-install")).toHaveCount(0); await expect(secret).toHaveCount(0);
  await pick.selectOption("il-runi"); await expect(page.locator("form bdi", { hasText: /^moodle\.runi\.ac\.il/ })).toBeVisible(); await expect(url).toHaveCount(0);
  // Ariel and Ono have no address that opens: nothing to press until one is entered, and any page of the Moodle will do.
  for (const id of ["il-ariel", "il-ono"]) {
    await pick.selectOption(id); await expect(url).toHaveValue("https://"); await expect(secret).toHaveCount(0);
    if (!(await page.locator("#link-login").isVisible())) await page.locator("[data-connect-other]").click();
    await expect(page.getByRole("button", { name: /פתיחת Moodle להתחברות|פתיחה מחדש/ })).toBeDisabled();
  }
  await url.fill("https://lms.example.ac.il/moodle/course/view.php?id=5"); await url.blur(); await expect(url).toHaveValue("https://lms.example.ac.il/moodle"); await expect(page.getByRole("button", { name: /פתיחת Moodle להתחברות|פתיחה מחדש/ })).toBeEnabled();
  await pick.selectOption("custom"); await expect(secret).toHaveCount(0);
});

test("Haifa: chosen already, the extension first now that the stores have the one that works there, and the link without it", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => { sessionStorage.setItem("havruta.tour.seen", "1"); });
  await page.goto("./haifa.html");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("חיפה");
  if (process.env.HAIFA_SHOT) await page.screenshot({ path: process.env.HAIFA_SHOT.replace(".png", "-page.png"), fullPage: true });
  await page.getByRole("link", { name: "מתחילים בחינם" }).first().click();
  await page.getByRole("button", { name: /חברו את ה-Moodle/ }).first().click();
  for (const i of [0, 1]) await page.locator('input[autocomplete="new-password"]').nth(i).fill("sod-1234-x");
  await page.locator("form button:not([type=button])").first().click();
  await expect(page.locator("form input[autocomplete='new-password']")).toHaveCount(0, { timeout: 20_000 });
  await page.evaluate(() => { location.hash = "#/connect"; });
  await expect(page.locator("form bdi", { hasText: /^mw\d\d\.haifa\.ac\.il$/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#ext-install")).toBeVisible();
  await page.getByRole("button", { name: /חיבור בלי תוסף/ }).click();
  await expect(page.locator("#link-login")).toBeVisible();
  if (process.env.HAIFA_SHOT) await page.screenshot({ path: process.env.HAIFA_SHOT, fullPage: true });
});

test("a computer gets the page itself", async ({ page, errors }) => {
  void errors;
  await page.goto("./tau.html");
  await page.waitForTimeout(500);
  expect(page.url()).toContain("tau.html");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("תל אביב");
});

/** The pages count only on the live address, so it is played by the local copy and the counter is caught. */
for (const [name, off, want] of [["counted once, with nothing personal", null, 1], ["not counted when statistics are off", "havruta.usage.off", 0], ["not counted on the owner's device", "havruta.noCount", 0]] as const)
  test(`an opened link is ${name}`, async ({ page, baseURL }) => {
    const hits: string[] = [];
    await page.route("https://havruta.goatcounter.com/**", (r) => { hits.push(r.request().url()); expect(r.request().headers().referer).toBeUndefined(); return r.fulfill({ status: 200, body: "" }); });
    await page.route("https://havruta-app.github.io/**", async (r) => { const u = new URL(r.request().url()); await r.fulfill({ response: await page.request.get(new URL(u.pathname, baseURL).href) }); });
    if (off) await page.addInitScript((k) => localStorage.setItem(k, "1"), off);
    await page.goto("https://havruta-app.github.io/tau.html");
    await page.reload();
    await page.waitForTimeout(400);
    expect(hits).toHaveLength(want);
    if (want) expect(hits[0]).toMatch(/^https:\/\/havruta\.goatcounter\.com\/count\?p=link\/tau\/computer&t=link\/tau\/computer&e=true&rnd=\d+$/);
  });
