/**
 * Session mode from end to end: the real extension in a real browser, against a small stand-in for an old Moodle whose app
 * service is off (every app address shows its "plugin not configured" page) and whose login is on another site.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import * as F from "../tests/fixtures/moodlePages";

const APP = "http://localhost:4180/";
interface Moodle { url: string; idp: string; server: Server; seen: string[]; valid: string; sso: boolean; mobile: 0 | 1 }

/** An old Moodle. `valid` is the only session that counts; `sso`: the university logs the student in without asking. */
async function oldMoodle(): Promise<Moodle> {
  const m = { seen: [] as string[], valid: "", sso: true, mobile: 0 } as unknown as Moodle;
  let n = 0;
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
  const at = Math.floor(Date.now() / 1000) + 3 * 86400;
  const page = (res: ServerResponse, html: string, headers = {}) => { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...headers }); res.end(html.replaceAll(F.SITE, m.url).replaceAll(F.SITE.replace(/\//g, "\\/"), m.url.replace(/\//g, "\\/"))); };
  const to = (res: ServerResponse, url: string, headers = {}) => { res.writeHead(303, { Location: url, ...headers }); res.end(); };
  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const u = new URL(req.url!, m.url), key = /MoodleSession=(\w+)/.exec(req.headers.cookie ?? "")?.[1], user = !!key && key === m.valid;
    if (req.headers.host?.startsWith("idp.test")) { // the university's own login site
      if (m.sso || u.searchParams.has("ok")) return to(res, `${m.url}/auth/saml2/acs.php`);
      return page(res, `<h1>University login</h1><a id="in" href="?ok=1">Log in</a>`);
    }
    m.seen.push(u.pathname + (u.searchParams.get("info") ? `:${u.searchParams.get("info")}` : ""));
    if (u.pathname === "/lib/ajax/service-nologin.php") {
      res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" });
      return res.end(JSON.stringify([{ error: false, data: { wwwroot: m.url, enablewebservices: m.mobile, enablemobilewebservice: m.mobile, typeoflogin: 1, identityproviders: [{ name: "SSO", url: `${m.url}/auth/saml2/login.php` }] } }]));
    }
    if (u.pathname === "/admin/tool/mobile/launch.php" || u.pathname === "/local/mobile/launch.php") return page(res, `<body id="page-admin-tool-mobile-launch"><div class="box errorbox" data-rel="fatalerror"><p class="errormessage">התוסף לא הוגדר או לא זמין</p></div></body>`);
    if (u.pathname === "/login/index.php") return page(res, F.loginPage(`<a href="${m.url}/auth/saml2/login.php">כניסה לסטודנטים</a>`));
    if (u.pathname === "/auth/saml2/login.php") return to(res, `${m.idp}/sso`);
    if (u.pathname === "/auth/saml2/acs.php") { m.valid = `s${++n}`; return to(res, `${m.url}/my/`, { "Set-Cookie": `MoodleSession=${m.valid}; Path=/; HttpOnly` }); }
    if (u.pathname === "/lib/ajax/service.php") {
      let body = ""; for await (const c of req) body += c;
      const fn = JSON.parse(body)[0].methodname as string, json = (o: object) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify([o])); };
      if (!user) return json({ error: true, exception: { errorcode: "servicerequireslogin" } });
      if (u.searchParams.get("sesskey") !== `k${m.valid}`) return json({ error: true, exception: { errorcode: "invalidsesskey" } });
      if (fn === "core_session_touch") return json({ error: false, data: true });
      return json({ error: true, exception: { errorcode: "servicenotavailable" } }); // the pages have to do
    }
    if (!user) return to(res, `${m.url}/auth/saml2/login.php`);
    const mine = (html: string) => page(res, html.replaceAll("Abc123", `k${m.valid}`));
    if (u.pathname === "/my/") return mine(F.home().replace("</body>", `<a href="${F.SITE}/course/view.php?id=99">קורס שעוד לא נפתח</a></body>`));
    if (u.pathname === "/course/view.php" && u.searchParams.get("id") === "99") return mine(F.closedCourse);
    if (u.pathname === "/course/view.php") return mine(u.searchParams.get("id") === "7" ? F.course4 : F.course3);
    if (u.pathname === "/mod/folder/view.php") return mine(F.folder);
    if (u.pathname === "/grade/report/user/index.php") return mine(u.searchParams.get("id") === "7" ? F.grades : "<p></p>");
    if (u.pathname === "/mod/assign/index.php") return mine(u.searchParams.get("id") === "7" ? F.assigns.replace("יום חמישי, 23 נובמבר 2028, 23:59", new Date(at * 1000).toLocaleString("he-IL", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })) : "<p></p>");
    if (u.pathname === "/mod/forum/index.php") return mine(u.searchParams.get("id") === "7" ? F.forums : "<p></p>");
    if (u.pathname === "/mod/forum/view.php") return mine(u.searchParams.get("f") === "21" ? F.discussions : "<p></p>");
    if (u.pathname === "/mod/forum/discuss.php") return mine(F.posts);
    if (u.pathname === "/calendar/view.php") return mine(F.upcoming(at));
    if (u.pathname === "/mod/resource/view.php") return to(res, `${m.url}/pluginfile.php/5/mod_resource/content/1/lecture.pdf`);
    if (u.pathname.startsWith("/pluginfile.php/")) { res.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": pdf.length }); return res.end(pdf); }
    res.writeHead(404); res.end();
  };
  m.server = createServer((q, s) => void handler(q, s));
  await new Promise<void>((ok) => m.server.listen(0, "127.0.0.1", ok));
  const port = (m.server.address() as AddressInfo).port;
  m.url = `http://localhost:${port}`; m.idp = `http://idp.test:${port}`;
  return m;
}

