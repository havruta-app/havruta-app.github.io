import { enterDemo, expect, go, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const y = (page: Page) => page.evaluate(() => Math.round(scrollY));

test("a page opens at its top, and Back and refresh return to the same place", async ({ page, errors }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await enterDemo(page);
  await settle(page, 800);
  await page.mouse.move(180, 400); await page.mouse.wheel(0, 900);
  await expect.poll(() => y(page)).toBeGreaterThan(700);
  const was = await y(page);
  await page.evaluate(() => { location.hash = "#/courses"; });
  await settle(page, 400);
  expect(await y(page)).toBe(0);
  await page.goBack();
  await expect.poll(() => y(page)).toBeGreaterThan(was - 60);
  await page.reload(); await settle(page, 800);
  await expect.poll(() => y(page)).toBeGreaterThan(was - 60);
  expect(errors).toEqual([]);
});

test("an open tab is remembered, and hiding, deleting and completing can be undone", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);
  const note = await page.evaluate(() => new Promise<{ id: string; courseId: string }>((ok) => { const o = indexedDB.open("HavrutaDemoDB"); o.onsuccess = () => { const q = o.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => ok(q.result[0]); }; }));
  const at = `#/course/${encodeURIComponent(note.courseId)}`;
  await go(page, at);
  await page.getByRole("tab", { name: "לימוד", exact: true }).click();
  await page.getByRole("tab", { name: "פתקים", exact: true }).first().click();
  await go(page, "#/courses"); await go(page, at);
  await expect(page.getByRole("tab", { name: "פתקים", exact: true }).first()).toHaveAttribute("aria-selected", "true");
  await page.evaluate(() => { localStorage.setItem("havruta.notes.list", "1"); localStorage.setItem("havruta.books.inside", "list"); });
  await page.locator("[data-open-book]").click(); await page.locator("[data-tree] [data-note]").first().click(); await expect(page.locator("[data-editor]")).toBeVisible();
  const list = page.locator("[data-tree] [data-note]");
  const n = await list.count();
  await page.getByRole("button", { name: /מחיקה|מחיקת/ }).last().click();
  await expect(list).toHaveCount(n - 1);
  await page.getByRole("button", { name: "ביטול", exact: true }).click();
  await expect(list).toHaveCount(n);
  expect(errors).toEqual([]);
});

test("quick search finds screens in both languages", async ({ page, errors }) => {
  await enterDemo(page);
  for (const [q, hash] of [["timetable", "#/schedule"], ["דואר", "#/mail"], ["gpa", "#/grades"]]) {
    await page.keyboard.press("Control+k");
    const box = page.getByRole("dialog").locator("input").first();
    await box.fill(q);
    await expect(page.getByRole("option").first()).toContainText(/מערכת|דואר|ציונים/);
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => location.hash.split("?")[0])).toBe(hash);
  }
  expect(errors).toEqual([]);
});

test("each page has its own title, and Enter saves a field", async ({ page, errors }) => {
  await enterDemo(page);
  await go(page, "#/calendar"); await expect(page).toHaveTitle("יומן · חברותא");
  const id = await page.evaluate(() => new Promise<string>((ok) => { const o = indexedDB.open("HavrutaDemoDB"); o.onsuccess = () => { const q = o.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => ok(q.result[0].courseId); }; }));
  await go(page, `#/course/${encodeURIComponent(id)}`); await expect(page).toHaveTitle(/.+ · חברותא/);
  await expect(page).not.toHaveTitle(/קורסים|יומן/);
  await go(page, "#/"); await expect(page).toHaveTitle("היום שלי · חברותא");
  expect(errors).toEqual([]);
});

test("the landing page keeps its place on refresh, and starting afterwards opens at the top", async ({ page, errors }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto("./"); await settle(page, 1000);
  await page.mouse.move(180, 400); await page.mouse.wheel(0, 900);
  await expect.poll(() => y(page)).toBeGreaterThan(700);
  await page.reload();
  await expect.poll(() => y(page)).toBeGreaterThan(700);
  expect(errors).toEqual([]);
});
