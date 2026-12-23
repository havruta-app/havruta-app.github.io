import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { demoTable, enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";

const SHOTS = process.env.CAMPUS_SHOTS;
const SIZES = [[375, "he", false], [1440, "he", true], [375, "en", true], [1440, "en", false]] as const;

for (const [width, lang, dark] of SIZES) {
  const tag = `${width}px ${lang}${dark ? " dark" : ""}`, he = lang === "he";
  test(`campus: all five packs, past grades and deadlines, ${tag}`, async ({ page, errors }) => {
    const shot = async (n: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/campus-${n}-${width}-${lang}.png`, fullPage: true }); };
    await page.setViewportSize({ width, height: 860 });
    await enterDemo(page, { lang, dark });
    await go(page, "#/campus");
    for (const [id, name] of [["tau", he ? "תל אביב" : "Tel Aviv"], ["huji", he ? "העברית" : "Hebrew U"], ["bgu", he ? "בן-גוריון" : "Ben-Gurion"], ["haifa", he ? "חיפה" : "Haifa"], ["technion", he ? "טכניון" : "Technion"]]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(page.locator(`[data-campus="${id}"]`)).toBeVisible();
      await expect(page.locator("[data-campus]")).toHaveCount(1);
      await expectNoOverflow(page, `campus ${id}`);
      if (id === "huji") await shot("huji");
    }
    await page.getByLabel(he ? "מספר קורס" : "Course number").fill("234218"); // the old number of 02340218
    await page.getByRole("button", { name: he ? "חיפוש" : "Search", exact: true }).last().click();
    await expect(page.locator("[data-histogram]")).toBeVisible();
    const portal = page.locator('[data-portal="webwork"]');
    await portal.getByRole("switch").check();
    await portal.getByRole("button", { name: he ? "קריאת המועדים" : "Read deadlines" }).click();
    await portal.getByRole("checkbox").first().uncheck();
    await expectNoOverflow(page, "portal"); await shot("portal");
    await portal.getByRole("button", { name: he ? "הוספת מטלה אחת" : "Add 1 task" }).click();
    await expect(portal).toContainText(he ? "סונכרן" : "Synced");
    const rows = (await demoTable<{ source?: string; title: string; id: string }>(page, "plannerItems")).filter((p) => p.source === "webwork");
    expect(rows).toHaveLength(1);
    // It is found by quick search, and so are the university's own links.
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog").getByRole("combobox").fill("WebWork 7");
    await expect(page.getByRole("dialog").getByRole("option").first()).toContainText("WebWork 7");
    await page.getByRole("dialog").getByRole("combobox").fill("CheeseFork");
    await expect(page.getByRole("dialog").getByRole("option").first()).toContainText("CheeseFork");
    await page.keyboard.press("Escape");
    expect(errors).toEqual([]);
  });

  test(`files: whole course as a ZIP, ${tag}`, async ({ page, errors }) => {
    const shot = async (n: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/bulk-${n}-${width}-${lang}.png` }); };
    await page.setViewportSize({ width, height: 860 });
    await enterDemo(page, { lang, dark });
    const course = (await demoTable<{ id: string; courseCode?: string }>(page, "courses")).find((c) => c.courseCode === "02340218")!;
    await go(page, `#/course/${encodeURIComponent(course.id)}`);
    await expect(page.locator("[data-histogram]").first()).toBeAttached();
    await shot("course");
    await page.getByRole("button", { name: he ? "הורד קבצי קורס (ZIP)" : "Bulk Download Course Files" }).click();
    const box = page.getByRole("dialog");
    await expect(box).toBeVisible();
    await expectNoOverflow(page, "bulk"); await shot("dialog");
    const got = page.waitForEvent("download");
    await box.getByRole("button", { name: he ? "הורדה" : "Download", exact: true }).click();
    const d = await got, names = Object.keys(unzipSync(readFileSync(await d.path())));
    expect(d.suggestedFilename()).toMatch(/\.zip$/);
    expect(names.length).toBeGreaterThan(1);
    expect(names.every((n) => !n.startsWith("/") && !n.includes(".."))).toBe(true);
    await settle(page); await shot("done");
    expect(errors).toEqual([]);
  });
}
