/** First minutes: a phone is led to a computer without being blocked, and Google joins the two. Nothing here leaves this machine. */
import type { BrowserContext, Page } from "@playwright/test";
import { expect, expectNoOverflow, test } from "./fixtures";

const start = (page: Page, lang = "he") => page.addInitScript((l) => { localStorage.setItem("havruta.lang", l); sessionStorage.setItem("havruta.tour.seen", "1"); }, lang);
async function newVault(page: Page) {
  const pin = page.locator('input[autocomplete="new-password"]');
  await pin.first().fill("sod-1234-x"); await pin.nth(1).fill("sod-1234-x"); await pin.nth(1).press("Enter");
  await expect(pin).toHaveCount(0, { timeout: 20_000 });
}

for (const [lang, width] of [["he", 375], ["en", 360]] as const) test.describe(`a phone (${lang}, ${width})`, () => {
  test.use({ viewport: { width, height: 780 }, screen: { width, height: 780 }, hasTouch: true, isMobile: true,
    userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" });

  test("connecting Moodle goes on from the phone, with the computer as a second way", async ({ page, errors }) => {
    void errors;
    await start(page, lang);
    await page.goto("./");
    await expect(page.locator("[data-mascot] img")).toBeVisible();
    await expect.poll(() => page.locator("[data-mascot] img").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0 && /mascot/.test(i.currentSrc))).toBe(true);
    await expectNoOverflow(page, "landing");
    await page.getByRole("button", { name: /חברו את ה|connect moodle/i }).first().click();
    const box = page.locator("[data-bridge]");
    const href = new URL((await box.getByRole("link").getAttribute("href"))!);
    expect(href.origin + href.pathname).toBe("https://wa.me/");
    expect(href.searchParams.get("text")).toMatch(/https:\/\/havruta-app\.github\.io\/$/); // no demo, no #address
    await expectNoOverflow(page, "bridge");
    await box.getByRole("button", { name: /QR/ }).click();
    await expect(page.locator("[data-scan] li")).toHaveCount(3);
    await expectNoOverflow(page, "scan");
    // Not configured in this build, so it isn't offered.
    await expect(box.getByRole("button", { name: /Google Drive/ })).toHaveCount(0);
    await box.getByRole("button", { name: /להתחבר עכשיו מהטלפון|Connect now from this phone/ }).click();
    await newVault(page);
    // Straight to connecting: no tour or install strip over it, and no university chosen for them.
    const uni = page.locator("select").filter({ has: page.locator("option[value=custom]") });
    await expect(uni).toHaveValue("", { timeout: 15_000 });
    await expect(page.locator("#link-login")).toHaveCount(0);
    await expectNoOverflow(page, "where do you study");
    await uni.selectOption("il-technion");
    await expect(page.locator("#link-login")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("[data-bridge]")).toHaveCount(0);
  });

  test("the demo opens from the card in one tap", async ({ page, errors }) => {
    void errors;
    await start(page, lang);
    await page.goto("./");
    await page.getByRole("button", { name: /חברו את ה|connect moodle/i }).first().click();
    await page.getByRole("button", { name: /נסו קודם במצב הדגמה|Try the demo first/ }).click();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("havruta.demo")).catch(() => ""), { timeout: 20_000 }).toBe("1");
    await expect(page.locator("#main h1").first()).toBeVisible({ timeout: 20_000 });
  });

  test("a shared link opens without any of this", async ({ page }) => {
    await start(page, lang);
    await page.goto("./#/s/u/AAAA-this-is-not-a-real-link");
    await expect(page.locator("main")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.locator("[data-bridge]")).toHaveCount(0);
    await expect(page).toHaveURL(/#\/s\//);
  });

  test("a pasted pairing link is taken, and skips the explanations", async ({ page }) => {
    await start(page, lang);
    await page.goto("./");
    await page.getByRole("button", { name: /חברו את ה|connect moodle/i }).first().click();
    await page.getByRole("button", { name: /QR/ }).click();
    await page.locator("[data-scan] summary").click();
    await page.locator("[data-scan] input").fill("https://havruta-app.github.io/#pair=abcdefghijklmnop");
    await expect(page.locator('input[autocomplete="new-password"]').first()).toBeVisible({ timeout: 15_000 });
  });
});

