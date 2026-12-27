/** What course messages say reaches the calendar as the right step, and an email can be put in its course by hand. */
import { enterDemo, expect, expectNoOverflow, go, test, type Lang } from "./fixtures";
const SHOTS = process.env.SHOTS;
for (const [w, h, lang, dark] of [[375, 812, "he", false], [1440, 900, "en", true]] as [number, number, Lang, boolean][]) {
  const he = lang === "he";
  test(`suggestions: more time, a cancelled class, and undo (${w}, ${lang})`, async ({ page, errors }) => {
    await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark }); await go(page, "#/calendar?suggest=1");
    const more = page.locator('li[data-intent="extend"]'), off = page.locator('li[data-intent="cancel"]');
    await expect(more).toHaveCount(1); await expect(off).toHaveCount(1);
    await expectNoOverflow(page, "suggestions"); if (SHOTS) await off.locator("xpath=ancestor::section[1]").screenshot({ path: `${SHOTS}/msg-${w}.png` });
    await more.getByRole("button", { name: he ? /עדכן מועד/ : /Update deadline/ }).click(); await expect(more).toHaveCount(0);
    await page.getByRole("status").getByRole("button").last().click(); await expect(more).toHaveCount(1);
    await off.getByRole("button", { name: he ? /בטל הרצאה קיימת \(מחר/ : /Cancel existing lecture \(tomorrow/i }).click(); await expect(off).toHaveCount(0);
    // Another room: the tutorial that is there changes, and no second meeting is added.
    const upd = page.locator('li[data-intent="update"]'); await expect(upd).toHaveCount(1);
    await upd.getByRole("button", { name: he ? /עדכן תרגול קיים/ : /Update existing tutorial/ }).click(); await expect(upd).toHaveCount(0);
    const cls = await page.evaluate(() => new Promise<{ off?: string[]; changes?: Record<string, { what: string; location?: string }> }[]>((ok) => { const o = indexedDB.open("HavrutaDemoDB"); o.onsuccess = () => { const q = o.result.transaction("classes").objectStore("classes").getAll(); q.onsuccess = () => ok(q.result); }; }));
    expect(cls.filter((c) => c.off?.length)).toHaveLength(1); expect(cls.flatMap((c) => Object.values(c.changes ?? {})).map((c) => [c.what, c.location])).toEqual([["room", he ? "חדר טאוב 4" : "Taub 4"]]);
    // The cancelled lecture stays on its day, crossed out; opening it can bring it back.
    const day = Object.values(cls).flatMap((c) => c.off ?? [])[0], tomorrow = new Date(`${day}T12:00`), today = new Date();
    if (tomorrow.getDay() === 0 && today.getDay() === 6) await page.getByRole("button", { name: he ? /שבוע הבא|קדימה/ : /next week|forward/i }).first().click();
    if (w < 640) await page.locator("button[aria-pressed]").filter({ hasText: new RegExp(`\\D${tomorrow.getDate()}$`) }).first().click();
    const gone = page.locator("[data-off]").filter({ visible: true }); await expect(gone).toHaveCount(1); await expect(gone).toContainText(he ? "בוטל" : "Cancelled");
    await expectNoOverflow(page, "calendar"); if (SHOTS) await page.screenshot({ path: `${SHOTS}/off-${w}.png`, fullPage: true });
    await gone.click(); const box = page.getByRole("dialog"); await box.getByRole("button", { name: he ? "חזרה לרגיל" : "Back to normal" }).click(); await box.getByRole("button", { name: he ? "שמירה" : "Save", exact: true }).click(); await expect(gone).toHaveCount(0);
    expect(errors).toEqual([]);
  });
  test(`an email is put in a course by hand (${w}, ${lang})`, async ({ page, errors }) => {
    await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark }); await go(page, "#/mail");
    await page.locator('[data-tour="mail"] ul li button').first().click();
    const box = page.locator("[data-mail-course]"), pick = box.locator("select"); await expect(pick).toBeVisible();
    const id = await pick.locator("option").nth(2).getAttribute("value"); await pick.selectOption(id!); await expect(pick).toHaveValue(id!); await expect(box.locator("a")).toBeVisible();
    await expectNoOverflow(page, "mail"); if (SHOTS) await page.screenshot({ path: `${SHOTS}/mail-${w}.png` });
    await pick.selectOption(""); await expect(box.locator("a")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
