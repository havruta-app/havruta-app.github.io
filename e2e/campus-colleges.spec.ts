import { enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";

const SHOTS = process.env.CAMPUS_SHOTS;
for (const [width, lang, dark] of [[360, "he", false], [360, "en", true], [1440, "he", false]] as const) {
  const he = lang === "he";
  test(`campus: colleges and branch maps, ${width}px ${lang}`, async ({ page, errors }) => {
    const shot = async (n: string) => { await settle(page); if (SHOTS) await page.screenshot({ path: `${SHOTS}/col-${n}-${width}-${lang}.png`, fullPage: true }); };
    const site = (name: string) => page.getByRole("group", { name: he ? "קמפוס" : "Campus", exact: true }).getByRole("button", { name, exact: true }).click();
    await page.setViewportSize({ width, height: 860 });
    await enterDemo(page, { lang, dark });
    await go(page, "#/campus");
    // Haifa's city campus: its complexes are named, and choosing one marks it on the map.
    await page.getByRole("button", { name: he ? "חיפה" : "Haifa", exact: true }).click();
    await page.getByRole("link", { name: he ? "מפה" : "Map", exact: true }).click();
    await site(he ? "קמפוס העיר (הנמל)" : "City campus (port)");
    await expect(page.locator('[data-map="port"]')).toBeVisible();
    await expect(page.locator("[data-spots] li")).toHaveCount(3);
    await expectNoOverflow(page, "port"); await shot("port");
    await page.locator("[data-spots]").getByRole("button", { name: he ? /דילן/ : /Dylan/ }).click();
    await expect(page.locator("[data-place]")).toContainText(he ? "הנמל 16" : "16 HaNamal"); await shot("port-dylan");
    // A college without an open course list: straight to its map, and no empty tabs.
    const more = page.getByLabel(he ? "מכללות ואוניברסיטאות נוספות" : "More colleges and universities");
    await more.selectOption("ruppin");
    await expect(page.locator('[data-campus="ruppin"] [data-map]')).toBeVisible();
    await expect(page.getByRole("link", { name: he ? "מועדי הגשה" : "Deadlines", exact: true })).toHaveCount(0);
    await expectNoOverflow(page, "ruppin"); await shot("ruppin");
    for (const [id, name] of [["ono", he ? "חיפה, הנמל" : "Haifa, port"], ["openu", he ? "רמת אביב" : "Ramat Aviv"], ["shenkar", ""], ["bezalel", ""], ["telhai", ""], ["afeka", ""], ["netanya", ""]] as const) {
      await more.selectOption(id);
      await expect(page.locator(`[data-campus="${id}"] [data-map]`)).toBeVisible();
      if (name) await site(name);
      await expectNoOverflow(page, id); await shot(id);
    }
    await page.getByRole("link", { name: he ? "אתרים רשמיים" : "Official sites" }).click();
    await expect(page.locator('[data-campus="netanya"] a[target=_blank]').first()).toHaveAttribute("href", "https://www.netanya.ac.il/");
    expect(errors).toEqual([]);
  });
}
