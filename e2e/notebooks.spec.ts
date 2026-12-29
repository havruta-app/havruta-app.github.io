/** The notebooks as a place of their own: the shelf, a notebook's folders, dragging, and a folder on the computer that follows. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

type Note = { id: string; courseId: string; notebookId?: string; title: string; body: string; folder?: string; deleted?: boolean };
type File = { id: string; name: string; dir?: string; courseId: string; notebookId?: string; paper?: string };
const notes = async (page: Page) => (await demoTable<Note>(page, "notes")).filter((n) => !n.deleted), files = (page: Page) => demoTable<File>(page, "myFiles");
const add = async (page: Page, what: string) => { await page.locator("[data-add]").click(); await page.getByRole("menuitem", { name: what }).click(); };
const folder = async (page: Page, name: string) => { await add(page, "תיקייה חדשה"); await page.locator("[data-naming]").fill(name); await page.keyboard.press("Enter"); await expect(page.locator(`[data-folder$="${name}"]`)).toBeVisible(); };
/** Into a folder of the open notebook. */
const into = async (page: Page, path: string) => { await page.locator(`[data-inside] [data-folder="${path}"]`).click(); await expect(page.locator("[data-notebook] h1")).toHaveText(path.split("/").pop()!); };
/** The list beside an open note, as someone who called it once has it. */
const withList = (page: Page) => page.addInitScript(() => localStorage.setItem("havruta.notes.list", "1"));
const typeNote = async (page: Page, title: string, text: string) => { await add(page, "פתק חדש"); await page.getByRole("textbox", { name: "כותרת הפתק" }).fill(title); await page.keyboard.press("Enter"); await page.keyboard.type(text); await expect.poll(async () => (await notes(page)).find((n) => n.title === title)?.body).toBe(text); };
const newBook = async (page: Page, name: string) => { if (page.viewportSize()!.width < 768) { await page.locator("[data-fab]").click(); await page.getByRole("menuitem", { name: "מחברת חדשה" }).click(); } else await page.locator("[data-new-book]").click(); await page.getByRole("dialog").getByRole("textbox").fill(name); await page.getByRole("dialog").getByRole("button", { name: "יצירת המחברת" }).click(); await expect(page.locator("[data-notebook] h1")).toHaveText(name); };
const drag = (page: Page, from: Locator, to: Locator) => from.dragTo(to, { sourcePosition: { x: 30, y: 12 }, targetPosition: { x: 40, y: 12 } }).then(() => page.waitForTimeout(150));
/** A directory of the browser's own file system stands in for the one a person would pick. */
const computer = (page: Page) => page.addInitScript(() => {
  const D = FileSystemDirectoryHandle.prototype as unknown as Record<string, unknown>; D.queryPermission = async () => "granted"; D.requestPermission = async () => "granted";
  (window as unknown as Record<string, unknown>).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("Havruta-Notes", { create: true });
});
/** Every path in it, folders with a slash at the end. */
const paths = (page: Page) => page.evaluate(async () => { const out: string[] = [], walk = async (d: FileSystemDirectoryHandle, at: string) => { for await (const [n, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === "directory") { out.push(`${at}${n}/`); await walk(h as FileSystemDirectoryHandle, `${at}${n}/`); } else out.push(at + n); }; await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle("Havruta-Notes", { create: true }), ""); return out.sort(); });
const read = (page: Page, path: string) => page.evaluate(async (p) => { const parts = p.split("/"), name = parts.pop()!; let d = await (await navigator.storage.getDirectory()).getDirectoryHandle("Havruta-Notes"); for (const x of parts) d = await d.getDirectoryHandle(x); return (await (await d.getFileHandle(name)).getFile()).text(); }, path).catch(() => "");

