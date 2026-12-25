import { demoTable, enterDemo, expect, expectNoOverflow, go, pdf, settle, test } from "./fixtures";

// The browser's own viewer needs a frame, which the site's security rules block: a PDF is drawn by the app itself.
for (const [name, width, height] of [["computer", 1280, 800], ["phone", 375, 812]] as const) {
  test(`a PDF in My notes opens inside the app (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await enterDemo(page);
    const [course] = await demoTable<{ id: string }>(page, "courses");
    await go(page, `#/course/${encodeURIComponent(course.id)}?tab=notes&view=mine`);
    await page.locator('main input[type="file"][multiple]').setInputFiles({ name: "summary.pdf", mimeType: "application/pdf", buffer: pdf(3) });
    await expect(page.getByTestId("pdf-page")).toContainText("Question 1");
    await page.getByRole("button", { name: "העמוד הבא" }).click();
    await expect(page.getByTestId("pdf-page")).toContainText("Question 2");
    await expect(page.locator("main iframe")).toHaveCount(0);
    await settle(page);
    await expectNoOverflow(page, "a PDF in My notes");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/myfile-${name}.png` });
  });
}
