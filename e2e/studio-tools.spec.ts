/** The writing studio as a tablet has it: windows that close by themselves, pens, held shapes, axes, the ruler, erasing, choosing and the writing pad. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

type Mark = { k: string; pen?: string; calli?: boolean; s?: string; g?: string; c: string; w: number; h?: number; x?: number; y?: number; pts?: number[] };
const studio = (p: Page) => p.getByTestId("pdf-studio"), tool = (p: Page, id: string) => studio(p).locator(`.ps-tools [data-tool-id="${id}"]`), aid = (p: Page, id: string) => studio(p).locator(`.ps-tools [data-aid="${id}"]`);
const box = async (p: Page) => (await studio(p).locator("[data-page]").first().boundingBox())!;
/** The marks of the first page, a second after the last change. */
async function marks(p: Page): Promise<Mark[]> {
  await p.waitForTimeout(1200);
  return p.evaluate(async () => {
    const db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); });
    return new Promise((ok) => { const g = db.transaction("pdfDrafts").objectStore("pdfDrafts").getAll(); g.onsuccess = () => { ok((g.result as { at: number; doc: { pages: { objs: Mark[] }[] } }[]).sort((a, b) => b.at - a.at)[0]?.doc.pages[0].objs ?? []); db.close(); }; });
  });
}
async function open(page: Page, width = 1180, height = 820) {
  await page.setViewportSize({ width, height }); await enterDemo(page); await go(page, "#/notebooks/general"); await settle(page);
  await page.locator("[data-add]").click(); await page.getByRole("menuitem", { name: "דף כתיבה / PDF חדש" }).click(); await page.getByRole("dialog").getByRole("button", { name: "פתיחת הדף" }).click();
  await expect(studio(page).locator("[data-page]").first()).toBeVisible({ timeout: 20_000 }); await settle(page, 600);
}
async function drag(page: Page, pts: [number, number][], hold = 0) { await page.mouse.move(...pts[0]); await page.mouse.down(); for (const q of pts.slice(1)) await page.mouse.move(...q, { steps: 8 }); if (hold) await page.waitForTimeout(hold); await page.mouse.up(); }

test("pens: the window closes when the pen touches the page, favourites, and nothing is measured again while writing", async ({ page, errors }) => {
  await open(page); const b = await box(page), X = b.x + 80, Y = b.y + 80, opts = page.getByTestId("ps-opts");
  await page.keyboard.press("p"); await expect(tool(page, "pen")).toHaveAttribute("aria-pressed", "true"); await tool(page, "pen").click(); await expect(opts).toBeVisible(); await expect(page.getByTestId("ps-wave")).toBeVisible();
  const at = (await opts.boundingBox())!; expect(at.x).toBeGreaterThanOrEqual(0); expect(at.x + at.width).toBeLessThanOrEqual(1180); expect(at.y + at.height).toBeLessThanOrEqual(820);
  await opts.getByRole("radio", { name: "עט קליגרפיה" }).click(); await opts.getByRole("button", { name: "הוספה למועדפים" }).click();
  await drag(page, [[X, Y + 420], [X + 160, Y + 440]]); await expect(opts).toHaveCount(0); expect(await marks(page)).toMatchObject([{ k: "ink", pen: "fountain", calli: true }]); // the touch that closed it also wrote
  for (const [name, pen] of [["עיפרון", "pencil"], ["עט כדורי", "ball"], ["עט נובע", "fountain"]]) { await tool(page, "pen").click(); await opts.getByRole("radio", { name }).click(); await drag(page, [[X, Y], [X + 120, Y + 20]]); expect((await marks(page)).at(-1)).toMatchObject({ pen }); }
  const favs = page.getByTestId("ps-favs"), n = await favs.locator(".ps-fav").count(); await favs.locator(".ps-fav").last().click(); await expect(favs.locator(".ps-fav").last()).toHaveAttribute("aria-pressed", "true");
  await drag(page, [[X, Y + 60], [X + 120, Y + 90]]); expect((await marks(page)).at(-1)).toMatchObject({ calli: true });
  await favs.getByRole("button", { name: "עריכת המועדפים" }).click(); await favs.locator(".ps-fav-edit").last().getByRole("button").last().click(); await expect(favs.locator(".ps-fav")).toHaveCount(n - 1); await favs.getByRole("button", { name: "עריכת המועדפים" }).click();
  await favs.getByRole("button", { name: "הסתרת העטים המועדפים" }).click(); await expect(page.getByTestId("ps-favs-tab")).toBeVisible(); await page.getByTestId("ps-favs-tab").click(); await expect(favs).toBeVisible();
  // While the pen moves: the page is not drawn again, nothing asks where things are, and React does nothing.
  await page.mouse.move(X, Y + 200); await page.mouse.down(); await page.mouse.move(X + 10, Y + 200);
  await page.evaluate(() => { const w = window as unknown as { asked: number; changed: number; look: MutationObserver }, own = Element.prototype.getBoundingClientRect; w.asked = 0; w.changed = 0; Element.prototype.getBoundingClientRect = function () { w.asked++; return own.call(this); }; w.look = new MutationObserver((l) => { w.changed += l.filter((m) => m.type === "childList").length; }); w.look.observe(document.querySelector(".ps-scroll")!, { subtree: true, childList: true }); });
  for (let i = 1; i <= 40; i++) await page.mouse.move(X + 10 + i * 6, Y + 200 + (i % 5) * 4); const cost = await page.evaluate(() => { const w = window as unknown as { asked: number; changed: number }; return [w.asked, w.changed]; }); await page.mouse.up();
  expect(cost).toEqual([0, 0]); expect((await marks(page)).at(-1)!.pts!.length).toBeGreaterThan(30); expect(errors).toEqual([]);
});

