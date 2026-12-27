import { test, expect, enterDemo, go } from "./fixtures";

/** What sticks out of `box` sideways, with letters wider than ours (another system's font, a browser with larger text). */
for (const [w, h] of [[320, 700], [375, 812], [1100, 800], [1440, 900], [1920, 1000]] as const) for (const lang of ["he", "en"] as const) {
  if (lang === "en" && w !== 375) continue;
  test(`the week of study and the timetable's hours stay inside their cards (${w}, ${lang})`, async ({ page, errors }) => {
    void errors;
    await page.setViewportSize({ width: w, height: h });
    await enterDemo(page, { lang });
    await page.addStyleTag({ content: "[data-hour], .gpa-row { font-family: Verdana, 'DejaVu Sans', sans-serif !important } [data-hour] { font-size: 13px !important } [data-study-days], .gpa-row span { font-size: 13px !important }" });
    const out = (sel: string, box: string) => page.locator(sel).evaluateAll((els, b) => els.filter((e) => { const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(), c = e.closest(b as string)!.getBoundingClientRect(); return t.left < c.left - 0.5 || t.right > c.right + 0.5 || t.top < c.top - 0.5 || t.bottom > c.bottom + 0.5; }).length, box);
    // A second degree and a long line about the last semester make the average's column its widest.
    await page.locator(".gpa-row").evaluate((e) => { const p = document.createElement("button"); p.className = "max-w-full rounded-full px-2 text-xs"; p.textContent = "Master of Science in Information Systems, second year"; e.firstElementChild!.append(p); });
    await expect(page.locator("[data-study-days] > span")).toHaveCount(7);
    expect(await out("[data-study-days] > span", ".gpa-row"), "study days outside the card").toBe(0);
    await go(page, "#/schedule");
    await expect(page.locator("[data-hour]").first()).toBeVisible();
    expect(await out("[data-hour]", ".overflow-x-auto"), "hours cut").toBe(0);
    const col = await page.locator("[data-hour]").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    expect(col, "hours wider than their column").toBe(0);
  });
}
