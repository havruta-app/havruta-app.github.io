import { enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";

const ok = async (page: import("@playwright/test").Page, what: string) => {
  await expect(page.locator("main"), what).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /נתקע|השתבש|crash|went wrong/i }), what).toHaveCount(0);
};

test("broken and unknown addresses never crash the app", async ({ page, errors }) => {
  await enterDemo(page);
  for (const h of ["#/course/%zz", "#/course/nope?tab=zzz", "#/course/%E0%A4%A", "#/groups/none?tab=board", "#/calendar?view=banana", "#/schedule?plan=@@@", "#/schedule?plan=eyJ4Ijox", "#/focus?preset=NaN", "#/nowhere/at/all", "#/course/", "#/__proto__", "#/course/constructor", "#/mail?m=%00"]) {
    await go(page, h); await ok(page, h);
  }
  for (const h of ["#/s/u/zAAAA", "#/s/u/jnotjson", "#/s/x", "#/s"]) { await page.evaluate((x) => { location.hash = x; }, h); await settle(page, 300); await expect(page.locator("#root")).not.toBeEmpty(); }
  await go(page, "#/"); await ok(page, "home");
  expect(errors).toEqual([]);
});

for (const set of [["null", "{}"], ["{broken", "[1,null]"], ["\"x\"", "9"]]) test(`junk in the browser's storage is ignored: ${set.join(" ")}`, async ({ page, errors }) => {
  await enterDemo(page);
  for (const junk of set) {
    await page.evaluate((j) => {
      for (const st of [localStorage, sessionStorage]) for (const k of Object.keys(st)) if (/^havruta\./.test(k) && !/demo|lang|tour|vault/i.test(k)) st.setItem(k, j);
      for (const k of ["havruta.sheet", "havruta.palette.recent", "havruta.dismissedAnnouncementIds", "havruta.settings.open", "havruta.recOpen", "havruta.focusRun"]) localStorage.setItem(k, j);
      sessionStorage.setItem("havruta.scroll", j);
    }, junk);
    await page.reload(); await settle(page, 500);
    for (const r of ["#/", "#/settings", "#/recordings", "#/focus", "#/grades"]) { await go(page, r); await ok(page, `${junk} ${r}`); }
  }
  expect(errors).toEqual([]);
});

test("a browser that refuses to save settings still works", async ({ page, errors }) => {
  await enterDemo(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  for (const r of ["#/courses", "#/recordings", "#/grades", "#/schedule", "#/calendar", "#/settings", "#/notebooks", "#/cards"]) { await page.evaluate((h) => { location.hash = h; }, r); await settle(page, 300); await ok(page, r); }
  expect(errors).toEqual([]);
});

for (const preset of ["empty", "stress"] as const) test(`demo ${preset}: every main screen on a phone`, async ({ page, errors }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page, {}, preset);
  for (const r of ["#/", "#/courses", "#/calendar", "#/calendar?view=month", "#/grades", "#/groups", "#/recordings", "#/notebooks", "#/cards", "#/focus", "#/mail", "#/schedule", "#/free", "#/degree", "#/hours", "#/miluim", "#/settings", "#/connect"]) {
    await go(page, r); await ok(page, r); await expectNoOverflow(page, `${preset} ${r}`);
  }
  expect(errors).toEqual([]);
});