test("shapes: held and still followed by the pen, axes, and the ruler", async ({ page, errors }) => {
  await open(page); const b = await box(page), X = b.x + 90, Y = b.y + 90;
  await page.keyboard.press("p"); await page.mouse.move(X, Y); await page.mouse.down(); await page.mouse.move(X + 180, Y + 6, { steps: 10 }); await page.waitForTimeout(600); await page.mouse.move(X + 180, Y + 120, { steps: 6 }); await page.mouse.up();
  const l = (await marks(page)).at(-1)!; expect(l.s).toBe("line"); expect(Math.abs(l.h!)).toBeGreaterThan(60);
  await tool(page, "shape").click(); await tool(page, "shape").click(); await page.getByTestId("ps-opts").getByRole("radio", { name: "צירי X/Y, ארבעה רביעים" }).click(); await drag(page, [[X, Y + 160], [X + 200, Y + 320]]); expect((await marks(page)).at(-1)).toMatchObject({ s: "axes", g: "q4" });
  await page.keyboard.press("Escape"); await aid(page, "ruler").click(); const r = page.getByTestId("ps-ruler"); await expect(r).toBeVisible(); await r.locator(".ps-ruler-turn").focus(); await expect(r).toHaveAttribute("data-deg", "0");
  await page.keyboard.press("p"); const e = (await r.boundingBox())!, edge = e.y; await drag(page, [[X + 20, edge - 3], [X + 90, edge - 14], [X + 200, edge - 2]]); const s = (await marks(page)).at(-1)!, ys = s.k === "ink" ? s.pts!.filter((_, i) => i % 3 === 1) : [0, s.h!]; expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.6);
  await r.hover({ position: { x: 5, y: 5 }, force: true }).catch(() => {}); await r.locator(".ps-ruler-turn").hover(); await page.mouse.wheel(0, 100); await expect(r).toHaveAttribute("data-deg", "1"); await r.getByRole("button", { name: "הסתרת הסרגל" }).click(); await expect(r).toHaveCount(0); expect(errors).toEqual([]);
});

