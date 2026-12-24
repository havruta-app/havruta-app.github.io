import { demoTable, enterDemo, expect, go, prepare, test } from "./fixtures";

for (const phone of [true, false]) {
  test(`what students say about a course is ${phone ? "not in the way on a phone" : "beside the course on a computer"}`, async ({ page }) => {
    await page.setViewportSize(phone ? { width: 375, height: 760 } : { width: 1280, height: 900 });
    await prepare(page); await enterDemo(page);
    const c = (await demoTable<{ id: string; accountId: string; shortname: string }>(page, "courses")).find((x) => /^0\d{7}/.test(x.shortname))!;
    await go(page, `#/course/${encodeURIComponent(c.id)}`);
    await expect(page.getByRole("tablist").first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.getByText("מה אומרים על הקורס")).toHaveCount(phone ? 0 : 1);
  });
}