for (const width of [375, 1440]) test(`the menu opens the shelf, and a notebook opens there and not in the course, ${width}px`, async ({ page, errors }) => {
  await page.setViewportSize({ width, height: 860 }); await enterDemo(page); await go(page, "#/notebooks");
  await expect(page.locator("[data-books-shelf]")).toBeVisible(); await expect(page.locator("[data-books] > li").first()).toBeVisible(); await expectNoOverflow(page, "shelf");
  const [title, pill] = [await page.locator("[data-books-shelf] h1").evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }), await page.locator("[data-sync-pill]").boundingBox()]; expect(title!.y + title!.height <= pill!.y + 1 || title!.x + title!.width <= pill!.x + 1 || pill!.x + pill!.width <= title!.x + 1, "the title and the sync button stand apart").toBe(true);
  for (const i of [0, 1]) { await page.locator(".bk-more").nth(i).click(); const m = (await page.getByRole("menu").boundingBox())!; expect(m.x).toBeGreaterThanOrEqual(0); expect(m.x + m.width).toBeLessThanOrEqual(width); await page.keyboard.press("Escape"); }
  const note = (await notes(page)).find((n) => n.id === "demo-note-2")!, card = page.locator(`[data-book="${note.courseId}"]`);
  await card.locator("a").click(); await expect(page).toHaveURL(new RegExp(`#/notebooks/${encodeURIComponent(note.courseId).replace(/%/g, "%")}`)); await expect(page.locator("[data-notebook]")).toBeVisible(); await expect(page.locator("[data-parts]")).toHaveCount(0);
  await page.locator('[data-note="demo-note-2"]').click(); await expect(page.locator('[data-editor="demo-note-2"]')).toBeVisible(); await expectNoOverflow(page, "notebook");
  await expect(page.locator("[data-tree]")).toHaveCount(0); await page.goBack(); await expect(page.locator("[data-to-course]")).toBeVisible();
  await page.locator("[data-to-course]").click(); await expect(page).toHaveURL(/#\/course\//);
  // and back from the course, by its own button
  await go(page, `#/course/${encodeURIComponent(note.courseId)}?tab=notes`); await page.getByRole("link", { name: "פתח מחברת הקורס ↗" }).click(); await expect(page.locator("[data-notebook]")).toBeVisible();
  await go(page, "#/cards"); await expect(page.locator("[data-tool-course]").first()).toBeVisible(); await page.getByRole("button", { name: "התחלת תרגול" }).first().click(); await expect(page.locator("[data-stage]")).toBeVisible(); await expect(page).toHaveURL(/#\/cards/);
  expect(errors).toEqual([]);
});