test("erasing only the marker, choosing, another style, levelling, and a whole page with undo", async ({ page, errors }) => {
  await open(page); const b = await box(page), X = b.x + 90, Y = b.y + 120, opts = page.getByTestId("ps-opts"), bubble = page.locator(".ps-bubble");
  await page.keyboard.press("p"); for (let i = 0; i < 6; i++) { const x = X + i * 34, y = Y + i * 5; await drag(page, [[x, y], [x + 4, y - 16], [x + 14, y - 14], [x + 18, y + 2]]); }
  await page.keyboard.press("h"); await drag(page, [[X - 10, Y], [X + 210, Y + 20]]); expect((await marks(page)).map((m) => m.pen)).toEqual([...Array(6).fill("ball"), "hl"]);
  await page.keyboard.press("e"); await tool(page, "eraser").click(); await opts.getByRole("switch", { name: "מחק מרקרים בלבד" }).click(); await drag(page, [[X + 60, Y - 40], [X + 60, Y + 50]]); expect((await marks(page)).map((m) => m.pen)).toEqual(Array(6).fill("ball"));
  await page.keyboard.press("l"); await tool(page, "lasso").click(); await opts.getByRole("radio", { name: "מלבן" }).click(); await drag(page, [[X - 30, Y - 40], [X + 260, Y + 60]]); await expect(bubble).toBeVisible();
  await bubble.getByRole("button", { name: "שינוי סגנון" }).click(); await bubble.locator(".ps-dot").nth(2).click(); const red = await marks(page); expect(new Set(red.map((m) => m.c)).size).toBe(1); expect(red[0].c).not.toBe("#0f172a");
  const low = (l: Mark[]) => l.map((m) => Math.max(...m.pts!.filter((_, i) => i % 3 === 1))), spread = (v: number[]) => Math.max(...v) - Math.min(...v), was = spread(low(red));
  await page.keyboard.press("l"); await drag(page, [[X - 30, Y - 60], [X + 260, Y + 80]]); await bubble.getByRole("button", { name: "יישור כתב יד" }).click(); expect(spread(low(await marks(page)))).toBeLessThan(was / 2);
  await page.keyboard.press("Escape"); await page.keyboard.press("e"); await tool(page, "eraser").click(); await opts.getByRole("switch", { name: "מחק מרקרים בלבד" }).click(); await opts.getByRole("button", { name: "מחיקת הכתוב בעמוד" }).click(); expect(await marks(page)).toEqual([]);
  await page.keyboard.press("Control+z"); expect(await marks(page)).toHaveLength(6); expect(errors).toEqual([]);
});

test("the zoom is locked, the writing pad moves on to the left, reading hides the tools, and all pages are on one screen", async ({ page, errors }) => {
  await open(page, 1024, 768); await expectNoOverflow(page, "studio on a tablet"); const wide = async () => (await box(page)).width, was = await wide(), scroll = page.getByTestId("ps-scroll");
  await aid(page, "lock").click(); await expect(page.getByTestId("ps-locked")).toBeVisible(); await scroll.hover(); await page.keyboard.down("Control"); await page.mouse.wheel(0, -400); await page.keyboard.up("Control"); await page.waitForTimeout(300); expect(await wide()).toBeCloseTo(was, 0);
  await page.getByTestId("ps-locked").click(); await page.keyboard.down("Control"); await page.mouse.wheel(0, -200); await page.keyboard.up("Control"); await expect.poll(wide).toBeGreaterThan(was + 5);
  await page.keyboard.press("p"); await aid(page, "easy").click(); const pad = page.getByTestId("ps-easy-pad"), region = page.getByTestId("ps-region"); await expect(pad).toBeVisible(); const x0 = await region.evaluate((e) => parseFloat((e as HTMLElement).style.left)), p = (await pad.boundingBox())!;
  await drag(page, [[p.x + p.width * 0.5, p.y + 40], [p.x + p.width * 0.4, p.y + 70]]); expect((await marks(page)).at(-1)).toMatchObject({ k: "ink" }); await drag(page, [[p.x + p.width * 0.12, p.y + 40], [p.x + p.width * 0.08, p.y + 70]]);
  await expect.poll(() => region.evaluate((e) => parseFloat((e as HTMLElement).style.left)), { timeout: 5000 }).toBeLessThan(x0 - 10); await page.getByRole("button", { name: "סגירת משטח הכתיבה" }).click(); await expect(pad).toHaveCount(0);
  const read = studio(page).getByRole("button", { name: "מצב קריאה" }); await read.click(); await expect(page.getByTestId("ps-toolbar")).toHaveCount(0); await expect(page.getByTestId("ps-favs")).toHaveCount(0); await read.click(); await expect(page.getByTestId("ps-toolbar")).toBeVisible();
  await studio(page).getByRole("button", { name: "עוד אפשרויות" }).click(); const menu = page.getByTestId("ps-menu"); await expect(menu).toBeVisible(); await menu.getByRole("radio", { name: "שני דפים" }).click(); await expect(page.locator('.ps-stage[data-flow="2"]')).toBeVisible();
  await studio(page).getByRole("button", { name: "עמודים ותוכן" }).click(); await expect(page.getByTestId("ps-panel")).toBeVisible(); await expectNoOverflow(page, "all pages"); expect(errors).toEqual([]);
});

