/** Shared links in a browser inside another app: storage blocked, no clipboard, printing that fails, links cut in the middle. */
import type { Page } from "@playwright/test";
import { encodeItem } from "../src/share/codec";
import type { SharedItem } from "../src/share/payload";
import { expect, expectNoOverflow, test } from "./fixtures";

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.20.80";
test.use({ viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true, locale: "he-IL", userAgent: UA });

const deck: SharedItem = { v: 1, t: "deck", title: "מבני נתונים", cards: [{ f: "מה זה AVL?", b: "עץ מאוזן" }] };
const quiz: SharedItem = { v: 1, t: "quiz", title: "בוחן קצר", qs: [{ q: "כמה זה 2+2?", options: ["3", "4"], answer: 1 }] };
const sheet: SharedItem = { v: 1, t: "cheatsheet", title: "דף נוסחאות", cols: 2, pt: 8, dir: "rtl", titles: true, groups: [{ unit: "יחידה 1", notes: [{ title: "נגזרות", body: "$(x^2)'=2x$" }] }] };

/** Reading `localStorage` itself throws, as with all site data blocked. */
async function locked(page: Page) {
  await page.addInitScript(() => {
    for (const k of ["localStorage", "sessionStorage"]) Object.defineProperty(window, k, { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    window.print = () => { throw new Error("no printing here"); };
  });
}

test("a deck, a quiz and a sheet work with storage, clipboard and printing blocked", async ({ page, errors }) => {
  await locked(page);
  await page.goto(`./#/s/u/${await encodeItem(deck)}`);
  await page.getByText("מה זה AVL?").click();
  await expect(page.getByText("עץ מאוזן")).toBeVisible();
  await expectNoOverflow(page, "deck");
  await page.getByRole("button", { name: /שמירה בחברותא שלי/ }).click();
  await expect(page.getByText(/הדפדפן הזה לא מאפשר לשמור/)).toBeVisible();
  await expect(page.getByText("מבני נתונים").first()).toBeVisible(); // still there, nothing lost

  const q = await encodeItem(quiz), s = await encodeItem(sheet);
  await page.evaluate((h) => { location.hash = h; }, `#/s/u/${q}`);
  await page.getByRole("radio", { name: "4" }).click();
  await page.getByRole("button", { name: /סיום|לתוצאה/ }).click();
  await expect(page.getByRole("link", { name: /וואטסאפ|אתגר/ })).toHaveAttribute("href", /^https:\/\/wa\.me\//);

  await page.evaluate((h) => { location.hash = h; }, `#/s/u/${s}`);
  await expect(page.getByText("נגזרות").first()).toBeVisible();
  await page.getByRole("button", { name: /הדפסה/ }).first().click();
  await expectNoOverflow(page, "sheet");
  expect(errors).toEqual([]);
});

test("a long link opens whole; one that was cut says so", async ({ page, errors }) => {
  const cards = Array.from({ length: 120 }, (_, i) => ({ f: `שאלה ${i} ${Math.sin(i)}`, b: `תשובה ${i} ${Math.cos(i)}` }));
  const p = await encodeItem({ ...deck, title: "חבילה גדולה", cards } as SharedItem);
  expect(p.length).toBeGreaterThan(3000);
  await page.goto(`./#/s/u/${p}`);
  await expect(page.getByText("חבילה גדולה").first()).toBeVisible();
  await expect(page.getByText(/120/).first()).toBeVisible();
  await page.evaluate((h) => { location.hash = h; }, `#/s/u/${p.slice(0, p.length / 2)}`);
  await expect(page.getByRole("button", { name: /מה זה חברותא|מה זה/ })).toBeVisible();
  await expect(page.getByText("חבילה גדולה")).toHaveCount(0);
  expect(errors).toEqual([]);
});