test("older addresses still lead to the same notes", async ({ page, errors }) => {
  await enterDemo(page); const n = (await notes(page)).find((x) => x.id === "demo-note-2")!, c = encodeURIComponent(n.courseId);
  await go(page, `#/course/${c}?tab=notes&note=demo-note-2`); await expect(page).toHaveURL(/#\/notebooks\/.*\/demo-note-2$/); await expect(page.locator('[data-editor="demo-note-2"]')).toBeVisible();
  await go(page, "#/notes?note=demo-note-general"); await expect(page).toHaveURL(/#\/notebooks\/general\/demo-note-general$/); await expect(page.locator('[data-editor="demo-note-general"]')).toBeVisible();
  await go(page, `#/course/${c}?tab=notes&sheet=1`); await expect(page.getByRole("button", { name: "חזרה לפתקים" })).toBeVisible(); await expect(page).not.toHaveURL(/sheet=1/);
  await go(page, "#/notes"); await expect(page.locator("[data-books-shelf]")).toBeVisible(); await expect(page).toHaveURL(/#\/notebooks$/);
  await go(page, "#/notebooks/general/demo-note-2"); await expect(page).toHaveURL(new RegExp(`#/notebooks/${c}/demo-note-2$`)); // it is in another notebook
  expect(errors).toEqual([]);
});

test("the shelf: search inside, filters, pin, color, rename, list and delete", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); await go(page, "#/notebooks");
  await newBook(page, "יומן מעבדה"); await typeNote(page, "ניסוי ראשון", "טיטרציה של חומצה"); const id = (await demoTable<{ id: string; title: string }>(page, "notebooks")).find((b) => b.title === "יומן מעבדה")!.id;
  await go(page, "#/notebooks"); const search = page.getByPlaceholder("חיפוש במחברות, בתיקיות ובפתקים"), card = page.locator(`[data-book="${id}"]`), menu = async (what: string) => { await card.getByRole("button", { name: /^אפשרויות/ }).click(); await page.getByRole("menuitem", { name: what }).click(); };
  await search.fill("טיטרציה"); await expect(page.locator("[data-found]")).toHaveCount(1); await page.locator("[data-found]").click(); await expect(page.getByRole("textbox", { name: "כותרת הפתק" })).toHaveValue("ניסוי ראשון");
  await go(page, "#/notebooks"); await page.locator('[data-filter="courses"]').click(); await expect(card).toHaveCount(0); await page.locator('[data-filter="personal"]').click(); await expect(card).toBeVisible();
  await menu("הצמדה למעלה"); await page.locator('[data-filter="pinned"]').click(); await expect(page.locator("[data-books] > li")).toHaveCount(1);
  await menu("שינוי שם"); await page.getByRole("dialog").getByRole("textbox").fill("מעבדה ב׳"); await page.keyboard.press("Enter"); await expect(card).toContainText("מעבדה ב׳");
  await menu("צבע וכריכה"); await page.getByRole("dialog").locator('[data-tone="rose"]').click(); await page.getByRole("dialog").getByRole("radio", { name: "משבצות" }).click(); await page.keyboard.press("Escape"); await expect(card.locator('[data-cover="grid"]')).toBeVisible();
  await menu("שיוך לקורס"); const opt = page.getByRole("dialog").getByRole("combobox"); await opt.selectOption({ index: 1 }); const course = await opt.inputValue(); await page.getByRole("dialog").getByRole("button", { name: "שמירה" }).click(); await expect(card.locator(".nb-badge")).toBeVisible();
  await page.getByRole("button", { name: "רשימה", exact: true }).click(); await expect(page.locator('[data-books="list"]')).toBeVisible(); await expectNoOverflow(page, "shelf list");
  await go(page, `#/course/${encodeURIComponent(course)}?tab=notes`); await expect(page.locator("[data-course-book]").getByRole("link", { name: "מעבדה ב׳" })).toBeVisible();
  await go(page, "#/notebooks"); await page.locator('[data-filter="all"]').click(); await menu("מחיקת המחברת"); await page.getByRole("dialog").getByRole("button", { name: "לשמור את התוכן ולמחוק את המחברת" }).click(); await expect(card).toHaveCount(0);
  expect((await notes(page)).find((n) => n.title === "ניסוי ראשון")).toMatchObject({ body: "טיטרציה של חומצה" }); expect(errors).toEqual([]);
});

test("a notebook, a folder in a folder, a note and a page reach the folder at once, and dragging moves them there too", async ({ page, errors }) => {
  await withList(page);   await computer(page); await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); await go(page, "#/notebooks");
  await page.locator("[data-sync-pill]").click(); await page.getByRole("button", { name: "חבר תיקייה במחשב" }).click(); await expect(page.locator('[data-disk="on"]')).toBeVisible(); await page.keyboard.press("Escape");
  await newBook(page, "סמינר"); await expect.poll(() => paths(page)).toContain("סמינר/");
  await folder(page, "פרק א"); await into(page, "פרק א"); await folder(page, "טיוטות"); await into(page, "פרק א/טיוטות"); await expect.poll(() => paths(page)).toContain("סמינר/פרק א/טיוטות/");
  await typeNote(page, "מבוא", "שורה"); expect((await notes(page)).find((n) => n.title === "מבוא")!.folder).toBe("פרק א/טיוטות"); await expect.poll(() => read(page, "סמינר/פרק א/טיוטות/מבוא.md")).toBe("שורה");
  await expect(page.locator("[data-editor]").getByRole("status").filter({ hasText: "נשמר בתיקייה" })).toBeVisible();
  // a page to write on: the file is there before the first stroke
  await add(page, "דף כתיבה / PDF חדש"); await page.getByRole("dialog").getByRole("textbox").fill("לוח"); await page.getByRole("dialog").getByRole("button", { name: "פתיחת הדף" }).click();
  await expect(page.locator(".nb-studio .ps")).toBeVisible({ timeout: 20_000 }); await expect.poll(() => paths(page), { timeout: 15_000 }).toContain("סמינר/פרק א/טיוטות/לוח.pdf"); expect((await read(page, "סמינר/פרק א/טיוטות/לוח.pdf")).slice(0, 5)).toBe("%PDF-");
  const row = (name: string) => page.locator("[data-tree] .nt-row", { hasText: name }).first();
  // up to the first folder
  await drag(page, row("מבוא"), page.locator('[data-folder="פרק א"]')); await expect.poll(async () => (await notes(page)).find((n) => n.title === "מבוא")!.folder).toBe("פרק א");
  await expect.poll(() => paths(page), { timeout: 15_000 }).toContain("סמינר/פרק א/מבוא.md"); expect(await paths(page)).not.toContain("סמינר/פרק א/טיוטות/מבוא.md");
  // a folder with what is in it, to another folder
  await page.locator("[data-into-folder] button").click(); await folder(page, "ארכיון"); await expect(page.locator('[data-folder="ארכיון"]')).toBeVisible(); const arch = "ארכיון";
  await drag(page, row("טיוטות"), page.locator(`[data-folder="${arch}"]`)); await expect.poll(async () => (await files(page)).find((f) => f.name === "לוח.pdf")!.dir).toBe(`${arch}/טיוטות`);
  await expect.poll(() => paths(page), { timeout: 15_000 }).toContain(`סמינר/${arch}/טיוטות/לוח.pdf`); await expect.poll(() => paths(page)).not.toContain("סמינר/פרק א/טיוטות/לוח.pdf");
  // a folder never goes into itself
  await drag(page, page.locator(`[data-folder="${arch}"]`), page.locator(`[data-folder="${arch}/טיוטות"]`)); expect((await files(page)).find((f) => f.name === "לוח.pdf")!.dir).toBe(`${arch}/טיוטות`);
  // to another notebook, and back with "undo"
  await page.locator(".nb-others summary").click(); await drag(page, row("מבוא"), page.locator('[data-shelf="general"]')); await expect.poll(async () => (await notes(page)).find((n) => n.title === "מבוא")!.courseId).toBe("general"); expect((await notes(page)).find((n) => n.title === "מבוא")!.notebookId).toBeUndefined();
  await page.getByRole("button", { name: "ביטול", exact: true }).last().click(); await expect.poll(async () => (await notes(page)).find((n) => n.title === "מבוא")!.notebookId).toBeTruthy();
  await expect.poll(async () => (await paths(page)).filter((p) => p.endsWith("מבוא.md")), { timeout: 15_000 }).toHaveLength(1); expect(errors).toEqual([]);
});