const dirs: string[] = [];
test.afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
async function browser(withExtension: boolean, lang: "he" | "en", size: { width: number; height: number }): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), "havruta-ext-")); dirs.push(dir);
  const ext = resolve("extension");
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: process.env.PW_CHROMIUM ? undefined : "chromium", executablePath: process.env.PW_CHROMIUM, viewport: size, serviceWorkers: withExtension ? "allow" : "block",
    args: ["--headless=new", "--no-proxy-server", "--host-resolver-rules=MAP idp.test 127.0.0.1", ...(withExtension ? [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] : [])],
  });
  if (withExtension && !ctx.serviceWorkers().length) await ctx.waitForEvent("serviceworker");
  const errors: string[] = [], page = await ctx.newPage();
  page.on("console", (e) => { if (e.type() === "error") errors.push(e.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((l) => { localStorage.setItem("havruta.lang", l); sessionStorage.setItem("havruta.tour.seen", "1"); }, lang);
  page.setDefaultTimeout(15_000);
  await page.goto(`${APP}#/connect`);
  // A new device: choose a PIN.
  const pin = page.locator('input[type="password"]').first(), begin = page.getByRole("button", { name: /connect moodle|חברו את ה/i }).first();
  await expect(pin.or(begin).first()).toBeVisible();
  if (!(await pin.isVisible())) await begin.click();
  await pin.fill("test-pin-1"); await page.locator('input[type="password"]').nth(1).fill("test-pin-1");
  await page.locator('input[type="password"]').nth(1).press("Enter");
  await expect(page.locator("select").filter({ has: page.locator("option[value=custom]") })).toBeVisible();
  return { ctx, page, errors };
}
const fits = async (page: Page, what: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), what).toBeLessThanOrEqual(0);
const choose = async (page: Page, url: string) => {
  await page.evaluate(() => { location.hash = "#/connect"; });
  await page.locator("select").filter({ has: page.locator("option[value=custom]") }).selectOption("custom");
  await page.locator('input[type="url"]').fill(url);
};
/** The sync that starts by itself on the first visit is over. */
const idle = async (page: Page) => { await page.waitForTimeout(1200); await expect(page.locator("section button").filter({ hasText: /סנכרון|sync/i }).first()).toBeEnabled(); };
const tables = (page: Page) => page.evaluate(async () => {
  const dbs = await indexedDB.databases(), name = dbs.map((d) => d.name!).find((x) => /havruta/i.test(x) && !/demo/i.test(x))!;
  const d = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); });
  const all = (t: string) => new Promise<Record<string, unknown>[]>((ok) => { const r = d.transaction(t).objectStore(t).getAll(); r.onsuccess = () => ok(r.result); });
  const out = { accounts: await all("accounts"), courses: await all("courses"), assignments: await all("assignments"), deadlines: await all("deadlines"), grades: await all("grades"), discussions: await all("discussions"), sections: await all("sections") };
  d.close(); return out;
});

