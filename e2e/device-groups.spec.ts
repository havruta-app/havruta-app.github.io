import { demoTable, enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("the group settings show who is in, and only its creator can take someone out", async ({ page, errors }) => {
  await enterDemo(page);
  await go(page, "#/groups/demo-group-ds");
  await page.locator("main").getByRole("button", { name: "עוד", exact: true }).first().click();
  await page.getByText("הגדרות הקבוצה").first().click();
  const box = page.locator("[data-group-members]");
  await expect(box.locator("li").first()).toBeVisible();
  await expect(box.locator("input")).toHaveCount(0);
  await expectNoOverflow(page, "group settings");
  void errors;
});

test("a link marked as a recording appears in the recordings", async ({ page, errors }) => {
  await enterDemo(page);
  const secs = await demoTable<{ id: string; courseId: string; modules: unknown[] }>(page, "sections");
  const sec = secs.find((x) => x.id.endsWith(":1")) ?? secs[0];
  await page.evaluate(async (row) => {
    const q = indexedDB.open("HavrutaDemoDB"); await new Promise((r) => (q.onsuccess = r));
    const tx = q.result.transaction("sections", "readwrite"); tx.objectStore("sections").put(row);
    await new Promise((r) => (tx.oncomplete = r)); q.result.close();
  }, { ...sec, modules: [...sec.modules, { id: 777, name: "שבוע ראשון", modname: "url", url: "https://moodle.example/mod/url/view.php?id=777", files: [{ filename: "l", fileurl: "https://video.example/w1" }] }] });
  await page.reload(); await page.waitForSelector("main"); // Dexie does not see a row written around it
  await go(page, `#/course/${encodeURIComponent(sec.courseId)}?tab=recordings`);
  await page.locator("[data-mark-recording] button").first().click();
  const row = page.locator("[data-mark-recording] li", { hasText: "שבוע ראשון" });
  await row.getByRole("button").click();
  await expect(row.getByRole("button")).toHaveText(/ביטול/);
  await expect(page.locator('main a[href="https://video.example/w1"]')).toHaveCount(1);
  await expectNoOverflow(page, "mark a recording");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mark.png` });
  void errors;
});
