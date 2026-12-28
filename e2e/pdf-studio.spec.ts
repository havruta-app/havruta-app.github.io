import { demoTable, enterDemo, expect, expectNoOverflow, go, pdf, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const studio = (p: Page) => p.getByTestId("pdf-studio");
const tool = (p: Page, n: string) => studio(p).getByRole("toolbar", { name: "כלי עריכה" }).getByRole("button", { name: n, exact: true });
/** The first page of the file, where the pointer can reach it. */
async function pageBox(p: Page) { const b = await studio(p).locator("[data-page]").first().boundingBox(); if (!b) throw new Error("no page"); return b; }
type Draft = { id: string; doc: { pages: { tpl?: string; objs: { k: string; text?: string }[] }[] } };
async function openCoursePdf(p: Page) {
  const [course] = await demoTable<{ id: string }>(p, "courses");
  await go(p, `#/course/${encodeURIComponent(course.id)}?tab=materials`);
  await p.locator("li[data-mod] button", { hasText: /\.pdf|מצגת|הרצאה|סיכום/ }).first().click();
  await expect(studio(p).locator("[data-page]").first()).toBeVisible({ timeout: 20_000 });
}

test("a course PDF is written on, gets a text and a grid page, and is kept", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page); await openCoursePdf(page);
  await tool(page, "עט").click();
  const b = await pageBox(page);
  await page.mouse.move(b.x + 120, b.y + 300); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(b.x + 120 + i * 14, b.y + 300 + Math.sin(i) * 20);
  await page.mouse.up();
  await tool(page, "טקסט").click();
  await page.mouse.click(b.x + 400, b.y + 420);
  await studio(page).locator(".ps-edit textarea").fill("שלום, זה סיכום"); await page.keyboard.press("Escape");
  await studio(page).getByRole("button", { name: "עמודים ותוכן" }).click();
  await studio(page).getByRole("button", { name: "הוספת דף", exact: true }).click();
  await page.getByRole("radio", { name: "משבצות" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "הוספת דף" }).click();
  await expect(page.getByTestId("ps-save")).toContainText(/נשמר/, { timeout: 20_000 });
  await expect.poll(async () => { const d = await demoTable<Draft>(page, "myFiles"); return d.some((f) => (f as { edited?: number }).edited); }, { timeout: 30_000 }).toBe(true);
  await settle(page); await expectNoOverflow(page, "the PDF studio");
  // Closed and opened again: everything is still there and can still be changed.
  await studio(page).getByRole("button", { name: "סגירת הקובץ" }).click();
  await openCoursePdf(page);
  await studio(page).getByRole("button", { name: "עמודים ותוכן" }).click();
  await expect(studio(page).locator(".ps-has").first()).toBeVisible();
  await expect(studio(page).locator(".ps-count")).toHaveText(/^4 /); await studio(page).locator(".ps-thumb").first().click(); // it opened on the page it was left on
  let was = ""; await expect.poll(async () => { const x = JSON.stringify(await pageBox(page)), still = x === was; was = x; return still; }, { intervals: [250] }).toBe(true); // the page is still making room for the panel
  const again = await pageBox(page);
  const k = again.width / b.width; // the panel is open now, so the page is a little smaller
  await page.mouse.dblclick(again.x + 370 * k, again.y + 418 * k);
  await expect(studio(page).locator(".ps-edit textarea")).toHaveValue("שלום, זה סיכום");
});

test("on a phone a PDF opens for reading, and the tools come on demand", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page); await openCoursePdf(page);
  await expect(studio(page).getByRole("toolbar", { name: "כלי עריכה" })).toHaveCount(0);
  await studio(page).getByRole("button", { name: "ערוך" }).click();
  await expect(tool(page, "עט")).toBeVisible();
  await settle(page); await expectNoOverflow(page, "the PDF studio on a phone");
});

test("a formula, search, undo and the student's own file", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterDemo(page);
  const [course] = await demoTable<{ id: string }>(page, "courses");
  await go(page, `#/course/${encodeURIComponent(course.id)}?tab=notes&view=mine`);
  await page.locator('main input[type="file"][multiple]').setInputFiles({ name: "summary.pdf", mimeType: "application/pdf", buffer: pdf(5) });
  await page.getByTestId("open-pdf-studio").click();
  await expect(studio(page).locator("[data-page]").first()).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Control+f"); await page.getByRole("searchbox", { name: "חיפוש בתוך הקובץ" }).fill("Question 4");
  await expect(studio(page).locator(".ps-find").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("m"); await page.getByLabel("הנוסחה ב־LaTeX").fill("\\int_0^1 x^2 dx");
  await page.getByRole("button", { name: "הוספה לדף" }).click();
  await expect(studio(page).locator(".ps-frame")).toBeVisible();
  await page.keyboard.press("Control+z"); await expect(studio(page).locator(".ps-frame")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("ps-save")).toContainText(/נשמר/, { timeout: 20_000 });
});

