/** One student alone: the card after the first sync, a search without an AI key, and screens that work before anyone else is here. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { enterDemo, expect, expectNoOverflow, go, prepare, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const SHOTS = process.env.SOLO_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

/** A small normal Moodle: two courses, one deadline, sign in with a user name. */
async function moodle() {
  const now = Math.floor(Date.now() / 1000), m = { url: "", stop: () => {} };
  const course = (id: number, fullname: string) => ({ id, shortname: `c${id}`, fullname, startdate: now - 30 * 86400 });
  const due = now + 3 * 86400;
  const server = createServer((req, res) => void (async () => {
    const u = new URL(req.url!, m.url);
    const json = (o: unknown) => { res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }); res.end(JSON.stringify(o)); };
    if (u.pathname === "/lib/ajax/service-nologin.php") return json([{ error: false, data: { wwwroot: m.url, enablewebservices: 1, enablemobilewebservice: 1, typeoflogin: 1, identityproviders: [] } }]);
    if (u.pathname === "/login/token.php") return json({ token: "0123456789abcdef0123456789abcdef" });
    if (u.pathname === "/webservice/rest/server.php") {
      let body = ""; for await (const c of req) body += c;
      const fn = new URLSearchParams(body).get("wsfunction");
      if (fn === "core_webservice_get_site_info") return json({ userid: 42, fullname: "נועה לוי", sitename: "M", lang: "he", siteurl: m.url, functions: [] });
      if (fn === "core_enrol_get_users_courses") return json([course(7, "מבוא לכלכלה"), course(8, "סטטיסטיקה")]);
      if (fn === "mod_assign_get_assignments") return json({ courses: [{ id: 7, assignments: [{ id: 70, cmid: 700, course: 7, name: "תרגיל 3", duedate: due, intro: "" }] }] });
      if (fn === "core_calendar_get_action_events_by_timesort") return json({ events: [{ id: 1, name: "תרגיל 3", activityname: "תרגיל 3", timesort: due, modulename: "assign", instance: 700, course: course(7, "מבוא לכלכלה"), url: `${m.url}/mod/assign/view.php?id=700` }] });
      return json(fn === "gradereport_user_get_grade_items" ? { usergrades: [] } : []);
    }
    res.writeHead(404, { "Access-Control-Allow-Origin": "*" }); res.end();
  })());
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  m.url = `http://localhost:${(server.address() as AddressInfo).port}`; m.stop = () => server.close();
  return m;
}
async function connect(page: Page, url: string) {
  await page.goto("./#/connect");
  const pin = page.locator('input[type="password"]'), begin = page.getByRole("button", { name: /חברו את ה|Connect Moodle/ }).first();
  await expect(pin.first().or(begin).first()).toBeVisible();
  if (!(await pin.first().isVisible())) await begin.click();
  await pin.first().fill("test-pin-1"); await pin.nth(1).fill("test-pin-1"); await pin.nth(1).press("Enter");
  await page.locator("select").filter({ has: page.locator("option[value=custom]") }).selectOption("custom");
  await page.locator('input[type="url"]').fill(url);
  await page.getByRole("button", { name: /חיבור בלי תוסף|without the extension|without extension/i }).click();
  await page.getByRole("tab", { name: /שם משתמש וסיסמה|Username & password/ }).click();
  const user = page.locator('input[autocomplete="username"]');
  await expect(user).toBeVisible({ timeout: 15_000 });
  await user.fill("noa"); await page.locator('input[autocomplete="current-password"]').fill("pw"); await page.locator('input[autocomplete="current-password"]').press("Enter");
}

