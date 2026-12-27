/** One file from the course materials: on a Moodle whose files no other page may read, and in the demo. */
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { demoTable, enterDemo, expect, expectNoOverflow, go, prepare, settle, test } from "./fixtures";

const SITE = "https://moodle.example.org", NAME = "הרצאה 1 - מבוא.pdf", PDF = "%PDF-1.4 real bytes";
/** The web service works; the files say nothing about other sites, so the browser refuses to hand them to the page. */
async function moodle(page: Page, files: "blocked" | "gone") {
  const headers = { "access-control-allow-origin": "*" };
  await page.context().route(`${SITE}/**`, async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.includes("pluginfile.php")) return files === "gone" ? r.fulfill({ json: { error: "x", errorcode: "filenotfound" }, headers })
      : r.fulfill({ body: PDF, headers: { "access-control-allow-origin": "https://elsewhere.example", "content-type": "application/pdf", ...(u.searchParams.get("forcedownload") === "1" ? { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(NAME)}` } : {}) } });
    if (u.pathname.endsWith("service-nologin.php")) return r.fulfill({ json: [{ error: false, data: { wwwroot: SITE, httpswwwroot: SITE, sitename: "Moodle", enablewebservices: 1, enablemobilewebservice: 1, typeoflogin: 2, launchurl: `${SITE}/admin/tool/mobile/launch.php` } }], headers });
    if (!u.pathname.endsWith("server.php")) return r.fulfill({ status: 404, body: "", headers });
    const A: Record<string, unknown> = {
      core_webservice_get_site_info: { userid: 1, fullname: "Student", sitename: "Moodle", lang: "he", siteurl: SITE, functions: [] },
      core_enrol_get_users_courses: [{ id: 5, shortname: "CS1", fullname: "Intro CS" }], core_calendar_get_action_events_by_timesort: { events: [] }, mod_assign_get_assignments: { courses: [] },
      core_course_get_contents: [{ id: 1, name: "Week 1", summary: "", modules: [{ id: 5, name: "Slides", modname: "resource", contents: [{ type: "file", filename: NAME, filesize: PDF.length, fileurl: `${SITE}/webservice/pluginfile.php/9/mod_resource/content/1/${encodeURIComponent(NAME)}?forcedownload=1` }] }] }],
    };
    return r.fulfill({ json: A[new URLSearchParams(r.request().postData() ?? "").get("wsfunction")!] ?? { exception: "x", errorcode: "accessexception", message: "Access control exception" }, headers });
  });
}
async function connect(page: Page) {
  await prepare(page, { lang: "en" }); await page.goto("./#/connect");
  const pin = page.getByLabel("PIN or passphrase (6+ characters)"), begin = page.getByRole("button", { name: /connect moodle/i }).first();
  await pin.or(begin).first().waitFor(); if (!(await pin.isVisible())) await begin.click();
  await pin.fill("test-pin-1"); await page.getByLabel("Confirm PIN").fill("test-pin-1"); await page.getByRole("button", { name: "Create vault" }).click();
  await expect(pin).toBeHidden({ timeout: 20_000 }); await settle(page);
  if (!page.url().endsWith("#/connect")) await go(page, "#/connect");
  await page.locator("select").filter({ hasText: "Other Moodle site" }).selectOption({ label: "Other Moodle site…" });
  await page.getByLabel(/^Moodle site address/).fill(SITE);
  if (await page.locator("[data-connect-other][aria-expanded=false]").count()) await page.locator("[data-connect-other]").click();
  await page.getByRole("tab", { name: "Paste a token" }).or(page.getByRole("button", { name: "Paste a token" })).first().click();
  await page.getByLabel(/^Moodle web-service token/).fill("0123456789abcdef0123456789abcdef");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Intro CS").first()).toBeVisible({ timeout: 20_000 });
  const id = await page.evaluate(() => new Promise<string>((ok) => { const o = indexedDB.open("havruta"); o.onsuccess = () => { const q = o.result.transaction("courses").objectStore("courses").getAll(); q.onsuccess = () => ok(q.result[0].id); }; }));
  await go(page, `#/course/${encodeURIComponent(id)}?tab=materials`);
  return page.locator('[data-mod="5"]').getByRole("button", { name: `Download file: ${NAME}` });
}

test("the site blocks reading files: the extension brings it, with a spinner, and it keeps its name", async ({ page }) => {
  await page.addInitScript((pdf) => { // what the installed extension answers
    addEventListener("DOMContentLoaded", () => { document.documentElement.dataset.havrutaExtension = "0.12.1"; });
    addEventListener("message", (e) => {
      if (e.data?.type !== "havruta:fetch-file") return;
      (window as unknown as { asked: string }).asked = e.data.url;
      const send = (m: object) => postMessage({ type: "havruta:file-part", requestId: e.data.requestId, ...m }, location.origin);
      setTimeout(() => { send({ head: { type: "application/pdf", size: pdf.length } }); send({ chunk: btoa(pdf) }); send({ done: true }); }, 700);
    });
  }, PDF);
  await moodle(page, "blocked");
  const button = await connect(page); await expect(button).toBeVisible();
  const got = page.waitForEvent("download"); await button.click();
  await expect(page.locator('[data-mod="5"] button[aria-busy=true]')).toBeVisible();
  const d = await got; expect(d.suggestedFilename()).toBe(NAME); expect(readFileSync(await d.path(), "utf8")).toBe(PDF);
  await expect(button).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { asked: string }).asked)).toContain(`${SITE}/webservice/pluginfile.php/9/`);
});
test("no extension either: the browser downloads it from Moodle itself", async ({ page, context }) => {
  await moodle(page, "blocked");
  const button = await connect(page), got = new Promise<string>((ok) => { const see = (p: Page) => p.on("download", (d) => ok(d.suggestedFilename())); see(page); context.on("page", see); });
  await button.click(); expect(await got).toBe(NAME);
});
test("a file that is gone says so", async ({ page }) => {
  await moodle(page, "gone"); const button = await connect(page); await button.click();
  await expect(page.getByRole("status").filter({ hasText: /no longer|not there|gone|exist/i })).toBeVisible();
});
for (const [w, h, lang] of [[375, 812, "he"], [1440, 900, "en"]] as const) test(`the demo saves a file too, ${w}`, async ({ page, errors }) => {
  await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark: w > 1000 });
  const course = (await demoTable<{ id: string; courseCode?: string }>(page, "courses")).find((c) => c.courseCode === "02340218")!;
  await go(page, `#/course/${encodeURIComponent(course.id)}?tab=materials`);
  const button = page.getByRole("button", { name: lang === "he" ? /^הורדת הקובץ: / : /^Download file: / }).first(), name = (await button.getAttribute("aria-label"))!.replace(/^[^:]+: /, "");
  const got = page.waitForEvent("download"); await button.click(); expect((await got).suggestedFilename()).toBe(name);
  await expectNoOverflow(page, "materials"); expect(errors).toEqual([]);
});