test("what changes in the folder outside comes back in place: new, moved, renamed and edited", async ({ page, errors }) => {
  await withList(page);   await computer(page); await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); await go(page, "#/notebooks");
  await page.locator("[data-sync-pill]").click(); await page.getByRole("button", { name: "חבר תיקייה במחשב" }).click(); await expect(page.locator('[data-disk="on"]')).toBeVisible(); await page.keyboard.press("Escape");
  await newBook(page, "סמינר"); await folder(page, "א"); await into(page, "א"); await typeNote(page, "אחד", "טקסט ראשון"); await expect.poll(() => read(page, "סמינר/א/אחד.md")).toBe("טקסט ראשון"); const id = (await notes(page)).find((n) => n.title === "אחד")!.id;
  // In the Explorer: the note into a new folder under a new name, a new file beside it.
  await page.evaluate(async () => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle("Havruta-Notes")).getDirectoryHandle("סמינר"), a = await d.getDirectoryHandle("א"), b = await d.getDirectoryHandle("ב", { create: true }), put = async (n: string, x: string) => { const w = await (await b.getFileHandle(n, { create: true })).createWritable(); await w.write(x); await w.close(); }; await put("שונה.md", await (await (await a.getFileHandle("אחד.md")).getFile()).text()); await a.removeEntry("אחד.md"); await put("מבחוץ.md", "נכתב בחוץ"); });
  await page.locator("[data-sync-now]").click(); await expect.poll(async () => (await notes(page)).find((n) => n.id === id), { timeout: 15_000 }).toMatchObject({ title: "שונה", folder: "ב", body: "טקסט ראשון" });
  await expect.poll(async () => (await notes(page)).find((n) => n.title === "מבחוץ")).toMatchObject({ folder: "ב", body: "נכתב בחוץ" }); expect((await notes(page)).filter((n) => n.body === "טקסט ראשון")).toHaveLength(1);
  await expect(page.locator('[data-folder="ב"]')).toBeVisible(); await expect(page.getByRole("textbox", { name: "כותרת הפתק" })).toHaveValue("שונה");
  await page.evaluate(async () => { const b = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle("Havruta-Notes")).getDirectoryHandle("סמינר")).getDirectoryHandle("ב"), w = await (await b.getFileHandle("שונה.md")).createWritable(); await w.write("טקסט ערוך"); await w.close(); });
  await page.locator("[data-sync-now]").click(); await expect(page.locator("[data-rich]")).toContainText("טקסט ערוך"); await expect.poll(async () => (await notes(page)).find((n) => n.id === id)?.body).toBe("טקסט ערוך"); expect(errors).toEqual([]);
});

