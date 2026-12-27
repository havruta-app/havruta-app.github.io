/** Places outside the universities we know well: an address that doesn't answer, and grades that students add themselves. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";

test("an unconfirmed Moodle address that doesn't answer says so, and one that does stays quiet", async ({ page, errors }) => {
  let up = false;
  await page.route(/^https:\/\//, (r) => (up && r.request().url().includes("service-nologin") ? r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }, body: JSON.stringify([{ error: false, data: { enablewebservices: 1, enablemobilewebservice: 1, typeoflogin: 2, wwwroot: "https://moodle.right.ac.il" } }]) }) : r.abort()));
  await page.addInitScript(() => { localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("./#/connect");
  await settle(page);
  const pin = page.locator('input[type="password"]');
  if (!(await pin.first().isVisible())) await page.getByRole("button", { name: /חברו את ה/ }).first().click();
  await pin.first().fill("test-pin-1"); await pin.nth(1).fill("test-pin-1"); await pin.nth(1).press("Enter");
  const pick = page.locator("select").filter({ has: page.locator('option[value="il-biu"]') }).first();
  await pick.selectOption("il-biu");
  const none = page.locator("[data-no-answer]");
  await expect(none).toBeVisible();
  const href = decodeURIComponent((await none.getByRole("link").getAttribute("href"))!);
  expect(href).toContain("il-biu");
  await expectNoOverflow(page, "connect without an answer");
  up = true;
  const url = page.locator('input[type="url"]').first();
  await url.fill("https://moodle.right.ac.il/my/courses.php?x=1"); await url.blur();
  await expect(url).toHaveValue("https://moodle.right.ac.il");
  await expect(none).toHaveCount(0);
  errors.splice(0, errors.length, ...errors.filter((e) => !/ERR_FAILED/.test(e))); // blocked requests are the point here
});

test("a grade range is added only by choice, and shown from five students where nothing is published", async ({ page, errors }) => {
  await enterDemo(page);
  const c = (await demoTable<{ id: string; moodleId: number; accountId: string }>(page, "courses")).sort((a, b) => a.moodleId - b.moodleId)[0];
  // The demo student moves to a university without published grades; four reviews already have a range.
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); });
    const tx = db.transaction(["accounts", "kv"], "readwrite"), acc = tx.objectStore("accounts"), kv = tx.objectStore("kv");
    acc.getAll().onsuccess = (e) => { for (const a of (e.target as IDBRequest).result) acc.put({ ...a, institutionId: "il-huji" }); };
    kv.getAll().onsuccess = (e) => { for (const r of (e.target as IDBRequest).result) if (String(r.key).startsWith("reviews.") && r.value && typeof r.value === "object" && !Array.isArray(r.value)) { Object.values(r.value as Record<string, { grade?: number }>).slice(0, 4).forEach((v, i) => { v.grade = 5 + i; }); kv.put(r); } };
    await new Promise((ok) => { tx.oncomplete = ok; });
    db.close();
  });
  await go(page, `#/course/${encodeURIComponent(c.id)}?tab=reviews`);
  await page.getByRole("button", { name: /כתיבת חוות דעת/ }).click();
  await expect(page.getByTestId("community-grades")).toHaveCount(0); // four are too few
  const form = page.getByTestId("review-form"), range = form.getByTestId("review-grade");
  await expect(range).toHaveValue("");
  await form.getByRole("button", { name: "הוגנות המבחן: 4" }).click();
  await form.getByRole("button", { name: "הקלטות וחומרים: 5" }).click();
  await form.getByRole("button", { name: /כן/ }).click();
  await range.selectOption("8");
  await form.getByRole("button", { name: "שליחה" }).click();
  await expect(page.getByTestId("community-grades")).toContainText("5 סטודנטים");
  await page.setViewportSize({ width: 375, height: 700 });
  await expectNoOverflow(page, "community grades");
  expect(errors).toEqual([]);
});
