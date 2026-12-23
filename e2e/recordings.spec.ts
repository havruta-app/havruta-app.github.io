import { enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

test("recordings: arranged by semester, only the newest open, courses folded", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page);
  // One course moves to an earlier semester.
  await page.evaluate(() => new Promise<void>((ok, no) => {
    const q = indexedDB.open("HavrutaDemoDB");
    q.onerror = () => no(q.error);
    q.onsuccess = () => {
      const tx = q.result.transaction("courses", "readwrite"), st = tx.objectStore("courses"), all = st.getAll();
      all.onsuccess = () => { st.put({ ...all.result.find((c) => c.role === "student"), semester: "2024b" }); };
      tx.oncomplete = () => { q.result.close(); ok(); };
    };
  }));
  await go(page, "#/recordings");
  await page.reload();
  const sems = page.locator("[data-rec-semester]");
  await expect(sems).toHaveCount(2);
  await expect(sems.nth(0)).toHaveAttribute("open", "");
  await expect(sems.nth(1)).not.toHaveAttribute("open", "");
  await expect(page.locator("[data-rec-course][open]")).toHaveCount(0);
  await expectNoOverflow(page, "recordings");
  await page.getByLabel("סינון לפי סמסטר").selectOption("2024b");
  await expect(page.locator("[data-rec-course]")).toHaveCount(1);
});

test("demo recordings never open a page, even with a video link saved by an older demo", async ({ page, context }) => {
  await enterDemo(page);
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const open = indexedDB.open("HavrutaDemoDB");
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("kv", "readwrite"), kv = tx.objectStore("kv");
      kv.openCursor().onsuccess = (e) => {
        const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
        if (!c) return;
        if (String(c.key).startsWith("rec.s.")) c.update({ ...c.value, value: { ...c.value.value, url: "https://www.youtube.com/watch?v=old" } });
        c.continue();
      };
      tx.oncomplete = () => { open.result.close(); done(); };
    };
  }));
  await page.goto("/#/recordings");
  const row = page.locator("[data-rec-course] li a").first();
  await page.locator("[data-rec-course] summary").first().click();
  await row.click();
  await expect(page.getByText("זו הקלטה לדוגמה", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: /^פרקים/ }).first().click();
  await page.getByRole("button", { name: /הגדרת עץ AVL/ }).first().click();
  await page.waitForTimeout(500);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toContain("#/recordings");
});