test("switching fast between notes while typing never mixes them", async ({ page, errors }) => {
  await withList(page);   await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); await go(page, "#/notebooks"); await newBook(page, "מהיר");
  for (const n of ["א1", "ב2", "ג3"]) await typeNote(page, n, `${n}:`);
  for (let i = 0; i < 12; i++) { const n = ["א1", "ב2", "ג3"][i % 3]; await page.locator("[data-tree] [data-note]", { hasText: n }).click(); await expect(page.getByRole("textbox", { name: "כותרת הפתק" })).toHaveValue(n); await page.locator("[data-rich]").click(); await page.keyboard.press("ControlOrMeta+End"); await page.keyboard.type(n[1]); }
  await page.waitForTimeout(900);
  for (const n of ["א1", "ב2", "ג3"]) expect((await notes(page)).find((x) => x.title === n)!.body).toBe(`${n}:${n[1].repeat(4)}`); expect(errors).toEqual([]);
});

test("a page copied from the web, with everything such pages have, is clean and silent", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); await go(page, "#/notebooks"); await newBook(page, "הדבקה"); await typeNote(page, "אתר", "x"); await page.keyboard.press("Backspace");
  await page.locator("[data-rich]").evaluate((r) => { const d = new DataTransfer(); d.setData("text/html", `<html><head><meta charset=utf-8><link rel=stylesheet href="https://bad.example/a.css"><style>@import url(https://bad.example/b.css);p{background:url(https://bad.example/c.png)}</style></head><body><!--StartFragment--><h2 style="background:url('https://bad.example/d.png')">שלום</h2><o:p></o:p><p class=MsoNormal onmouseover="alert(1)">טקסט <strong>חזק</strong> <a href="javascript:alert(1)">רע</a> <a href="https://ok.example/x">טוב</a></p><iframe src="https://bad.example"></iframe><img srcset="https://bad.example/e.png 2x" src="https://bad.example/f.png" onerror="alert(1)"><svg><script>alert(1)</script><use href="https://bad.example/g.svg#a"/></svg><form action="https://bad.example"><input autofocus onfocus="alert(1)"></form><video src="https://bad.example/h.mp4" autoplay></video><object data="https://bad.example/i"></object><base href="https://bad.example/"><!--EndFragment--></body></html>`); d.setData("text/plain", "x"); r.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
  await expect.poll(async () => (await notes(page)).find((n) => n.title === "אתר")!.body).toMatch(/^## שלום\n\nטקסט \*\*חזק\*\* רע \[טוב\]\(https:\/\/ok\.example\/x\)/); expect((await notes(page)).find((n) => n.title === "אתר")!.body).not.toContain("bad.example"); await page.waitForTimeout(300); expect(errors).toEqual([]);
});

test("files of the course are copied into the notebook to write on", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); const c = (await demoTable<{ id: string }>(page, "courses")).map((x) => x.id).sort()[0]; await go(page, `#/notebooks/${encodeURIComponent(c)}`); await folder(page, "מצגות"); await into(page, "מצגות");
  await add(page, "ייבא מחומרי הקורס"); const box = page.getByRole("dialog"), first = box.locator("[data-course-files] label", { hasText: ".pdf" }).first(); await expect(first).toBeVisible(); await first.locator("input").check(); await box.getByRole("button", { name: /^העתקת/ }).click();
  await expect.poll(async () => (await files(page)).some((f) => f.dir === "מצגות" && f.courseId === c), { timeout: 20_000 }).toBe(true); await expect(page.locator(".nb-studio .ps")).toBeVisible({ timeout: 20_000 }); expect(errors).toEqual([]);
});