for (const v of [{ lang: "he" as const, size: { width: 1280, height: 900 } }, { lang: "en" as const, size: { width: 375, height: 800 } }]) {
  test(`a Moodle without the app service connects through the extension (${v.lang}, ${v.size.width}px)`, async () => {
    const m = await oldMoodle(), { ctx, page, errors } = await browser(true, v.lang, v.size);
    try {
      await choose(page, m.url);
      const box = page.locator('[data-session-connect="yes"]');
      await expect(box).toBeVisible();
      await expect(page.locator("#link-login")).toHaveCount(0);
      await fits(page, "connect");
      const [consent] = await Promise.all([ctx.waitForEvent("page"), box.getByRole("button").first().click()]);
      await consent.locator("#points li").nth(3).waitFor();
      await expect(consent.locator("#site")).toHaveText(m.url);
      if (process.env.SESSION_SHOTS) { await consent.screenshot({ path: `${process.env.SESSION_SHOTS}/consent-${v.lang}.png` }); await page.screenshot({ path: `${process.env.SESSION_SHOTS}/connect-${v.lang}.png`, fullPage: true }); }
      expect(m.valid, "nothing is read before the approval").toBe("");
      await consent.locator("#allow").click();
      await expect.poll(async () => (await tables(page)).accounts[0]?.lastSyncOk, { timeout: 30_000 }).toBeTruthy();
      const t = await tables(page);
      expect(t.accounts[0]).toMatchObject({ authMode: "extension-session", userId: 42, fullname: "נועה לוי", siteUrl: m.url, tokenRef: "", partial: [] });
      expect(t.courses.map((c) => c.moodleId).sort()).toEqual([11, 7]);
      expect(t.assignments.find((a) => a.cmid === 504)).toMatchObject({ name: "מטלה 1", submissionStatus: "submitted" });
      expect(t.deadlines).toHaveLength(1);
      expect(t.grades.find((g) => g.itemId === 71)).toMatchObject({ raw: 92.5, name: "מטלה 1" });
      expect(t.discussions[0]).toMatchObject({ subject: "המבחן נדחה" });
      expect(String(t.discussions[0].message)).not.toMatch(/steal|javascript:/);
      expect(JSON.stringify(t), "no page key and no session cookie is kept").not.toContain(m.valid + '"');
      expect(ctx.pages().every((p) => !/launch\.php/.test(p.url())), "never left on Moodle's error page").toBe(true);
      expect(ctx.pages().filter((p) => p.url().startsWith(m.url)), "the login tab closes").toHaveLength(0);

      await page.evaluate(() => { location.hash = "#/courses"; });
      await expect(page.locator('[data-session="ok"]').first()).toBeVisible();
      await expect(page.locator("[data-closed-courses]").first()).toBeVisible();
      await expect(page.getByText("קורס שעוד לא נפתח")).toHaveCount(0);
      expect(m.seen.filter((x) => x === "/mod/assign/index.php").length, "nothing more is asked about it").toBeLessThanOrEqual(2);
      await fits(page, "courses");
      if (process.env.SESSION_SHOTS) await page.screenshot({ path: `${process.env.SESSION_SHOTS}/courses-${v.lang}.png` });
      await page.getByText("מבוא לכלכלה 2025").first().click();
      await expect(page.getByText("הרצאה 1").first()).toBeVisible();
      await fits(page, "course");
      // A file through the extension, with the login of the browser.
      const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: new RegExp(`^${v.lang === "he" ? "הורד" : "Download"}.*הרצאה 1`, "i") }).first().click()]);
      expect(file.suggestedFilename()).toBe("הרצאה 1.pdf");
      expect(errors).toEqual([]);

      // The login ends: the next sync renews it behind the scenes, without taking the student anywhere.
      await page.evaluate(() => { location.hash = "#/courses"; });
      await idle(page);
      m.valid = "gone"; const before = m.seen.filter((x) => x === "/auth/saml2/acs.php").length;
      await page.locator("section button").filter({ has: page.locator("svg") }).filter({ hasText: /סנכרון|sync/i }).first().click();
      await expect.poll(() => m.seen.filter((x) => x === "/auth/saml2/acs.php").length).toBe(before + 1);
      await expect(page.locator('[data-session="ok"]').first()).toBeVisible();
      await expect.poll(() => ctx.pages().filter((p) => p.url().startsWith(m.url)).length).toBe(0);
      expect(errors).toEqual([]);
    } finally { await ctx.close(); m.server.close(); }
  });
}

