import { demoTable, enterDemo, expect, go, prepare, test } from "./fixtures";

test("the demo never asks for a password, also after a demo tab was just closed", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  // A closed tab: its session is gone, its demo data is still there.
  await page.evaluate(() => { sessionStorage.clear(); location.hash = "#/"; });
  await page.reload();
  await page.getByRole("button", { name: "נסו בלי להתחבר" }).or(page.getByRole("button", { name: /הדגמה|דמו/ })).first().click();
  await page.waitForFunction(() => sessionStorage.getItem("havruta.demo") === "1");
  await expect(page.locator('main a[href^="#/course/"]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  expect((await demoTable(page, "courses")).length).toBeGreaterThan(3);
});

test("whatever keeps the demo locked, it opens by itself and shows no password", async ({ page }) => {
  // The browser fails to open the demo on the first try.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("havruta.demo") !== "1") return;
    const real = crypto.subtle.importKey.bind(crypto.subtle); let n = 0;
    crypto.subtle.importKey = ((...a: Parameters<typeof real>) => (a[0] === "raw" && n++ < 1 ? Promise.reject(new Error("first try")) : real(...a))) as typeof real;
  });
  await prepare(page);
  await page.goto("./");
  await page.getByRole("button", { name: /הדגמה/ }).first().click();
  await expect(page.locator('main a[href^="#/course/"]').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
});

test("a new group lists this semester's courses first, the rest on request", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await page.evaluate(() => new Promise<void>((ok, no) => {
    const q = indexedDB.open("HavrutaDemoDB");
    q.onerror = () => no(q.error);
    q.onsuccess = () => {
      const tx = q.result.transaction("courses", "readwrite"), st = tx.objectStore("courses"), all = st.getAll();
      all.onsuccess = () => { st.put({ ...all.result.find((c) => c.role === "student"), semester: "2024b" }); };
      tx.oncomplete = () => { q.result.close(); ok(); };
    };
  }));
  await go(page, "#/groups"); await page.reload();
  await page.getByRole("button", { name: "קבוצה חדשה" }).first().click();
  const pick = page.getByRole("dialog").locator("select").first();
  await expect(pick.locator('option[value="__more"]')).toHaveCount(1);
  const few = await pick.locator("option").count();
  await pick.selectOption("__more");
  await expect(pick.locator("optgroup")).toHaveCount(2);
  expect(await pick.locator("option").count()).toBeGreaterThanOrEqual(few);
  await pick.selectOption({ index: 1 });
  await expect(pick).not.toHaveValue("");
});
