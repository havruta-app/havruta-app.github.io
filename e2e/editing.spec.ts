import { enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const SHOTS = process.env.EDIT_SHOTS;
const courseOf = (page: Page, table: string) => page.evaluate((tb) => new Promise<string>((ok) => { const o = indexedDB.open("HavrutaDemoDB"); o.onsuccess = () => { const q = o.result.transaction(tb).objectStore(tb).getAll(); q.onsuccess = () => ok(encodeURIComponent(q.result.find((x) => !x.deleted).courseId)); }; }), table);
const rows = (page: Page, table: string) => page.evaluate((tb) => new Promise<Record<string, unknown>[]>((ok) => { const o = indexedDB.open("HavrutaDemoDB"); o.onsuccess = () => { const q = o.result.transaction(tb).objectStore(tb).getAll(); q.onsuccess = () => ok(q.result); }; }), table);

for (const width of [375, 1440]) test(`note editor: toolbar, lists, undo and nothing lost, ${width}px`, async ({ page, errors }) => {
  await page.setViewportSize({ width, height: 860 });
  await page.addInitScript(() => localStorage.setItem("havruta.notes.mode", "raw")); // the Markdown box; the page itself is in notebook.spec.ts
  await enterDemo(page);
  await go(page, `#/course/${await courseOf(page, "notes")}?tab=notes`);
  const box = page.getByRole("textbox", { name: "תוכן הפתק" });
  if (width < 1024) { // one pane: the list, the note, and back
    await expect(box).toBeHidden();
    await page.getByRole("complementary", { name: "הפתקים בקורס" }).locator("[data-note]").first().click();
    await expect(box).toBeVisible(); await expect(page.getByPlaceholder("חיפוש בפתקים")).toBeHidden();
    await page.goBack(); await expect(box).toBeHidden();
    await page.getByRole("complementary", { name: "הפתקים בקורס" }).locator("[data-note]").first().click();
    await page.getByRole("button", { name: "כל הפתקים" }).click(); await expect(box).toBeHidden();
    await page.getByRole("complementary", { name: "הפתקים בקורס" }).locator("[data-note]").first().click();
    // After a refresh, one "back" is enough; deleting the open note returns to the list.
    await page.reload(); await settle(page, 400);
    const list = page.getByRole("complementary", { name: "הפתקים בקורס" });
    if (await box.isHidden()) await list.locator("[data-note]").first().click();
    await page.goBack(); await expect(box).toBeHidden(); await expect(list).toBeVisible();
    await list.locator("[data-note]").first().click(); await expect(box).toBeVisible();
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "מחיקה", exact: true }).last().click();
    await expect(box).toBeHidden(); await expect(list).toBeVisible();
    await page.getByRole("button", { name: "ביטול", exact: true }).click(); // the toast's undo brings it back
    await list.locator("[data-note]").first().click();
  }
  await box.fill("ראו [[");
  await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await box.press("ArrowDown"); await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
  const second = (await page.getByRole("option").nth(1).textContent())!.trim();
  await box.press("Enter"); await expect(box).toHaveValue(`ראו [[${second}]]`);
  await box.fill("");
  await page.getByRole("button", { name: "רשימת סימון" }).click(); await box.pressSequentially("לקרוא"); await box.press("Enter");
  await expect(box).toHaveValue("- [ ] לקרוא\n- [ ] ");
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
  const add = page.getByTestId("quick-add");
  await expect(add).toBeVisible();
  const start = (await rows(page, "flashcards")).length;
  await add.getByRole("textbox").first().fill("גובה העץ הוא לוגריתמי");
  await add.getByRole("textbox").first().evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(13, 21));
  await add.getByRole("button", { name: "הסתרת מילים" }).click();
  await expect(add.getByRole("textbox").first()).toHaveValue("גובה העץ הוא {{c1::לוגריתמי}}");
  await page.keyboard.press("Control+Enter");
  await expect.poll(async () => (await rows(page, "flashcards")).length).toBe(start + 1);
  await expect(add.getByRole("textbox").first()).toBeFocused();
  await page.getByRole("button", { name: "הדבקה מהירה" }).click();
  const before = (await rows(page, "flashcards")).length;
  await page.getByRole("textbox", { name: "הדבקה מהירה" }).fill("מה זה BFS? ; חיפוש לרוחב\nהגובה הוא {{c1::log n}}\nשורה בלי תשובה");
  await page.getByRole("button", { name: "הוספת שתי כרטיסיות" }).click();
  await expect.poll(async () => (await rows(page, "flashcards")).length).toBe(before + 2);
  await expect(page.getByRole("textbox", { name: "הדבקה מהירה" })).toHaveValue("שורה בלי תשובה");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /התחלת תרגול|חזרה על/ }).first().click();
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