/** Google's sign-in, Drive and Calendar, played by this test. */
async function fakeGoogle(context: BrowserContext, scopes: string) {
  const files = new Map<string, { id: string; body: string }>(), events: string[] = [], asked: string[] = [];
  await context.routeWebSocket(/^wss:/, (ws) => ws.onMessage((m) => { const [k, id] = JSON.parse(String(m)) as string[]; if (k === "REQ") ws.send(JSON.stringify(["EOSE", id])); })); // a sync tells the other devices through a relay
  await context.route("https://accounts.google.com/gsi/client", (r) => r.fulfill({ contentType: "text/javascript", body:
    `window.google={accounts:{oauth2:{initTokenClient:(c)=>({requestAccessToken:(o)=>{window.__asked=c.scope;(window.__opts??=[]).push(o);setTimeout(()=>c.callback({access_token:"t",expires_in:3600,scope:${JSON.stringify(scopes)}}),50)}}),revoke(){}}}}` }));
  await context.route("https://www.googleapis.com/**", async (r) => {
    const q = r.request(), u = new URL(q.url()), json = (b: unknown) => r.fulfill({ contentType: "application/json", body: JSON.stringify(b), headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (q.method() === "OPTIONS") return json({});
    if (u.pathname.startsWith("/calendar")) { if (q.method() !== "GET") events.push(u.pathname); return json({ id: "cal", items: [] }); }
    if (u.pathname.endsWith("/about")) return json({ user: { emailAddress: "student@example.com" } });
    if (u.pathname.startsWith("/upload")) {
      const raw = q.postData() ?? "", name = /"name":"([^"]+)"/.exec(raw)?.[1] ?? "?";
      files.set(name, { id: `f${files.size}`, body: raw }); return json({ id: `f${files.size}` });
    }
    if (q.method() === "POST") return json({ id: "folder" });
    return json({ files: [] });
  });
  return { files, events, asked };
}
const DRIVE = "https://www.googleapis.com/auth/drive.file", CAL = "https://www.googleapis.com/auth/calendar.app.created";
const setClient = (page: Page) => page.evaluate(async () => {
  const name = (await indexedDB.databases()).map((d) => d.name!).find((x) => /havruta/i.test(x) && !/demo/i.test(x))!;
  const db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open(name); q.onsuccess = () => ok(q.result); });
  await new Promise((ok) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put({ key: "settings.googleClientId", value: "test.apps.googleusercontent.com", updatedAt: Date.now() }); t.oncomplete = ok; });
  db.close();
});

