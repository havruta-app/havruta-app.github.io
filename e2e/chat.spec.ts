import { demoTable, enterDemo, expect, go, settle, test, type Lang } from "./fixtures";
import type { Page } from "@playwright/test";

const SHOTS = process.env.CHAT_SHOTS;
const T = {
  he: { ask: "הסבר עצי AVL", ai: "שאלה ל-AI", note: "למחברת", cards: "כרטיסיות", more: "עוד", quiz: "קוויז מהתשובה", task: "משימה ביומן", stop: "עצירה", edit: "עריכת השאלה", hist: "שיחות קודמות", from: "עונה לפי" },
  en: { ask: "Explain AVL trees", ai: "Ask AI", note: "To notebook", cards: "Flashcards", more: "More", quiz: "Quiz from this answer", task: "Calendar task", stop: "Stop", edit: "Edit the question", hist: "Past chats", from: "Answers from" },
};
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const askPanel = async (page: Page, l: Lang, text = T[l].ask) => { const p = page.locator("[data-chat]").last(); await p.locator("textarea").fill(text); await p.locator("textarea").press("Enter"); return p; };
const done = (page: Page, n = 1) => expect(page.locator("[data-answer]")).toHaveCount(n, { timeout: 15_000 });

for (const [name, size, lang, dark] of [["phone-he", { width: 375, height: 812 }, "he", false], ["phone-en-dark", { width: 360, height: 780 }, "en", true], ["desktop-he-dark", { width: 1440, height: 900 }, "he", true], ["desktop-en", { width: 1440, height: 900 }, "en", false]] as const) {
  test(`assistant answers, cites and makes things: ${name}`, async ({ page, errors }) => {
    const outside: string[] = [];
    page.on("request", (r) => { if (/anthropic|openai|googleapis\.com\/v1/.test(r.url())) outside.push(r.url()); });
    await page.setViewportSize(size);
    await enterDemo(page, { lang, dark });
    await go(page, `#/course/${await page.evaluate(async () => { const dbs = indexedDB.open("HavrutaDemoDB"); return new Promise<string>((ok) => { dbs.onsuccess = () => { const q = dbs.result.transaction("studyDocs").objectStore("studyDocs").getAll(); q.onsuccess = () => ok(encodeURIComponent(q.result[0].courseId)); }; }); })}?tab=ai`);
    const t = T[lang];
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-0start.png` });
    const p = await askPanel(page, lang);
    await done(page); await settle(page, 200);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-1answer.png` });
    expect(await wide(page)).toBeLessThanOrEqual(0);
    // a label opens the exact page
    const pill = p.locator("[data-answer] button bdi").first();
    await expect(pill).toContainText(/AVL/);
    await pill.click();
    await expect(page.locator("mark, [data-cite-mark]").first()).toBeVisible();
    await page.keyboard.press("Escape");
    // note
    await p.getByRole("button", { name: t.note, exact: true }).click();
    await expect.poll(() => page.evaluate(async () => { const d = indexedDB.open("HavrutaDemoDB"); return new Promise<number>((ok) => { d.onsuccess = () => { const q = d.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => ok(q.result.filter((n) => n.tags?.includes("AI")).length); }; }); })).toBe(1);
    // cards
    await p.locator("[data-answer]").getByRole("button", { name: t.cards, exact: true }).click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.locator("li")).toHaveCount(4, { timeout: 10_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-2cards.png` });
    await page.keyboard.press("Escape");
    // quiz, playable
    await p.locator("[data-answer]").getByRole("button", { name: t.more, exact: true }).click();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-3more.png` });
    await page.getByRole("menuitem", { name: t.quiz }).click();
    await dlg.getByRole("radio").first().click();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-4quiz.png` });
    await page.keyboard.press("Escape");
    // task
    await p.locator("[data-answer]").getByRole("button", { name: t.more, exact: true }).click();
    await page.getByRole("menuitem", { name: t.task }).click();
    await expect(dlg.locator("input").first()).not.toHaveValue("");
    await page.keyboard.press("Escape");
    // sources
    await p.getByRole("button", { name: new RegExp(t.from) }).click();
    await settle(page, 200);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-5sources.png` });
    expect(await wide(page)).toBeLessThanOrEqual(0);
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("panel: opens over grades, stops, edits, keeps history and the draft", async ({ page, errors }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page);
  await go(page, "#/grades");
  await page.getByRole("button", { name: T.he.ai }).click();
  const panel = page.locator("[data-ask-panel]");
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(Math.round(box.height)).toBe(812); expect(Math.round(box.width)).toBe(375);
  const send = panel.locator("form textarea");
  const area = (await send.boundingBox())!;
  expect(area.y + area.height).toBeLessThan(812);
  expect(await send.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  await settle(page, 300);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-grades.png` });
  await askPanel(page, "he");
  await expect(panel.locator("[data-writing]")).toBeVisible(); // stop in the middle of an answer
  await panel.getByRole("button", { name: T.he.stop }).click();
  await done(page);
  await expect(panel.locator("[data-answer]")).toContainText("נעצרה");
  await panel.getByRole("button", { name: T.he.edit }).click();
  await send.fill("ספר על דייקסטרה"); await send.press("Enter");
  await expect(panel.locator("[data-answer]")).toContainText("דייקסטרה", { timeout: 15_000 });
  await done(page);
  await expect(panel.getByRole("button", { name: T.he.stop })).toHaveCount(0);
  await send.fill("טיוטה");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: T.he.ai }).click();
  await expect(send).toHaveValue("טיוטה");
  await done(page);
  await panel.getByRole("button", { name: T.he.hist }).click();
  await expect(panel.locator("li")).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-history.png` });
  expect(errors).toEqual([]);
});

