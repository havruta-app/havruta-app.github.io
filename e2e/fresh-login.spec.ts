/** A Moodle like Haifa's: it gives the app key only right after a login. The real extension renews the login by itself. */
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import * as F from "../tests/fixtures/moodlePages";

/** `strict`: like Haifa, an error page also for someone who is not logged in. `wants`: the login page returns where it was asked to; `again`: it logs in again also a student who is logged in; `never`: no key at all. */
const CASES: Record<string, { wants: boolean; again: boolean; never: boolean; signedIn: boolean; outs: number; strict?: boolean }> = {
  "the university's login is enough": { wants: true, again: true, never: false, signedIn: true, outs: 0 },
  "only a logout helps, and the launch cookie brings the student back": { wants: false, again: false, never: false, signedIn: true, outs: 1 },
  "not logged in yet": { wants: false, again: false, never: false, signedIn: false, outs: 0 },
  "not logged in, and an error page instead of the login": { wants: true, again: true, never: false, signedIn: false, outs: 0, strict: true },
  "the same, and the login forgets where to return": { wants: false, again: true, never: false, signedIn: false, outs: 0, strict: true },
  "logged in, only a logout helps, and an error page after it": { wants: true, again: false, never: false, signedIn: true, outs: 1, strict: true },
  "a site that never gives a key ends with the other ways to connect": { wants: true, again: true, never: true, signedIn: true, outs: 1 },
};
for (const [name, c] of Object.entries(CASES)) test(`key only after a fresh login: ${name}`, async () => {
  test.setTimeout(60_000);
  const m = { url: "", idp: "", n: 0, session: "", fresh: false, outs: 0, launches: 0 };
  const token = createHash("md5").update("t").digest("hex");
  const server = createServer((req, res) => void (async () => {
    const u = new URL(req.url!, m.url), jar = req.headers.cookie ?? "", user = !!m.session && jar.includes(`MoodleSession=${m.session}`);
    const cookie = (n: string) => decodeURIComponent(new RegExp(`${n}=([^;]+)`).exec(jar)?.[1] ?? "");
    const to = (url: string, set: string[] = []) => { res.writeHead(303, { Location: url, ...(set.length ? { "Set-Cookie": set } : {}) }); res.end(); };
    const html = (s: string, code = 200) => { res.writeHead(code, { "Content-Type": "text/html; charset=utf-8" }); res.end(s.replaceAll(F.SITE, m.url)); };
    const json = (o: unknown) => { res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }); res.end(JSON.stringify(o)); };
    if (req.headers.host?.startsWith("idp.test")) return to(`${m.url}/auth/saml2/acs.php`);
    if (u.pathname === "/lib/ajax/service-nologin.php") return json([{ error: false, data: { wwwroot: m.url, enablewebservices: 1, enablemobilewebservice: 1, typeoflogin: 2, identityproviders: [] } }]);
    if (u.pathname === "/webservice/rest/server.php") {
      let body = ""; for await (const x of req) body += x;
      const p = new URLSearchParams(body), fn = p.get("wsfunction");
      if (p.get("wstoken") !== token) return json({ exception: "x", errorcode: "invalidtoken", message: "Invalid token" });
      if (fn === "core_webservice_get_site_info") return json({ userid: 42, fullname: "נועה לוי", sitename: "M", lang: "he", siteurl: m.url, functions: [] });
      if (fn === "core_enrol_get_users_courses") return json([{ id: 7, shortname: "1", fullname: "מבוא לכלכלה", startdate: Math.floor(Date.now() / 1000) - 86400 }]);
      return json(fn === "mod_assign_get_assignments" ? { courses: [] } : fn === "core_calendar_get_action_events_by_timesort" ? { events: [] } : fn === "gradereport_user_get_grade_items" ? { usergrades: [] } : []);
    }
    if (u.pathname === "/start") { m.session = `s${++m.n}`; return to(`${m.url}/my/`, [`MoodleSession=${m.session}; Path=/`]); }
    if (u.pathname === "/login/logout.php") { if (u.searchParams.get("sesskey")) { m.session = ""; m.outs++; } return to(`${m.url}/login/index.php`); }
    if (u.pathname === "/login/index.php") return html(F.loginPage(`<a href="${m.url}/auth/saml2/login.php">SSO</a>`));
    if (u.pathname === "/auth/saml2/login.php") return user && !c.again ? to(`${m.url}/my/`) : to(`${m.idp}/sso`, [`wants=${encodeURIComponent((c.wants && u.searchParams.get("wants")) || "")}; Path=/`]);
    if (u.pathname === "/auth/saml2/acs.php") {
      m.session = `s${++m.n}`; m.fresh = true;
      return to(cookie("wants") || cookie("tool_mobile_launch") || `${m.url}/my/`, [`MoodleSession=${m.session}; Path=/`, "wants=; Path=/; Max-Age=0"]);
    }
    if (u.pathname === "/admin/tool/mobile/launch.php") {
      m.launches++;
      const keep = `tool_mobile_launch=${encodeURIComponent(m.url + req.url)}; Path=/`;
      if (!user && !c.strict) return to(`${m.url}/auth/saml2/login.php`, [keep]);
      if (!m.fresh || c.never) { m.fresh = false; res.setHeader("Set-Cookie", keep); return html(`<html><body id="page-admin-tool-mobile-launch">${user ? `<a href="${m.url}/login/logout.php?sesskey=Ab12">התנתקות</a>` : ""}<div class="errorbox" data-rel="fatalerror"><p class="errormessage">התוסף לא הוגדר או לא זמין</p></div></body></html>`, 404); }
      const sign = createHash("md5").update(m.url + u.searchParams.get("passport")).digest("hex");
      return to(`moodlemobile://token=${Buffer.from(`${sign}:::${token}`).toString("base64")}`);
    }
    if (!user) return to(`${m.url}/auth/saml2/login.php`);
    if (u.pathname === "/my/") { m.fresh = false; return html(F.home()); }
    res.writeHead(404); res.end();
  })());
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as AddressInfo).port; m.url = `http://localhost:${port}`; m.idp = `http://idp.test:${port}`;
  const dir = mkdtempSync(join(tmpdir(), "havruta-fresh-")), ext = resolve("extension");
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: process.env.PW_CHROMIUM ? undefined : "chromium", executablePath: process.env.PW_CHROMIUM, viewport: { width: 1280, height: 900 },
    args: ["--headless=new", "--no-proxy-server", "--host-resolver-rules=MAP idp.test 127.0.0.1", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    if (!ctx.serviceWorkers().length) await ctx.waitForEvent("serviceworker");
    const page = await ctx.newPage();
    page.setDefaultTimeout(15_000);
    if (c.signedIn) await page.goto(`${m.url}/start`);
    await page.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); });
    await page.goto("http://localhost:4180/#/connect");
    const pin = page.locator('input[type="password"]').first(), begin = page.getByRole("button", { name: /חברו את ה/ }).first();
    await expect(pin.or(begin).first()).toBeVisible();
    if (!(await pin.isVisible())) await begin.click();
    await pin.fill("test-pin-1"); await page.locator('input[type="password"]').nth(1).fill("test-pin-1"); await page.locator('input[type="password"]').nth(1).press("Enter");
    await page.locator("select").filter({ has: page.locator("option[value=custom]") }).selectOption("custom");
    await page.locator('input[type="url"]').fill(m.url);
    await page.locator("[data-ext-ready] button").first().click();
    if (c.never) {
      await expect(page.locator("[data-ext-ready]")).toHaveCount(0, { timeout: 25_000 }); // the other ways take its place
      expect(m.launches).toBeLessThan(5);
    } else await expect(page.getByText("מבוא לכלכלה").first()).toBeVisible({ timeout: 25_000 });
    expect(m.outs).toBe(c.outs);
    await expect.poll(() => ctx.pages().filter((p) => p.url().startsWith(m.url)).length).toBe(0); // its tab is closed
  } finally { await ctx.close(); server.close(); rmSync(dir, { recursive: true, force: true }); }
});