test.describe("a computer", () => {
  test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });

  test("after Moodle connects, Google is one optional click", async ({ page, context, errors }) => {
    void errors;
    const g = await fakeGoogle(context, `${DRIVE} ${CAL}`);
    await context.route("https://moodle.example.edu/**", (r) => {
      const u = new URL(r.request().url()), p = new URLSearchParams(r.request().postData() ?? u.search), f = p.get("wsfunction") ?? u.searchParams.get("wsfunction");
      const body = u.pathname.endsWith("token.php") ? { token: "abc" }
        : f === "core_webservice_get_site_info" ? { userid: 5, fullname: "Noa Levi", username: "noa", sitename: "Example", siteurl: "https://moodle.example.edu", release: "4.1", functions: [] }
        : f === "core_enrol_get_users_courses" ? [{ id: 7, shortname: "ALG", fullname: "Algebra", startdate: Math.floor(Date.now() / 1000) - 86400 * 20, visible: 1 }] : [];
      return r.fulfill({ contentType: "application/json", body: JSON.stringify(body), headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    });
    await start(page);
    await page.goto("./");
    await page.getByRole("button", { name: /חברו את ה/ }).first().click();
    await newVault(page);
    await setClient(page);
    await page.locator("select").filter({ has: page.locator("option[value=custom]") }).selectOption("custom");
    await page.locator('input[type="url"]').fill("https://moodle.example.edu");
    if (await page.locator("[data-connect-other][aria-expanded=false]").count()) await page.locator("[data-connect-other]").click();
    await expect(page.locator('input[autocomplete="username"]')).toHaveCount(0); // no Moodle password on a computer
    await page.getByLabel(/^טוקן שירותי רשת/).fill("0123456789abcdef0123456789abcdef"); await page.getByRole("button", { name: "התחברות", exact: true }).click();
    const next = page.locator("[data-after-connect]");
    await expect(next).toBeVisible({ timeout: 20_000 });
    if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/after.png` }); }
    await next.getByRole("button", { name: "התחברות עם Google" }).click();
    await expect(next.getByText(/^מסונכרן/)).toBeVisible({ timeout: 15_000 });
    expect(await page.evaluate(() => (window as unknown as { __asked: string }).__asked)).toBe(`${DRIVE} ${CAL}`); // never a mail permission
    expect([...g.files.keys()]).toEqual(expect.arrayContaining(["manifest.json", "vault.enc", "courses.enc"]));
    expect([...g.files.values()].map((f) => f.body).join()).not.toContain("0123456789abcdef0123456789abcdef"); // the Moodle key is only there encrypted
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/after-done.png` });
    await next.getByRole("button", { name: "לקורסים שלי" }).click();
    await expect(page.getByText("Algebra").first()).toBeVisible();
  });

  test("refusing the calendar still leaves the backup working", async ({ page, context, errors }) => {
    void errors;
    const g = await fakeGoogle(context, DRIVE);
    await start(page);
    await page.goto("./");
    await page.getByRole("button", { name: /חברו את ה/ }).first().click();
    await newVault(page);
    await setClient(page);
    await page.evaluate(() => { location.hash = "#/settings#set-google"; });
    const card = page.locator("[data-google-sync]");
    await card.getByRole("button", { name: "התחברות עם Google" }).click();
    await expect(card.getByText(/הגיבוי מסונכרן/)).toBeVisible({ timeout: 15_000 });
    expect(g.files.has("manifest.json") && g.files.has("vault.enc")).toBe(true); expect(g.events).toEqual([]);
    await expect(card.getByText("student@example.com")).toBeVisible();
    // Opened again within the hour: goes on by itself. When it is over: one quiet button, and the same account.
    const opts = () => page.evaluate(() => (window as unknown as { __opts?: unknown[] }).__opts ?? []), again = async () => { await page.reload(); await page.locator('input[autocomplete="current-password"]').first().fill("sod-1234-x"); await page.keyboard.press("Enter"); };
    await again(); await expect(page.locator('[data-sync-pill="synced"]:visible')).toBeVisible({ timeout: 15_000 }); expect(await opts()).toEqual([]);
    await page.addInitScript(() => { const real = Date.now.bind(Date); Date.now = () => real() + 3_600_000; });
    await again(); await page.locator('[data-sync-pill="paused"]:visible').click({ timeout: 15_000 }); expect(await opts()).toEqual([]);
    await page.locator("[data-sync-panel]").getByRole("button", { name: "חידוש מהיר" }).click();
    await expect(page.locator('[data-sync-pill="synced"]:visible')).toBeAttached({ timeout: 15_000 }); expect(await opts()).toEqual([{ prompt: "", login_hint: "student@example.com" }]);
  });

  test("a second calendar in Google is never made without asking", async ({ page, context, errors }) => {
    void errors;
    const g = await fakeGoogle(context, CAL);
    await start(page);
    await page.goto("./");
    await page.getByRole("button", { name: /חברו את ה/ }).first().click();
    await newVault(page);
    await setClient(page);
    await page.evaluate(() => { location.hash = "#/calendar"; });
    await page.locator("#main [aria-haspopup=menu]").first().click();
    await page.getByText("בטלפון וב-Google").first().click();
    const box = page.locator("[aria-labelledby=pc-title]");
    await box.getByRole("button", { name: "סנכרון ל-Google Calendar" }).click();
    await expect(box.locator("[data-cal-ask]")).toContainText("כבר סנכרנתם יומן ממכשיר אחר?");
    expect(g.events).toEqual([]);
    await box.getByRole("button", { name: "זו הפעם הראשונה, ליצור יומן" }).click();
    await expect.poll(() => g.events.filter((e) => e.endsWith("/calendars")).length, { timeout: 15_000 }).toBe(1);
    await box.getByRole("button", { name: "סנכרון מחדש" }).click(); // known now: no question, no other calendar
    await expect(box.getByRole("button", { name: "סנכרון מחדש" })).toBeEnabled();
    await expect(box.locator("[data-cal-ask]")).toHaveCount(0);
    expect(g.events.filter((e) => e.endsWith("/calendars"))).toHaveLength(1);
  });

  test("where Google is not set up, a calm note and no button", async ({ page, errors }) => {
    void errors;
    await start(page);
    await page.goto("./");
    await page.getByRole("button", { name: /חברו את ה/ }).first().click();
    await newVault(page);
    await page.evaluate(() => { location.hash = "#/settings#set-google"; });
    await expect(page.locator("[data-google-sync]")).toContainText("לא מוגדר בעותק הזה");
    await expect(page.locator("[data-google-sync] button")).toHaveCount(0);
  });
});