test("phone: files are moved from the menu, and a page opens in the studio and comes back", async ({ page, errors }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await enterDemo(page); await go(page, "#/notebooks"); await newBook(page, "טלפון"); await folder(page, "כאן");
  await typeNote(page, "נייד", "טקסט"); await page.getByRole("button", { name: "כל הפתקים" }).click();
  await page.getByRole("button", { name: "פעולות: נייד" }).click(); await page.getByRole("menuitem", { name: "העברה אל…" }).click(); await page.getByRole("dialog").getByRole("combobox").nth(1).selectOption("כאן"); await page.getByRole("dialog").getByRole("button", { name: "העברה", exact: true }).click();
  await expect.poll(async () => (await notes(page)).find((n) => n.title === "נייד")!.folder).toBe("כאן"); await expectNoOverflow(page, "notebook on a phone");
  await add(page, "דף כתיבה / PDF חדש"); await page.getByRole("dialog").getByRole("button", { name: "פתיחת הדף" }).click(); await expect(page).toHaveURL(/#\/pdf\/f\//); await expect(page.locator(".ps")).toBeVisible({ timeout: 20_000 });
  await page.goBack(); await expect(page.locator("[data-notebook]")).toBeVisible(); await expect(page.locator('[data-kind="canvas"] img[data-shot]')).toBeVisible({ timeout: 15_000 }); expect(errors).toEqual([]);
});

test("in split view the notebook stays in its half", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); await go(page, "#/notebooks/general"); await settle(page, 600);
  await page.keyboard.press("Alt+Backslash"); await settle(page, 600); await expectNoOverflow(page, "split notebook"); await expect(page.locator("[data-notebook]").first()).toBeVisible();
  await add(page, "דף כתיבה / PDF חדש"); await page.getByRole("dialog").getByRole("button", { name: "פתיחת הדף" }).click(); await expect(page.locator(".nb-studio .ps")).toBeVisible({ timeout: 20_000 }); await expectNoOverflow(page, "split page"); const st = (await page.locator(".nb-studio").boundingBox())!; expect(st.y + st.height, "all of the studio is on the screen").toBeLessThanOrEqual(900); expect(errors).toEqual([]);
  expect(await page.locator("[data-side]:has(.nb-studio)").evaluate((e) => e.scrollHeight - e.clientHeight), "the half does not scroll under the studio").toBeLessThanOrEqual(1);
});

/** By the middle of a sheet: its menu is in the corner. */
const pull = (from: Locator, to: Locator) => from.dragTo(to, { sourcePosition: { x: 70, y: 110 } });
test("a notebook opens as folders and sheets: into a folder and back, a picture of the page that was left, and no list at the side", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1180, height: 820 }); await enterDemo(page); const n = (await notes(page)).find((x) => x.id === "demo-note-lec5")!; await go(page, `#/notebooks/${encodeURIComponent(n.courseId)}`);
  const inside = page.locator("[data-inside]"); await expect(inside).toBeVisible(); await expect(page.locator(".nb-side")).toHaveCount(0); await expect(inside.locator("[data-folder]").first()).toBeVisible(); await expect(inside.locator('[data-note="demo-note-lec5"]')).toHaveCount(0);
  await into(page, "הרצאות"); await expect(page).toHaveURL(/[?]in=/); await expect(inside.locator('[data-note="demo-note-lec5"] .bg-note')).toContainText("ייצוג גרף"); await expectNoOverflow(page, "in a folder");
  await folder(page, "שבוע 1"); await into(page, "הרצאות/שבוע 1"); await expect(inside).toContainText("אין כאן עדיין כלום"); await page.goBack(); await expect(page.locator("[data-notebook] h1")).toHaveText("הרצאות");
  await pull(inside.locator('[data-note="demo-note-lec5"]'), inside.locator('[data-folder="הרצאות/שבוע 1"]')); await expect.poll(async () => (await notes(page)).find((x) => x.id === "demo-note-lec5")!.folder).toBe("הרצאות/שבוע 1");
  await into(page, "הרצאות/שבוע 1"); await pull(inside.locator('[data-note="demo-note-lec5"]'), page.locator('[data-step=""]')); await expect.poll(async () => (await notes(page)).find((x) => x.id === "demo-note-lec5")!.folder ?? "").toBe("");
  await page.locator("[data-up]").click(); await expect(page.locator("[data-notebook] h1")).toHaveText("הרצאות"); await page.locator("[data-up]").click(); await expect(inside.locator('[data-note="demo-note-lec5"]')).toBeVisible();
  await page.getByPlaceholder("חיפוש במחברת").fill("ערימות"); await expect(inside.locator("[data-note]")).not.toHaveCount(0); await page.getByPlaceholder("חיפוש במחברת").fill("");
  await page.getByRole("button", { name: "רשימה", exact: true }).click(); await expect(page.locator("[data-tree]")).toBeVisible(); await expect(inside).toHaveCount(0); expect(errors).toEqual([]);
});

