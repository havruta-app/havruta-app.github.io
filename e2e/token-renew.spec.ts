/** A normal Moodle whose token ends: the real extension takes the next one and the student sees nothing of it. */
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import * as F from "../tests/fixtures/moodlePages";

test("an ended Moodle token is renewed by itself", async () => {
  test.setTimeout(90_000);
  // `sso`: the university logs the student in without asking. An ended token gets only the plain refusal, as on real sites.
  const m = { url: "", idp: "", token: "", n: 0, session: "", sso: true, rest: 0 };
  const server = createServer((req, res) => void (async () => {
    const u = new URL(req.url!, m.url), user = !!m.session && (req.headers.cookie ?? "").includes(`MoodleSession=${m.session}`);
    const to = (url: string, h = {}) => { res.writeHead(303, { Location: url, ...h }); res.end(); };
    const html = (s: string) => { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(s.replaceAll(F.SITE, m.url)); };
    const json = (o: unknown) => { res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }); res.end(JSON.stringify(o)); };
    if (req.headers.host?.startsWith("idp.test")) return m.sso ? to(`${m.url}/auth/saml2/acs.php`) : html("<h1>University login</h1>");
    if (u.pathname === "/lib/ajax/service-nologin.php") return json([{ error: false, data: { wwwroot: m.url, enablewebservices: 1, enablemobilewebservice: 1, typeoflogin: 2, identityproviders: [] } }]);
    if (u.pathname === "/auth/saml2/login.php") return to(`${m.idp}/sso`);
    if (u.pathname === "/auth/saml2/acs.php") { m.session = `s${++m.n}`; const back = /want=([^;]+)/.exec(req.headers.cookie ?? "")?.[1]; return to(back ? `${m.url}${decodeURIComponent(back)}` : `${m.url}/my/`, { "Set-Cookie": [`MoodleSession=${m.session}; Path=/; HttpOnly`, "want=; Path=/; Max-Age=0"] }); }
    if (u.pathname === "/webservice/rest/server.php") {
      let body = ""; for await (const c of req) body += c;
      const p = new URLSearchParams(body), fn = p.get("wsfunction"); m.rest++;
      if (p.get("wstoken") !== m.token) return json({ exception: "webservice_access_exception", errorcode: "accessexception", message: "Access control exception" });
      if (fn === "core_webservice_get_site_info") return json({ userid: 42, fullname: "נועה לוי", sitename: "M", lang: "he", siteurl: m.url, functions: [] });
      if (fn === "core_enrol_get_users_courses") return json([{ id: 7, shortname: "1", fullname: "מבוא לכלכלה", startdate: Math.floor(Date.now() / 1000) - 86400 }]);
      return json(fn === "mod_assign_get_assignments" ? { courses: [] } : fn === "core_calendar_get_action_events_by_timesort" ? { events: [] } : fn === "gradereport_user_get_grade_items" ? { usergrades: [] } : []);
    }
    if (u.pathname === "/login/index.php") return html(F.loginPage(`<a href="${m.url}/auth/saml2/login.php">SSO</a>`));
    if (u.pathname === "/lib/ajax/service.php") return json([user ? { error: false, data: true } : { error: true, exception: { errorcode: "servicerequireslogin" } }]);
    if (!user) return to(`${m.url}/auth/saml2/login.php`, { "Set-Cookie": `want=${encodeURIComponent(u.pathname + u.search)}; Path=/` });
    if (u.pathname === "/admin/tool/mobile/launch.php") {
      m.token ||= createHash("md5").update(`t${++m.n}`).digest("hex"); // Moodle gives the same token until it ends
      const sign = createHash("md5").update(m.url + u.searchParams.get("passport")).digest("hex");
      return to(`moodlemobile://token=${Buffer.from(`${sign}:::${m.token}`).toString("base64")}`);
    }
    if (u.pathname === "/my/") return html(F.home());
    res.writeHead(404); res.end();
  })());
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as AddressInfo).port; m.url = `http://localhost:${port}`; m.idp = `http://idp.test:${port}`;
  const dir = mkdtempSync(join(tmpdir(), "havruta-renew-")), ext = resolve("extension");
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: process.env.PW_CHROMIUM ? undefined : "chromium", executablePath: process.env.PW_CHROMIUM, viewport: { width: 1280, height: 900 },
    args: ["--headless=new", "--no-proxy-server", "--host-resolver-rules=MAP idp.test 127.0.0.1", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    if (!ctx.serviceWorkers().length) await ctx.waitForEvent("serviceworker");
    const page = await ctx.newPage();
    page.setDefaultTimeout(15_000);
    await page.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); });
    await page.goto("http://localhost:4180/#/connect");
    const pin = page.locator('input[type="password"]').first(), begin = page.getByRole("button", { name: /מתחילים|התחל/ }).first();
    await expect(pin.or(begin).first()).toBeVisible();
    if (!(await pin.isVisible())) await begin.click();
    await pin.fill("test-pin-1"); await page.locator('input[type="password"]').nth(1).fill("test-pin-1"); await page.locator('input[type="password"]').nth(1).press("Enter");
    await page.locator("select").filter({ has: page.locator("option[value=custom]") }).selectOption("custom");
    await page.locator('input[type="url"]').fill(m.url);
    await page.getByRole("button", { name: /האוניברסיטה|אוניברסיטה|המוסד/ }).first().click();
    const account = () => page.evaluate(async () => {
      const name = (await indexedDB.databases()).map((d) => d.name!).find((x) => /havruta/i.test(x) && !/demo/i.test(x))!;
      const d = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); });
      const a = await new Promise<{ lastSyncOk?: number; status?: string }[]>((ok) => { const r = d.transaction("accounts").objectStore("accounts").getAll(); r.onsuccess = () => ok(r.result); });
      d.close(); return a[0];
    });
    await expect.poll(async () => (await account())?.lastSyncOk ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
    await page.evaluate(() => { location.hash = "#/courses"; });
    const sync = page.locator("section button").filter({ hasText: "סנכרון" }).first(), tabs = () => ctx.pages().filter((p) => p.url().startsWith(m.url) || p.url().includes("idp.test")).length;
    const again = async () => { const was = (await account()).lastSyncOk!; await page.waitForTimeout(1200); await expect(sync).toBeEnabled(); await sync.click(); await expect.poll(async () => (await account()).lastSyncOk!, { timeout: 30_000 }).toBeGreaterThan(was); };

    // The token ends while the browser is still logged in: nothing opens at all.
    let opened = 0; ctx.on("page", () => { opened++; });
    let old = m.token; m.token = ""; await again();
    expect(m.token).not.toBe(old); expect(opened).toBe(0);
    await expect(page.getByRole("alert")).toHaveCount(0);

    // The login ended too: the university renews it in a background tab that closes.
    old = m.token; m.token = ""; m.session = ""; await again();
    expect(m.token).not.toBe(old); await expect.poll(tabs).toBe(0);
    await expect(page.getByRole("alert")).toHaveCount(0);

    // The university wants the student (a new password, say): only then the reconnect card, and Havruta stays in front.
    m.token = ""; m.session = ""; m.sso = false;
    await page.waitForTimeout(1200); await expect(sync).toBeEnabled(); await sync.click();
    await expect(page.getByRole("alert").filter({ hasText: "פג" }).first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(tabs).toBe(0);
    expect((await account()).status).toBe("expired");
  } finally { await ctx.close(); server.close(); rmSync(dir, { recursive: true, force: true }); }
});