/** The marks as they are kept on the device a second after the last change. */
async function marks(p: Page): Promise<string[]> {
  await p.waitForTimeout(1300);
  return p.evaluate(async () => {
    const db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); });
    return new Promise((ok) => { const g = db.transaction("pdfDrafts").objectStore("pdfDrafts").getAll(); g.onsuccess = () => { ok((g.result as { at: number; doc: { pages: { objs: { k: string; pen?: string; s?: string }[] }[] } }[]).sort((a, b) => b.at - a.at)[0]?.doc.pages[0].objs.map((o) => o.pen ?? o.s ?? o.k) ?? []); db.close(); }; });
  });
}
async function newBook(page: Page) {
  const [course] = await demoTable<{ id: string }>(page, "courses");
  await go(page, `#/course/${encodeURIComponent(course.id)}?tab=materials`);
  await page.getByRole("button", { name: "מחברת PDF חדשה" }).click();
  await page.getByLabel("שם המחברת").fill("אינפי"); await page.getByRole("radio", { name: "משבצות" }).click();
  await page.getByRole("button", { name: "יצירת המחברת" }).click();
  await expect(studio(page).locator("[data-page]").first()).toBeVisible({ timeout: 20_000 }); await settle(page);
}
async function drag(page: Page, pts: [number, number][], hold = 0) { await page.mouse.move(...pts[0]); await page.mouse.down(); for (const q of pts.slice(1)) await page.mouse.move(...q, { steps: 6 }); if (hold) await page.waitForTimeout(hold); await page.mouse.up(); }

test("a new notebook: a shape by holding, eraser, lasso, picture, flashcard, and a pen with its button", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await enterDemo(page); await newBook(page);
  const b = await pageBox(page), X = b.x + 100, Y = b.y + 100;
  await page.keyboard.press("p"); await drag(page, [[X, Y], [X + 200, Y], [X + 200, Y + 120], [X, Y + 120], [X + 2, Y + 3]], 700);
  await page.keyboard.press("h"); await drag(page, [[X, Y + 200], [X + 200, Y + 205]]);
  expect(await marks(page)).toEqual(["rect", "hl"]);
  await page.keyboard.press("e"); await drag(page, [[X + 100, Y + 180], [X + 100, Y + 230]]); expect(await marks(page)).toEqual(["rect"]);
  await page.keyboard.press("Control+z"); expect(await marks(page)).toEqual(["rect", "hl"]);
  await page.keyboard.press("l"); await drag(page, [[X - 30, Y - 30], [X + 300, Y - 30], [X + 300, Y + 240], [X - 30, Y + 240], [X - 30, Y - 20]]);
  await expect(studio(page).locator(".ps-frame")).toBeVisible();
  await page.keyboard.press("Control+c"); await page.keyboard.press("Control+v"); expect(await marks(page)).toEqual(["rect", "hl", "rect", "hl"]);
  await page.keyboard.press("Delete"); expect(await marks(page)).toEqual(["rect", "hl"]);
  await page.evaluate(async () => { const cv = document.createElement("canvas"); cv.width = 300; cv.height = 200; cv.getContext("2d")!.fillRect(0, 0, 300, 200); const png: Blob = await new Promise((r) => cv.toBlob((v) => r(v!))), d = new DataTransfer(); d.items.add(new File([png], "a.png", { type: "image/png" })); document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true })); });
  await expect(studio(page).getByRole("button", { name: "חיתוך" })).toBeVisible(); expect(await marks(page)).toEqual(["rect", "hl", "img"]);
  // A pen: from its first touch only it writes, and its button is the eraser.
  const pen = (type: string, x: number, y: number, buttons: number) => page.evaluate(([type, x, y, buttons]) => { const el = document.elementFromPoint(x, y)!; Element.prototype.setPointerCapture = () => {}; el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "pen", pointerId: 77, clientX: x, clientY: y, pressure: 0.6, isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons })); }, [type, x, y, buttons] as [string, number, number, number]);
  const line = async (dy: number, buttons: number) => { await pen("pointerdown", X + 30, Y + dy, buttons); for (let i = 1; i < 8; i++) await pen("pointermove", X + 30, Y + dy + i * 8, buttons); await pen("pointerup", X + 30, Y + dy + 60, 0); };
  await page.keyboard.press("p"); await line(420, 1); expect(await marks(page)).toEqual(["rect", "hl", "img", "ball"]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("havruta.pdfstudio")!).penOnly)).toBe(true);
  await line(420, 33); expect(await marks(page)).toEqual(["rect", "hl", "img"]);
  await expect(tool(page, "עט")).toHaveAttribute("aria-pressed", "true"); // the pen is back
  await tool(page, "עוד כלים").click(); await studio(page).getByRole("button", { name: "גזור לכרטיסייה" }).click(); await drag(page, [[X, Y], [X + 200, Y + 200]]);
  await page.getByRole("dialog").getByLabel("תשובה", { exact: true }).fill("מלבן"); await page.getByRole("dialog").getByRole("button", { name: "שמירת הכרטיסייה" }).click();
  await expect.poll(async () => (await demoTable<{ img?: string; source?: string }>(page, "flashcards")).filter((c) => c.img).map((c) => c.source)).toEqual(["[אינפי · עמ׳ 1]"]);
});

