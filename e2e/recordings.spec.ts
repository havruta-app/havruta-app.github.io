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