for (const [name, size, dark, lang] of [["phone", { width: 375, height: 812 }, false, "he"], ["desktop", { width: 1440, height: 900 }, true, "en"]] as const) {
  test(`the first sync ends with a card, once; the course and the search work alone: ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const m = await moodle();
    try {
      await page.setViewportSize(size); await prepare(page, { lang, dark });
      await connect(page, m.url);
      await expect.poll(() => page.evaluate(() => location.hash), { timeout: 30_000 }).not.toContain("connect").catch(() => {});
      await page.evaluate(() => { location.hash = "#/"; });
      const card = page.locator("[data-first-sync]");
      await expect(card).toBeVisible({ timeout: 20_000 });
      await expect(card.locator('[data-stat="courses"]')).toContainText("2");
      await expect(card.locator('[data-stat="due"]')).toContainText("תרגיל 3");
      await expect(card.locator('[data-stat="average"]')).toHaveCount(0); // no grades yet: nothing is said about them
      await settle(page, 900); await expectNoOverflow(page, "home with the card"); await shot(page, `first-${name}`);
      await card.locator("button").nth(1).click(); await expect(page.getByRole("dialog")).toBeVisible(); await page.keyboard.press("Escape");
      await card.locator("button").first().click(); await expect(card).toHaveCount(0);
      await page.reload();
      await page.locator('input[type="password"]').first().fill("test-pin-1"); await page.keyboard.press("Enter");
      await expect(page.locator("[data-settled]")).toBeVisible({ timeout: 20_000 }); await expect(card).toHaveCount(0);

      // The course opens on its materials, also after a visit to its feed.
      const id = await page.evaluate(async () => { const name = (await indexedDB.databases()).map((d) => d.name!).find((x) => /havruta/i.test(x) && !/demo/i.test(x))!; const d = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); }); return new Promise<string>((ok) => { const r = d.transaction("courses").objectStore("courses").getAllKeys(); r.onsuccess = () => { d.close(); ok(String(r.result[0])); }; }); });
      const at = `#/course/${encodeURIComponent(id)}`;
      await go(page, `${at}?tab=feed`);
      const solo = page.locator("[data-solo]"); await expect(solo).toBeVisible();
      await expect(solo.locator("a.bg-brand-700")).toHaveAttribute("href", /tab=notes&sheet=1/);
      await expectNoOverflow(page, "empty feed"); await solo.scrollIntoViewIfNeeded(); await shot(page, `feed-${name}`);
      await solo.locator('a[href*="pack=1"]').click(); await expect(page.getByRole("dialog")).toBeVisible(); await page.keyboard.press("Escape");
      await go(page, "#/"); await go(page, at);
      await expect(solo).toHaveCount(0);
      await go(page, `${at}?tab=exams`); await expect(solo).toBeVisible(); await shot(page, `exams-${name}`);
      await go(page, "#/groups"); await expect(solo).toBeVisible(); await expectNoOverflow(page, "no groups"); await shot(page, `groups-${name}`);

      // No key: a search is the screen, and it finds what the student wrote.
      await go(page, `${at}?tab=ai`);
      const find = page.locator("[data-local-search]"); await expect(find).toBeVisible();
      await expect(page.locator("[data-chat] textarea")).toHaveCount(0);
      await expect(page.locator("[data-ai-setup] ul")).toBeHidden();
      await expectNoOverflow(page, "search without a key"); await shot(page, `search-${name}`);
      // The other way without a key. This course has nothing to read yet, and it says so.
      const hand = page.locator("[data-hand-off]");
      await hand.getByRole("button", { name: /סכם לי|Summarise/ }).click();
      await expect(hand).toContainText(/אין כאן עדיין חומר|nothing to read here yet/);
      await find.locator('input[type="search"]').fill("תרגיל 3"); await page.keyboard.press("Enter");
      await expect(page.locator("[data-answer]")).toContainText("תרגיל 3", { timeout: 15_000 });
      await expect(page.locator("[data-chat] textarea")).toBeVisible();
    } finally { m.stop(); }
  });
}

for (const [name, size] of [["phone", { width: 375, height: 812 }], ["desktop", { width: 1440, height: 900 }]] as const) {
  test(`the home screen appears whole: ${name}`, async ({ page, errors }) => {
    void errors;
    await page.setViewportSize(size); await prepare(page);
    await page.addInitScript(() => { const w = window as unknown as { __cls: number }; w.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); });
    await page.goto("./?demo=student");
    await expect(page.locator("[data-settled]")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.02); // on some days the greeting is long and takes a second line on a phone (0.016)
    await expect(page.locator("[data-first-sync]")).toHaveCount(0); // never in the demo
  });
}

test("the demo's own feed keeps its posts", async ({ page }) => { await enterDemo(page); await expect(page.locator("[data-solo]")).toHaveCount(0); });

test("phone menu: four in a row, with a heading for the study tools", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); });
  await page.goto("./?demo=student");
  await page.getByRole("button", { name: "עוד", exact: true }).click();
  const tools = page.getByRole("dialog").getByRole("group", { name: "כלי לימוד" });
  await expect(tools.getByText("כלי לימוד")).toBeVisible();
  const tops = await tools.getByRole("link").evaluateAll((l) => l.map((x) => Math.round(x.getBoundingClientRect().top)));
  expect(tops).toHaveLength(4);
  expect(new Set(tops).size).toBe(1);
});
