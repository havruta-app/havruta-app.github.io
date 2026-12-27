/** Reviewing a card: each answer says when the card returns, the answer is logged, and taking it back removes both. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, test, type Lang } from "./fixtures";
const SHOTS = process.env.SHOTS;
for (const [w, h, lang, dark] of [[360, 740, "he", false], [1440, 900, "en", true]] as [number, number, Lang, boolean][]) {
  const he = lang === "he";
  test(`flashcard review (${w}, ${lang})`, async ({ page, errors }) => {
    await page.setViewportSize({ width: w, height: h }); await enterDemo(page, { lang, dark });
    // The course with the most cards: after a course's only card the review is over, and there is nothing to go back from.
    const all = (await demoTable<{ courseId: string }>(page, "flashcards")).map((c) => c.courseId), id = [...all].sort((a, b) => all.filter((x) => x === b).length - all.filter((x) => x === a).length)[0];
    await go(page, `#/course/${encodeURIComponent(id)}?tab=study`);
    await page.getByRole("tab", { name: he ? /כרטיסיות/ : /flashcards/i }).or(page.getByRole("button", { name: he ? /^כרטיסיות/ : /^flashcards/i })).first().click();
    const mem = page.locator("[data-card-memory]"); await expect(mem).toBeVisible(); await mem.locator("summary").click(); await expect(mem.locator("select")).toHaveValue("0.9");
    await expectNoOverflow(page, "memory"); if (SHOTS) await page.screenshot({ path: `${SHOTS}/cards-${w}.png` });
    await page.getByRole("button", { name: he ? /^חזרה על/ : /^review|^study/i }).first().click();
    const logs = (await demoTable(page, "reviewLogs")).length; // the demo has answers from earlier days
    await page.keyboard.press("Space"); await expect(page.locator("[data-when]")).toHaveCount(4); await expectNoOverflow(page, "answers"); if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-${w}.png` });
    await page.keyboard.press("3"); await expect.poll(async () => (await demoTable(page, "reviewLogs")).length).toBe(logs + 1); await expect(page.getByRole("button", { name: he ? "חזרה לקודמת" : /previous|last/i })).toBeVisible();
    await page.keyboard.press("z"); await expect.poll(async () => (await demoTable(page, "reviewLogs")).length).toBe(logs);
    expect(errors).toEqual([]);
  });
}