test("the shelf: one tap for a new page, semesters, and saving that is turned on from the notice", async ({ page, errors }) => {
  await page.addInitScript(() => { const D = FileSystemDirectoryHandle.prototype as unknown as Record<string, unknown>; D.queryPermission = async () => "granted"; D.requestPermission = async () => "granted"; (window as unknown as Record<string, unknown>).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("Shelf-Test", { create: true }); });
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); const ids = (await demoTable<{ id: string }>(page, "courses")).map((c) => c.id).sort();
  await go(page, "#/notebooks"); await expect(page.locator("[data-group]")).toHaveCount(0); await expect(page.locator("[data-nudge]")).toHaveCount(0); // one semester: nothing to arrange
  await page.evaluate(async ([old, folder]) => { const db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); }); await new Promise((ok) => { const tx = db.transaction(["courses", "kv"], "readwrite"), s = tx.objectStore("courses"), g = s.get(old); g.onsuccess = () => s.put({ ...g.result, semester: "2025B" }); tx.objectStore("kv").put({ key: "cloud.notesfolder.links", value: [{ id: folder, name: "ישן" }] }); tx.oncomplete = ok; }); db.close(); }, [ids[0], "l1"]);
  await page.reload(); await settle(page); await go(page, "#/notebooks");
  const card = page.locator(`[data-book="${ids[0]}"]`); await expect(card).toBeVisible(); await page.locator('[data-sem="sem:2026A"]').click(); await expect(card).toHaveCount(0); await page.locator('[data-sem="sem:2025B"]').click(); await expect(page.locator("[data-books] > li")).toHaveCount(1); await page.locator('[data-sem="all"]').click();
  await page.locator("[data-group]").click(); const groups = page.locator("[data-sem-group]"); await expect(groups.first()).toHaveAttribute("data-sem-group", "2026A"); await expect(card).toHaveCount(0); await page.locator('[data-sem-group="2025B"] h2 button').click(); await expect(card).toBeVisible(); await expect(groups.last()).toHaveAttribute("data-sem-group", "personal");
  await page.locator("[data-new-book]").click(); await page.getByRole("dialog").getByRole("textbox").fill("סדנה"); await page.getByRole("dialog").getByRole("button", { name: "יצירת המחברת" }).click(); await expect(page.locator("[data-notebook]")).toBeVisible(); await go(page, "#/notebooks");
  await page.getByRole("button", { name: "אפשרויות: סדנה" }).click(); await page.getByRole("menuitem", { name: "שיוך לסמסטר" }).click(); await page.getByRole("dialog").getByRole("combobox").selectOption("2025B"); await page.getByRole("dialog").getByRole("button", { name: "שמירה" }).click(); await expect(page.locator('[data-sem-group="2025B"]')).toContainText("סדנה");
  // kept only here: said, and turned on with one click
  await expect(page.locator('[data-nudge="folder"]')).toBeVisible(); await expect(page.locator('[data-sync-pill="device"]')).toContainText("נשמר בחברותא בלבד"); await page.getByRole("button", { name: "הפעל שמירה וסנכרון מחברות עכשיו" }).click(); await expect(page.locator('[data-sync-pill="disk"]')).toBeVisible({ timeout: 15_000 }); await expect(page.locator("[data-nudge]")).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("Shelf-Test"), out: string[] = []; for await (const [n] of (d as unknown as { entries(): AsyncIterable<[string, unknown]> }).entries()) out.push(n); return out.length; }), { timeout: 15_000 }).toBeGreaterThan(0);
  await page.locator("[data-fab]").click(); await page.getByRole("menuitem", { name: "דף כתיבה חדש" }).click(); await expect(studio(page)).toBeVisible({ timeout: 20_000 }); expect(errors).toEqual([]);
});

