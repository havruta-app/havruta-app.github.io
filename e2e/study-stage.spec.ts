/** The decks screen and the full-screen study stage: turn, grade, edit in the middle, undo, summary, only the missed ones. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

type Row = { id: string; front: string; back: string; tags?: string[]; courseId: string; interval: number };
const cards = (p: import("@playwright/test").Page) => demoTable<Row>(p, "flashcards");

test("decks: start, grade by keyboard with real intervals, edit without losing the place, finish, repeat the missed", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);
  await go(page, "#/cards");
  const deck = page.locator("[data-tool-course]").filter({ hasText: "מבני נתונים 1" });
  await expect(deck.getByRole("img", { name: /^שליטה: \d+%$/ })).toBeVisible();
  const due = Number((await page.locator("[data-due-today] .hero-n").innerText()).trim());
  expect(due).toBeGreaterThan(0);
  const start = deck.getByRole("button", { name: "התחלת תרגול" });
  await start.click();
  const stage = page.locator("[data-stage=srs]"), bar = stage.getByRole("progressbar");
  await expect(stage).toBeVisible();
  await expect(stage).toContainText("חזרה חכמה");
  const total = Number(await bar.getAttribute("aria-valuemax"));
  // Space turns the card and the four grades say when it comes back.
  await page.keyboard.press("Space");
  await expect(stage.locator(".flip.on")).toBeVisible();
  await expect(stage.locator("[data-when]")).toHaveCount(4);
  await expect(stage.locator("[data-when]").first()).toHaveText("בסבב הזה");
  await expect(stage.locator("[data-when]").last()).toHaveText(/ימים|יומיים|מחר|חודש/);
  await page.keyboard.press("1");
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  // E edits the card on the stage; the session stays where it was.
  await page.keyboard.press("KeyE");
  const ed = page.locator("[data-card-editor]");
  await ed.locator("textarea").first().fill("שאלה מתוקנת $x^2$");
  await expect(ed.locator(".katex").first()).toBeVisible();
  await ed.getByRole("textbox", { name: "נושא" }).fill("תיקונים");
  await page.keyboard.press("Control+Enter");
  await expect(ed).toHaveCount(0);
  await expect(stage.locator(".face").first()).toContainText("שאלה מתוקנת");
  await expect(stage).toContainText("תיקונים");
  await expect.poll(async () => (await cards(page)).some((c) => c.front === "שאלה מתוקנת $x^2$" && c.tags?.[0] === "תיקונים")).toBe(true);
  // Keys typed in the editor did not grade anything; now to the end.
  for (let i = 0; i < total; i++) { await page.keyboard.press("Space"); await expect(stage.locator(".flip.on")).toBeVisible(); await page.keyboard.press("3"); if (i < total - 1) await expect(bar).toHaveAttribute("aria-valuenow", String(i + 1)); }
  const end = page.locator("[data-session-done]");
  await expect(end).toBeVisible();
  await expect(end).toContainText(`${Math.round((total / (total + 1)) * 100)}%`);
  await end.getByRole("button", { name: "חזרה רק על מה ששכחתי" }).click();
  const cram = page.locator("[data-stage=cram]");
  await expect(cram.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "1");
  await page.keyboard.press("Space"); await page.keyboard.press("2");
  await expect(page.locator("[data-session-done]")).toContainText("100%");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-stage]")).toHaveCount(0);
  await expect(deck.getByRole("button", { name: "התחלת תרגול" })).toHaveCount(0);
  await expect(page.locator("[data-due-today] .hero-n")).toHaveText(String(due - total));
  expect(errors).toEqual([]);
});

test("decks: search inside cards, add one from the menu, cram asks which", async ({ page, errors }) => {
  await enterDemo(page);
  await go(page, "#/cards");
  await page.getByRole("searchbox").fill("aliasing");
  await expect(page.locator("[data-found-cards] li")).toHaveCount(1);
  await page.getByRole("searchbox").fill("");
  const deck = page.locator("[data-tool-course]").filter({ hasText: "פיזיקה 1" });
  await deck.getByRole("button", { name: "הוספת כרטיסייה" }).click();
  const box = page.getByRole("dialog");
  await box.getByRole("textbox").first().fill("החוק השני של ניוטון");
  await box.getByRole("textbox").nth(1).fill("$F=ma$");
  await page.keyboard.press("Control+Enter");
  await expect.poll(async () => (await cards(page)).some((c) => c.back === "$F=ma$")).toBe(true);
  await page.keyboard.press("Escape");
  await expect(deck.getByRole("button", { name: "התחלת תרגול" })).toBeVisible();
  await deck.getByRole("button", { name: "מצב \"המבחן מחר\"" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /כולן/ }).click();
  await expect(page.locator("[data-stage=cram]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-stage]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  test("the grades stay at the bottom, nothing sticks out, and a card opens the note it came from", async ({ page, errors }) => {
    await enterDemo(page);
    await go(page, "#/cards");
    await expectNoOverflow(page, "decks");
    await page.getByRole("button", { name: "התחלת תרגול" }).first().tap(); // everything due, from all courses
    const stage = page.locator("[data-stage]");
    const note = stage.locator("[data-source-note]");
    for (let i = 0; i < 12 && !(await note.count()); i++) { await stage.locator(".flip-in").tap(); await stage.locator("[data-g=good]").tap(); await page.waitForTimeout(250); }
    await stage.getByRole("button", { name: "הצגת התשובה" }).tap();
    const foot = await stage.locator("[data-g=easy]").boundingBox();
    expect(foot!.height).toBeGreaterThanOrEqual(44); expect(foot!.y).toBeGreaterThan(600); expect(foot!.y + foot!.height).toBeLessThanOrEqual(812);
    expect(await stage.evaluate((e) => [...e.querySelectorAll("*")].some((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1) && !x.closest(".katex,pre"); }))).toBe(false);
    await note.tap();
    await expect(page).toHaveURL(/#\/notebooks\/.*demo-note-/);
    await expect(page.locator("[data-stage]")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
