import { demoTable, enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

const kv = async <T>(page: Parameters<typeof go>[0], key: string) => (await demoTable<{ key: string; value: T }>(page, "kv")).find((r) => r.key === key)?.value;

for (const [width, lang, dark] of [[375, "he", false], [360, "en", true], [1440, "he", true]] as const) {
  test(`grade breakdown: Moodle's grades, magen, sittings and what is needed (${width} ${lang})`, async ({ page, errors }) => {
    void errors;
    await page.setViewportSize({ width, height: 812 });
    await enterDemo(page, { lang, dark });
    const id = (await demoTable<{ id: string }>(page, "courses")).map((c) => c.id).sort()[2], he = lang === "he";
    await go(page, `#/course/${encodeURIComponent(id)}?tab=grades`);
    const card = page.locator("[data-scheme-card]"), final = card.locator("[data-final]"), chip = (k: string) => card.locator(`[data-chip="${k}"]`);
    // Homework 94 protects, the midterm 72 is below moed B (81) and moves to the exam: 0.15·94 + 0.85·81.
    await expect(final).toHaveText("83"); await expect(card.locator("[data-base-weight]")).toContainText("65%");
    await expect(chip("midterm")).toContainText(he ? "לא נספר" : "not counted"); await expect(chip("exam")).toContainText("85%");
    // A midterm that always counts: 0.15·94 + 0.2·72 + 0.65·81.
    await card.locator('[data-part="midterm"]').getByRole("button", { name: he ? "תקף" : "Counts" }).click();
    await expect(final).toHaveText("81"); await expect(chip("exam")).toContainText("65%");
    await card.locator('[data-part="midterm"]').getByRole("button", { name: he ? "מגן" : "Magen" }).click();
    // A typed moed C is the last one, so it counts even though it is lower; the best one is moed B again.
    const c = card.getByRole("spinbutton", { name: he ? "מועד ג׳" : "Moed C" }); await c.fill("60"); await expect(final).toHaveText("68");
    await card.getByRole("button", { name: he ? "הגבוה קובע" : "Best counts" }).click(); await expect(final).toHaveText("83");
    await card.getByRole("button", { name: he ? "האחרון קובע" : "Last counts" }).click(); await expect(final).toHaveText("68");
    // Below the minimum nothing rescues.
    await card.getByRole("spinbutton", { name: he ? /ציון מעבר מינימלי/ : /Minimum exam grade/ }).fill("61"); await expect(final).toHaveText("60"); await expect(card).toContainText(he ? "המגן לא מציל" : "can't rescue");
    await c.fill(""); await expect(final).toHaveText("83");
    // Target 85: homework 94 helps, midterm 72 doesn't: (85 − 14.1) / 0.85.
    await card.getByRole("button", { name: "85", exact: true }).click(); await expect(card.locator("[data-required]")).toHaveAttribute("data-required", "83.5");
    await expect(card.locator("[data-required]")).toContainText(he ? "מבחן אמצע 72 לא ייספר" : "Midterm 72 won't count");
    await expectNoOverflow(page, "grade breakdown");
    // The same number in the grades page.
    await go(page, "#/grades"); await expect(page.locator("li:has([data-grade-edit])").filter({ hasText: he ? 'חדו"א' : "Calculus" }).first()).toContainText("83");
  });
}

test("a course that was never set: a preset, a typed homework grade, a moved item, and a reload keeps all of it", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  const id = (await demoTable<{ id: string }>(page, "courses")).map((c) => c.id).sort()[3];
  await go(page, `#/course/${encodeURIComponent(id)}?tab=grades`);
  const card = page.locator("[data-scheme-card]");
  await expect(card.locator("[data-scheme-suggested]")).toBeVisible(); expect(await kv(page, `grades.model.${id}`)).toBeUndefined();
  await card.getByRole("button", { name: "ש״ב 20% מגן + סופי 80%" }).click();
  await expect(card.locator("[data-scheme-suggested]")).toHaveCount(0);
  await card.getByRole("spinbutton", { name: "ציון: תרגילי בית" }).fill("88");
  await card.getByRole("button", { name: "הוסף מבחן אמצע" }).click();
  await card.locator("[data-placement] summary").click();
  await card.getByRole("combobox", { name: "מה כל ציון ממודל: דוח מעבדה 1" }).selectOption({ label: "מבחן אמצע" });
  await expect(card.locator('[data-chip="midterm"]')).toContainText("88");
  await page.reload();
  await expect(page.locator('[data-scheme-card] [data-chip="homework"]')).toContainText("88"); await expect(page.locator('[data-scheme-card] [data-chip="midterm"]')).toContainText("88");
  expect(await kv<{ components: unknown[]; placed: Record<string, string> }>(page, `grades.model.${id}`)).toMatchObject({ components: [{ kind: "homework", manualScore: 88 }, { kind: "midterm", weight: 20 }], placed: { 1: "midterm" } });
});