test("the notice can be sent away, and the drawer of a phone leads to a folder", async ({ page, errors }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await enterDemo(page); await page.evaluate(async () => { const db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); }); await new Promise((ok) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put({ key: "cloud.notesfolder.links", value: [{ id: "l1", name: "ישן" }] }); tx.oncomplete = ok; }); db.close(); });
  await go(page, "#/notebooks"); await page.locator("[data-nudge-off]").click(); await expect(page.locator("[data-nudge]")).toHaveCount(0); await go(page, "#/home"); await go(page, "#/notebooks"); await expect(page.locator("[data-books-shelf]")).toBeVisible(); await expect(page.locator("[data-nudge]")).toHaveCount(0);
  await expectNoOverflow(page, "shelf on a phone"); const fab = (await page.locator("[data-fab]").boundingBox())!, nav = (await page.getByRole("navigation").last().boundingBox())!; expect(fab.y + fab.height).toBeLessThanOrEqual(812 - 50); expect(nav).toBeTruthy();
  await page.locator("[data-rail-toggle]").click(); const drawer = page.locator(".bk-drawer"); await expect(drawer).toBeVisible(); await drawer.locator("[aria-expanded]").first().click(); await drawer.locator("[data-rail-folder]").first().click(); await expect(page.locator("[data-notebook]")).toBeVisible(); await expect(page.locator("[data-into-folder]")).toBeVisible(); expect(errors).toEqual([]);
});

test("on a phone the bar of a text is on the screen and never over what is written", async ({ page, errors }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await enterDemo(page); await go(page, "#/notebooks/general"); await page.locator("[data-add]").click(); await page.getByRole("menuitem", { name: "דף כתיבה / PDF חדש" }).click(); await page.getByRole("dialog").getByRole("button", { name: "פתיחת הדף" }).click();
  await expect(studio(page).locator("[data-page]").first()).toBeVisible({ timeout: 20_000 }); await settle(page, 600); await page.getByRole("button", { name: "ערוך" }).click(); const b = await box(page), area = page.locator(".ps-edit textarea"), bar = page.locator(".ps-textbar-at");
  for (const y of [24, 260]) {
    await tool(page, "text").click(); if (await page.getByTestId("ps-opts").count()) await tool(page, "text").click(); await page.mouse.click(b.x + b.width * 0.6, b.y + y); await page.keyboard.type("שלום"); await expect(area).toBeVisible(); const w = (await bar.boundingBox())!, a = (await area.boundingBox())!;
    expect(w.x).toBeGreaterThanOrEqual(0); expect(w.x + w.width).toBeLessThanOrEqual(376); expect(w.y >= a.y + a.height || w.y + w.height <= a.y).toBe(true); expect(w.y).toBeGreaterThanOrEqual(44); await page.keyboard.press("Escape");
  }
  await expectNoOverflow(page, "a text on a phone"); expect(errors).toEqual([]);
});