test("help: an unsure answer leads to the assistant, whose label leads back into the app", async ({ page, errors }) => {
  await enterDemo(page);
  await page.evaluate(() => dispatchEvent(new CustomEvent("havruta:ask", { detail: { place: "help", seed: "איך מסתירים קורס?" } })));
  const panel = page.locator("[data-ask-panel]");
  await panel.locator("textarea").press("Enter");
  await done(page);
  const pill = panel.locator("[data-answer] button bdi").first();
  await expect(pill).toContainText("הסתרת קורס");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-help.png` });
  await pill.click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/courses/);
  expect(errors).toEqual([]);
});

test("dialogs over the panel close one at a time, and a deleted chat stays deleted", async ({ page, errors }) => {
  await enterDemo(page);
  await page.evaluate(() => dispatchEvent(new CustomEvent("havruta:ask", { detail: { place: "general" } })));
  const panel = page.locator("[data-ask-panel]");
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest("[data-ask-panel]"))).toBe(true);
  await askPanel(page, "he");
  await done(page);
  await panel.locator("[data-answer]").getByRole("button", { name: T.he.more, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0); await expect(panel).toBeVisible();
  await panel.locator("[data-answer] button bdi").first().click();
  await expect(page.getByRole("dialog")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1); await expect(panel).toBeVisible();
  // delete it while a new answer is on its way
  await panel.locator("textarea").fill("ספר על דייקסטרה"); await panel.locator("textarea").press("Enter");
  await panel.getByRole("button", { name: T.he.hist }).click();
  await panel.getByRole("button", { name: /^מחיקה: / }).click();
  await page.waitForTimeout(1200);
  await expect(panel.locator("li")).toHaveCount(0);
  await expect(panel.locator("[data-answer]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const [name, width, blocked] of [["phone", 375, false], ["phone, copying blocked", 375, true], ["desktop", 1440, false]] as const) {
  test(`the material with a ready question, for another chat: ${name}`, async ({ page, context, errors }) => {
    if (blocked) await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
    else await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize({ width, height: 850 });
    await enterDemo(page);
    const id = (await demoTable<{ id: string; moodleId: number }>(page, "courses")).sort((a, b) => a.moodleId - b.moodleId)[0].id;
    await go(page, `#/course/${encodeURIComponent(id)}?tab=ai`);
    await page.getByText("להעתיק לצ'אט אחר").click();
    const hand = page.locator("[data-hand-off]");
    await hand.getByRole("button", { name: /הסבר מושג/ }).click();
    await expect(hand).toContainText("כתבו קודם את המושג");
    await page.locator("[data-chat] textarea[enterkeyhint]").fill("עץ AVL");
    await hand.getByRole("button", { name: /הסבר מושג/ }).click();
    await expect(hand.getByRole("link", { name: /ChatGPT/ })).toHaveAttribute("href", "https://chatgpt.com/");
    const text = hand.locator("textarea");
    await expect(text).toHaveValue(/^הסבר לי את המושג "עץ AVL"[\s\S]+AVL/);
    if (blocked) await expect(text).toBeVisible();
    else expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "")).toBe(await text.inputValue());
    expect(await wide(page)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
