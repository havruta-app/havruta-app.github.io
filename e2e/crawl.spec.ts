/**
 * Every screen and the main dialogs, at 360 / 375 / 1440 wide, Hebrew and English, light and dark:
 * no console errors, nothing wider than the screen, and the screen shows its own content.
 */
import { demoTable, enterDemo, expectNoOverflow, go, settle, test, expect, type Lang } from "./fixtures";

const VIEWPORTS = [{ w: 360, h: 780 }, { w: 375, h: 812 }, { w: 1440, h: 900 }];
const ROUTES = [
  "#/", "#/courses", "#/calendar?view=week", "#/calendar?view=month", "#/calendar?view=agenda", "#/calendar?view=board", "#/calendar?view=planner",
  "#/schedule", "#/free", "#/degree", "#/miluim", "#/grades", "#/recordings", "#/groups", "#/groups/demo-group-ds", "#/groups/demo-group-ds?tab=tasks", "#/mail", "#/cards", "#/notebooks", "#/focus", "#/messages", "#/settings", "#/about",
];
const COURSE_TABS = ["materials", "recordings", "assignments", "forums", "grades", "feed", "exams", "study", "notes", "ai"];

for (const vp of VIEWPORTS) for (const lang of ["he", "en"] as Lang[]) for (const dark of [false, true]) {
  test(`screens ${vp.w}px ${lang} ${dark ? "dark" : "light"}`, async ({ page, errors }) => {
    void errors;
    test.setTimeout(240_000);
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await enterDemo(page, { lang, dark });
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "he" ? "rtl" : "ltr");
    if (dark) await expect(page.locator("html")).toHaveClass(/dark/);
    for (const r of ROUTES) {
      await go(page, r);
      await expect(page.locator("main"), r).not.toBeEmpty();
      await expectNoOverflow(page, r);
    }
    const [course] = await demoTable<{ id: string }>(page, "courses");
    for (const tab of COURSE_TABS) {
      const r = `#/course/${encodeURIComponent(course.id)}?tab=${tab}`;
      await go(page, r);
      await expectNoOverflow(page, r);
    }
  });
}

test("dialogs and views: palette, feedback, compact materials, what-if, extension", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page);
  // Command palette
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog");
  await expect(palette).toBeVisible();
  await page.keyboard.type("מבני");
  await expect(palette.getByRole("option").first()).toBeVisible();
  await expectNoOverflow(page, "palette");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  // Feedback bubble
  await page.getByRole("button", { name: /פידבק, רעיון/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoOverflow(page, "feedback");
  await page.keyboard.press("Escape");
  // Materials, compact view
  const [course] = await demoTable<{ id: string }>(page, "courses");
  await page.evaluate(() => localStorage.setItem("havruta.materialsView", "compact"));
  await go(page, `#/course/${encodeURIComponent(course.id)}?tab=materials`);
  await page.reload(); await settle(page);
  await expectNoOverflow(page, "materials compact");
  // What-if on grades
  await go(page, "#/grades");
  await expect(page.getByText("מה אם", { exact: false }).first()).toBeVisible();
  await expectNoOverflow(page, "grades what-if");
});

/** Widths between phone and desktop (small tablets, split screen): nothing may scroll sideways. */
test("no horizontal scroll at in-between widths", async ({ page, errors }) => {
  void errors;
  for (const lang of ["he", "en"] as const) {
    await enterDemo(page, { lang });
    for (const width of [480, 640, 690, 768, 900]) {
      await page.setViewportSize({ width, height: 900 });
      for (const r of ["#/", "#/courses", "#/grades"]) { await go(page, r); await expectNoOverflow(page, `${lang} ${width} ${r}`); }
    }
  }
});