test("remembered on this device: a refresh opens, and logging out brings the code back", async ({ page, errors }) => {
  void errors;
  await start(page);
  await page.goto("./");
  await page.getByRole("button", { name: /חברו את ה/ }).first().click();
  const box = page.getByRole("checkbox", { name: /לזכור אותי במכשיר הזה/ });
  await expect(box).not.toBeChecked();
  await box.check();
  await newVault(page);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("havruta.remember.") && localStorage.getItem(k) === "on"))).toBe(true);
  await page.reload();
  await expect(page.locator("select").filter({ has: page.locator("option[value=custom]") })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('input[autocomplete="current-password"]')).toHaveCount(0);
  await page.getByRole("button", { name: "תצוגה, שפה והתנתקות" }).click();
  await page.getByRole("button", { name: "התנתקות", exact: true }).click();
  const code = page.locator('input[autocomplete="current-password"]');
  await expect(code).toBeVisible();
  await page.reload();
  await expect(code).toBeVisible({ timeout: 20_000 });
  await expect(box).toBeChecked();
});

test("installed as an app, pulling down does not reload; in a tab nothing changes", async ({ page, playwright, baseURL }, info) => {
  const pull = (p: Page) => p.evaluate(() => [document.documentElement, document.body].map((e) => getComputedStyle(e).overscrollBehaviorY));
  await start(page);
  await page.goto("./");
  await page.waitForTimeout(3000);
  expect(await pull(page)).toEqual(["auto", "auto"]);
  const app = await playwright.chromium.launchPersistentContext(info.outputPath("profile"), { channel: "chromium", args: [`--app=${baseURL}`], ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) });
  try {
    const win = app.pages().find((p) => p.url().startsWith(baseURL!)) ?? await app.waitForEvent("page");
    await expect.poll(() => win.evaluate(() => matchMedia("(display-mode: standalone)").matches)).toBe(true);
    await expect.poll(() => pull(win), { timeout: 15_000 }).toEqual(["none", "none"]);
  } finally { await app.close(); }
});

test("without the picture a glowing pair stands in", async ({ page }) => {
  await start(page);
  await page.route("**/havruta-mascot-3d*.webp", (r) => r.abort());
  await page.goto("./");
  await expect(page.locator("[data-mascot] [role=img]")).toBeVisible();
});