test("when the university asks for a login, its tab comes to the front and Havruta goes on by itself", async () => {
  const m = await oldMoodle(), { ctx, page } = await browser(true, "he", { width: 1280, height: 900 });
  try {
    await choose(page, m.url);
    const [consent] = await Promise.all([ctx.waitForEvent("page"), page.locator('[data-session-connect="yes"]').getByRole("button").first().click()]);
    await consent.locator("#points li").nth(3).waitFor(); await consent.locator("#allow").click();
    await expect.poll(async () => (await tables(page)).accounts[0]?.lastSyncOk, { timeout: 30_000 }).toBeTruthy();
    await page.evaluate(() => { location.hash = "#/courses"; });
    await idle(page);
    m.valid = "gone"; m.sso = false;
    const [tab] = await Promise.all([ctx.waitForEvent("page"), page.locator("section button").filter({ hasText: "סנכרון" }).first().click()]);
    await expect(page.getByText("השלימו התחברות בלשונית שנפתחה").first()).toBeVisible({ timeout: 20_000 });
    expect((await tables(page)).courses).toHaveLength(2);
    await tab.locator("#in").click();
    await expect.poll(() => ctx.pages().includes(tab), { timeout: 15_000 }).toBe(false);
    await expect(page.locator('[data-session="ok"]').first()).toBeVisible();
  } finally { await ctx.close(); m.server.close(); }
});

test("a site that only refuses at its app page is offered the same way in", async () => {
  const m = await oldMoodle(); m.mobile = 1; m.valid = "";
  const { ctx, page } = await browser(true, "he", { width: 1280, height: 900 });
  try {
    await choose(page, m.url);
    // The test site is on this computer, which the extension may already open: straight to Moodle, no question.
    await page.getByRole("button", { name: /האוניברסיטה|אוניברסיטה|המוסד/ }).first().click();
    await expect(page.locator('[data-session-connect="yes"]')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => ctx.pages().filter((p) => p.url().startsWith(m.url)).length).toBe(0);
  } finally { await ctx.close(); m.server.close(); }
});

test("the first try stops halfway (the tab was closed): the way through the extension is offered at once", async () => {
  const m = await oldMoodle(); m.mobile = 1; m.sso = false;
  const { ctx, page, errors } = await browser(true, "he", { width: 1280, height: 900 });
  try {
    await choose(page, m.url);
    const go = page.getByRole("button", { name: /האוניברסיטה|אוניברסיטה|המוסד/ }).first();
    const [tab] = await Promise.all([ctx.waitForEvent("page"), go.click()]);
    await tab.waitForLoadState();
    await tab.goto(`${m.url}/auth/saml2/login.php`); // the university's login page
    await tab.close();
    const box = page.locator('[data-session-connect="yes"]');
    await expect(box).toBeInViewport();
    await expect(box).toContainText("לא הושלמה");
    await expect(go, "the usual way can still be tried again").toBeVisible();
    await fits(page, "after a try that stopped");
    if (process.env.SESSION_SHOTS) await page.screenshot({ path: `${process.env.SESSION_SHOTS}/tried.png` });
    m.sso = true;
    const [consent] = await Promise.all([ctx.waitForEvent("page"), box.getByRole("button").first().click()]);
    await consent.locator("#allow").click();
    await expect.poll(async () => (await tables(page)).accounts[0]?.lastSyncOk, { timeout: 30_000 }).toBeTruthy();
    expect(errors).toEqual([]);
  } finally { await ctx.close(); m.server.close(); }
});

for (const lang of ["he", "en"] as const) test(`without the extension: an explanation, the extension, or going on without Moodle (${lang})`, async () => {
  const m = await oldMoodle(), { ctx, page, errors } = await browser(false, lang, { width: 360, height: 760 });
  try {
    await choose(page, m.url);
    const box = page.locator('[data-session-connect="no"]');
    await expect(box).toBeVisible();
    await expect(page.locator("#link-login")).toHaveCount(0);
    await expect(box.locator('a[href^="https://chromewebstore.google.com/"]')).toBeVisible();
    await expect(box).not.toContainText("0.9.0"); // the store has it: nothing to warn about
    await box.locator("summary").click();
    await expect(box.locator('a[download]').first()).toBeVisible();
    await fits(page, "connect without the extension");
    if (process.env.SESSION_SHOTS) await page.screenshot({ path: `${process.env.SESSION_SHOTS}/noext-${lang}.png`, fullPage: true });
    await box.getByRole("button").last().click();
    await expect(page).toHaveURL(/#\/courses/);
    expect(ctx.pages().every((p) => !p.url().startsWith(m.url))).toBe(true);
    expect(errors).toEqual([]);
  } finally { await ctx.close(); m.server.close(); }
});