for (const [width, lang] of [[375, "he"], [1440, "he"], [360, "en"]] as const) test(`order and kinds inside a notebook and its folders, ${width}px ${lang}`, async ({ page, errors }) => {
  await page.setViewportSize({ width, height: 860 }); await enterDemo(page, { lang }); await go(page, "#/notebooks/general");
  const day = 864e5, ago = [0, 1, 2, 40, 3], names = ["הרצאה 10.pdf", "הרצאה 2.pptx", "תרגיל.docx", "טבלה.xlsx", "ישן.pptx"], dirs = ["", "", "שבוע 1", "שבוע 1/תרגולים", "שבוע 1/תרגולים"];
  await page.evaluate(async ({ ago, names, dirs, day }) => { const d: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); });
    await new Promise<void>((ok) => { const x = d.transaction(["myFiles", "notes"], "readwrite"), s = x.objectStore("myFiles"), n = x.objectStore("notes"); n.openCursor().onsuccess = (e) => { const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result; if (c) { if (c.value.courseId === "general") c.delete(); c.continue(); } };
      s.openCursor().onsuccess = (e) => { const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result; if (c) { if (c.value.courseId === "general") c.delete(); c.continue(); return; } names.forEach((name, i) => s.put({ id: `f${i}`, courseId: "general", name, dir: dirs[i], mime: "", kind: /pdf$/.test(name) ? "pdf" : "office", size: 3, blob: new Blob(["abc"]), source: "import", addedAt: Date.now() - ago[i] * day - 1000 })); }; x.oncomplete = () => ok(); }); d.close(); }, { ago, names, dirs, day });
  await page.reload(); await settle(page); if (!(await page.locator("[data-notebook]").count())) await go(page, "#/notebooks/general");
  const shown = () => page.locator("[data-file]").evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.file)), sort = page.locator("[data-sort]"), only = (k: string) => page.locator(`[data-only="${k}"]`);
  await expect.poll(shown).toEqual(["f0", "f1"]); await expectNoOverflow(page, "table"); expect(await page.locator("[data-only]").evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.only))).toEqual(["all", "recent", "pdf", "slides", "doc", "sheet"]);
  await sort.selectOption("oldest"); await expect.poll(shown).toEqual(["f1", "f0"]); await sort.selectOption("name"); await expect.poll(shown).toEqual(["f1", "f0"]);
  // One kind, also from the folders inside, with the folder it is in.
  await only("slides").click(); await expect(only("slides")).toHaveAttribute("aria-pressed", "true"); await expect.poll(shown).toEqual(["f1", "f4"]); await expect(page.locator("[data-folders]")).toHaveCount(0); await expect(page.locator('[data-file="f4"]')).toContainText("שבוע 1 / תרגולים"); await expectNoOverflow(page, "slides");
  await only("recent").click(); await expect.poll(async () => (await shown()).length).toBe(4); await only("all").click(); await expect(page.locator("[data-folders] > li")).toHaveCount(1);
  // Inside a folder: only what is in it is offered, and the order is kept.
  await into(page, "שבוע 1"); await expect(sort).toHaveValue("name"); await expect.poll(shown).toEqual(["f2"]); await expect(only("pdf")).toHaveCount(0); await only("sheet").click(); await expect.poll(shown).toEqual(["f3"]);
  await only("all").click(); await into(page, "שבוע 1/תרגולים"); await sort.selectOption("newest"); await expect.poll(shown).toEqual(["f4", "f3"]); await sort.selectOption("oldest"); await expect.poll(shown).toEqual(["f3", "f4"]);
  // The list view, and after a refresh.
  await page.locator(".nb-tools .bk-views button").nth(1).click(); await only("slides").click(); await expect.poll(shown).toEqual(["f4", "f1"]); await expectNoOverflow(page, "list");
  await page.reload(); await settle(page); await expect(sort).toHaveValue("oldest"); await expect(only("all")).toHaveAttribute("aria-pressed", "true"); expect(errors).toEqual([]);
});