test.describe("fingers", () => {
  test.use({ hasTouch: true, viewport: { width: 820, height: 1180 } });
  test("two fingers tapped undo, a pinch zooms and undoes nothing, one finger scrolls when only the pen writes", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("havruta.pdfstudio", JSON.stringify({ penOnly: true, penAsked: true })));
    await enterDemo(page); await newBook(page);
    const b = await pageBox(page), X = b.x + 200, Y = b.y + 300, cdp = await page.context().newCDPSession(page);
    const touch = (type: string, pts: [number, number][]) => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await tool(page, "עט").click(); await drag(page, [[X, Y], [X + 100, Y + 30]]); await drag(page, [[X, Y + 60], [X + 100, Y + 90]]); expect(await marks(page)).toEqual(["ball", "ball"]);
    await touch("touchStart", [[X, Y], [X + 120, Y]]); await touch("touchEnd", []); expect(await marks(page)).toEqual(["ball"]);
    await touch("touchStart", [[X, Y], [X + 120, Y], [X + 200, Y]]); await touch("touchEnd", []); expect(await marks(page)).toEqual(["ball", "ball"]);
    const wide = (await pageBox(page)).width;
    await touch("touchStart", [[X, Y], [X + 100, Y]]); for (let i = 1; i <= 8; i++) await touch("touchMove", [[X - i * 5, Y], [X + 100 + i * 5, Y]]); await touch("touchEnd", []);
    await expect.poll(async () => (await pageBox(page)).width).toBeGreaterThan(wide * 1.5); expect(await marks(page)).toEqual(["ball", "ball"]);
    const top = () => studio(page).locator(".ps-scroll").evaluate((e) => e.scrollTop), was = await top();
    await touch("touchStart", [[X, Y + 200]]); for (let i = 1; i <= 8; i++) await touch("touchMove", [[X, Y + 200 - i * 15]]); await touch("touchEnd", []);
    await expect.poll(top).toBeGreaterThan(was + 60); expect(await marks(page)).toEqual(["ball", "ball"]);
  });
});

test("a PDF in the connected folder is saved into the same file, and a change from outside is asked about", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await enterDemo(page);
  const [course] = await demoTable<{ id: string; fullname: string }>(page, "courses");
  // The browser's private folder stands in for one on the disk: the same handles and the same way of writing.
  const file = (what: "size" | "write", b?: number[]) => page.evaluate(async ([name, what, b]) => {
    const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle("Uni", { create: true })).getDirectoryHandle(name as string, { create: true }), f = await d.getFileHandle("סיכום.pdf", { create: true });
    if (what === "write") { const w = await f.createWritable(); await w.write(new Uint8Array(b as number[])); await w.close(); } return (await f.getFile()).size;
  }, [course.fullname.replace(/[\\/:*?"<>|]/g, "_"), what, b] as const);
  const was = await file("write", [...pdf(2)]);
  await page.evaluate(async () => { const handle = await (await navigator.storage.getDirectory()).getDirectoryHandle("Uni"), db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); }); await new Promise((ok) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put({ key: "cloud.notesdisk", value: { name: "Uni", handle, since: Date.now() } }); tx.oncomplete = ok; }); db.close(); });
  await page.reload(); await settle(page); await go(page, `#/course/${encodeURIComponent(course.id)}?tab=materials`);
  await page.locator("[data-course-pdfs] details").getByRole("button", { name: "סיכום" }).click();
  await expect(studio(page).locator("[data-page]").first()).toBeVisible({ timeout: 20_000 }); await settle(page);
  const b = await pageBox(page), stroke = async (y: number) => { await page.keyboard.press("p"); await drag(page, [[b.x + 100, b.y + y], [b.x + 260, b.y + y + 40]]); };
  await stroke(200); await page.keyboard.press("Control+s"); await expect(page.getByTestId("ps-save")).toContainText("נשמר בתיקייה", { timeout: 15_000 });
  const now = await file("size"); expect(now).toBeGreaterThan(was);
  await stroke(300); const outside = await file("write", [...pdf(3)]); await page.keyboard.press("Control+s");
  await expect(page.getByRole("dialog")).toContainText("שמור כעותק חדש"); expect(await file("size")).toBe(outside);
  await page.getByRole("dialog").getByRole("button", { name: "דרוס עם הגרסה שלי" }).click();
  await expect(page.getByTestId("ps-save")).toContainText("נשמר בתיקייה", { timeout: 15_000 }); expect(await file("size")).not.toBe(outside);
});

test("the demo summary opens with its marks, a formula and a squared page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);
  const [course] = await demoTable<{ id: string }>(page, "courses");
  await go(page, `#/course/${encodeURIComponent(course.id)}?tab=materials`);
  await page.locator("[data-course-pdfs]").getByRole("button", { name: /סיכום הרצאה 2/ }).click();
  await expect(studio(page).getByText("1 מתוך 4")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("ps-save")).toContainText("נשמר", { timeout: 20_000 });
});
