import { enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const SHOTS = process.env.EDIT_SHOTS;
const courseOf = (page: Page, table: string) => page.evaluate((tb) => new Promise<string>((ok) => { const o = indexedDB.open("HavrutaDemoDB"); o.onsuccess = () => { const q = o.result.transaction(tb).objectStore(tb).getAll(); q.onsuccess = () => ok(encodeURIComponent(q.result.find((x) => !x.deleted).courseId)); }; }), table);
const rows = (page: Page, table: string) => page.evaluate((tb) => new Promise<Record<string, unknown>[]>((ok) => { const o = indexedDB.open("HavrutaDemoDB"); o.onsuccess = () => { const q = o.result.transaction(tb).objectStore(tb).getAll(); q.onsuccess = () => ok(q.result); }; }), table);

for (const width of [375, 1440]) test(`note editor: toolbar, lists, undo and nothing lost, ${width}px`, async ({ page, errors }) => {
  await page.setViewportSize({ width, height: 860 });
  await enterDemo(page);
  await go(page, `#/course/${await courseOf(page, "notes")}?tab=notes`);
  const box = page.getByRole("textbox", { name: "תוכן הפתק" });
  await box.fill("");
  await box.pressSequentially("- אחת");
  await box.press("Enter");
  await box.pressSequentially("שתיים");
  await expect(box).toHaveValue("- אחת\n- שתיים");
  await box.press("Shift+Home");
  await page.getByRole("button", { name: "מודגש", exact: true }).click();
  expect(await box.inputValue()).toContain("**");
  await page.getByRole("button", { name: "ביטול פעולה" }).click();
  await expect(box).toHaveValue("- אחת\n- שתיים");
  await expectNoOverflow(page, "note editor");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/note-${width}.png` });
  await box.press("End");
  await box.pressSequentially(" מיד לפני רענון");
  await page.reload(); // straight away, before the usual moment has passed
  await settle(page, 600);
  await expect.poll(async () => (await rows(page, "notes")).some((n) => String(n.body).includes("מיד לפני רענון"))).toBe(true);
  expect(errors).toEqual([]);
});

test("flashcards: add several, edit, review by keyboard, again comes back, undo", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);
  await go(page, `#/course/${await courseOf(page, "flashcards")}?tab=study&view=cards`);
  const own = page.locator("details", { hasText: "כרטיסייה" }).first();
  await expect(own).toBeVisible();
  await own.locator("summary").click();
  await page.getByRole("button", { name: "כמה בבת אחת" }).click();
  const before = (await rows(page, "flashcards")).length;
  await page.getByRole("textbox", { name: "כמה בבת אחת" }).fill("מה זה BFS? ; חיפוש לרוחב\nהגובה הוא {{c1::log n}}\nשורה בלי תשובה");
  await page.getByRole("button", { name: "הוספת שתי כרטיסיות" }).click();
  await expect.poll(async () => (await rows(page, "flashcards")).length).toBe(before + 2);
  await page.getByRole("button", { name: /לחזרה|חזרה על/ }).first().click();
  const bar = page.getByRole("progressbar").first();
  await expect(bar).toBeVisible();
  const label = () => bar.getAttribute("aria-label");
  const first = await label();
  await page.keyboard.press("Space");
  await expect(page.locator(".flip.on")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cards.png` });
  await page.keyboard.press("1"); // again: the card stays in this session
  await expect(page.locator(".flip.on")).toHaveCount(0);
  expect(await label()).toBe(first);
  await page.keyboard.press("Space"); await page.keyboard.press("3");
  await expect.poll(label).not.toBe(first);
  await page.keyboard.press("z");
  await expect.poll(label).toBe(first);
  expect(errors).toEqual([]);
});
