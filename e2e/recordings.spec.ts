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

test("marking one missing recording brings the other links to the same site, in the recordings screen itself", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page);
  const id = await page.evaluate(() => new Promise<string>((ok, no) => {
    const q = indexedDB.open("HavrutaDemoDB");
    q.onerror = () => no(q.error);
    q.onsuccess = () => {
      const tx = q.result.transaction(["courses", "sections"], "readwrite"), all = tx.objectStore("courses").getAll();
      let id = "";
      all.onsuccess = () => {
        id = all.result.find((c) => c.role === "student").id;
        tx.objectStore("sections").put({ id: `${id}:900`, courseId: id, name: "קישורים", summary: "", modules: [1, 2, 3].map((n) => ({ id: 9000 + n, name: `מפגש ${n}`, modname: "url", url: `https://vid.example.org/w/${n}`, files: [] })) });
      };
      tx.oncomplete = () => { q.result.close(); ok(id); };
    };
  }));
  expect(id).toBeTruthy();
  await go(page, "#/recordings");
  await page.reload();
  const course = page.locator("[data-rec-course]").filter({ has: page.locator("[data-mark-recording]") }).first();
  await expect(course).toHaveCount(1);
  await course.locator("summary").click();
  await course.getByRole("button", { name: "חסרה כאן הקלטה? הוסיפו אותה" }).click();
  if (process.env.REC_SHOTS) await page.screenshot({ path: `${process.env.REC_SHOTS}/mark.png` });
  await course.getByRole("listitem").filter({ hasText: "מפגש 1" }).getByRole("button", { name: /זו הקלטה \(ועוד שתיים מאותו אתר\)/ }).click();
  await expect(page.getByText("נוספו 3 הקלטות מ-vid.example.org", { exact: false })).toBeVisible();
  for (const n of [1, 2, 3]) await expect(course.getByRole("link", { name: new RegExp(`מפגש ${n}`) })).toBeVisible();
  await expectNoOverflow(page, "marking a recording");
});
