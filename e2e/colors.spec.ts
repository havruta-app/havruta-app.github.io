/** One color per course: chosen in one place, seen in all of them. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";
import { TONES } from "../src/components/ui/palette";

const accent = (p: import("@playwright/test").Page, sel: string) => p.locator(sel).first().evaluate((e) => getComputedStyle(e).getPropertyValue("--course-accent"));

test("a course's color changes in the calendar, course, flashcards, notebook and timetable", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  const colors = async () => (await demoTable<{ key: string; value: Record<string, string> }>(page, "kv")).find((r) => r.key === "courses.colors")?.value ?? {};
  await go(page, "#/calendar");
  await page.getByRole("button", { name: "צבעים", exact: true }).click();
  const dlg = page.getByRole("dialog");
  const row = dlg.locator("[data-color-row]").filter({ hasText: "מבני נתונים" }).first();
  await row.click();
  await expect(dlg.getByRole("radio")).toHaveCount(TONES.length + 5);
  await dlg.locator('[data-tone="pink"]').click();
  await expect(dlg.locator('[data-tone="pink"]')).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => Object.values(await colors())).toEqual(["pink"]);
  await expectNoOverflow(page, "color list");
  await page.keyboard.press("Escape");
  const pink = "#ec4899";
  await expect.poll(() => page.locator("main [style*='--course-accent']").evaluateAll((l) => l.some((e) => getComputedStyle(e).getPropertyValue("--course-accent").includes("#ec4899")))).toBe(true);
  for (const r of ["#/cards", "#/notebooks"]) {
    await go(page, r);
    expect(await accent(page, "[data-tool-course]:has-text('מבני נתונים')"), r).toContain(pink);
  }
  // a timetable course that has no Moodle course keeps a color of its own, and the calendar uses it
  await go(page, "#/schedule");
  const li = page.locator("main li[style*='--course-accent']").filter({ hasText: "אלגוריתמים" }).first();
  await li.locator("[data-color-button]").click();
  await dlg.locator('[data-tone="lime"]').click();
  await expect.poll(() => li.evaluate((e) => getComputedStyle(e).getPropertyValue("--course-accent"))).toContain("#84cc16");
  await expect.poll(async () => (await colors())["02340247"]).toBe("lime");
  await page.keyboard.press("Escape");

  // a color of their own, from the course page; then back to automatic
  const id = (await demoTable<{ id: string; fullname: string }>(page, "courses")).find((c) => c.fullname.includes("מבני נתונים"))!.id;
  await go(page, `#/course/${encodeURIComponent(id)}`);
  await page.locator("[data-color-button]").first().click();
  await dlg.locator("input[type=color]").fill("#123456");
  await expect.poll(async () => Object.values(await colors())).toEqual(expect.arrayContaining(["#123456"]));
  await dlg.locator("[data-color-auto]").click();
  await expect.poll(async () => Object.keys(await colors())).toEqual(["02340247"]);
});

test("profile: photo, nickname and status show in the menu; the photo is a small clean JPEG", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/");
  if (await page.locator("aside").isVisible()) { await page.locator("aside button[aria-expanded]").last().click(); await page.locator("[data-edit-profile]").click(); }
  else await go(page, "#/settings");
  const box = page.locator("[data-profile]");
  await expect(box).toBeVisible();
  await box.getByLabel("כינוי").fill("מלכת האינטגרלים"); await box.getByLabel("כינוי").blur();
  await box.locator("[data-profile-idea]").click();
  const status = await box.getByLabel("סטטוס", { exact: true }).inputValue();
  expect(status.length).toBeGreaterThan(5);
  const png = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 600; c.height = 400; const g = c.getContext("2d")!; g.fillStyle = "#0a7"; g.fillRect(0, 0, 600, 400); return c.toDataURL("image/png").split(",")[1]; });
  await page.locator("[data-profile-photo]").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(box.locator("img")).toBeVisible();
  const saved = (await demoTable<{ key: string; value: { photo: string; share?: boolean } }>(page, "kv")).find((r) => r.key === "private.profile")!.value;
  expect(saved.photo).toMatch(/^data:image\/jpeg;base64,/); expect(saved.photo.length).toBeLessThan(40_000); expect(saved.share).toBeUndefined();
  if (await page.locator("aside").isVisible()) { await expect(page.locator("aside")).toContainText("מלכת האינטגרלים"); await expect(page.locator("aside")).toContainText(status); await expect(page.locator("aside img").last()).toBeVisible(); }
  await expectNoOverflow(page, "profile");
  await go(page, "#/"); await expect(page.locator("main")).toContainText("מלכת האינטגרלים");
});
