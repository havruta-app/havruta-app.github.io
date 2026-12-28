import { demoTable, enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

type Note = { id: string; courseId: string; title: string; body: string; folder?: string; deleted?: boolean };
const notes = async (page: Page) => (await demoTable<Note>(page, "notes")).filter((n) => !n.deleted);
const body = async (page: Page, id: string) => (await notes(page)).find((n) => n.id === id)?.body;
async function openNote(page: Page, id = "demo-note-2") {
  const n = (await notes(page)).find((x) => x.id === id)!;
  await go(page, `#/notebooks/${encodeURIComponent(n.courseId)}/${id}`);
  const box = page.locator("[data-rich]"); await expect(box).toBeVisible(); return box;
}
const add = async (page: Page, what: string) => { await page.locator("[data-add]").click(); await page.getByRole("menuitem", { name: what }).click(); };
const wipe = async (page: Page) => { await page.locator("[data-rich]").click(); await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Backspace"); };
const word = (page: Page, w: string) => page.locator("[data-rich]").evaluate((r, x) => { const it = document.createTreeWalker(r, 4); while (it.nextNode()) { const n = it.currentNode as Text, i = n.data.indexOf(x); if (i >= 0) { getSelection()!.setBaseAndExtent(n, i, n, i + x.length); return; } } throw new Error(`no ${x}`); }, w);

for (const width of [375, 1440]) test(`writing without Markdown: marks, lists, menu, undo, ${width}px`, async ({ page, errors }) => {
  await page.setViewportSize({ width, height: 860 });
  await enterDemo(page); const box = await openNote(page); await wipe(page);
  await page.keyboard.type("## כותרת"); await page.keyboard.press("Enter");
  await page.keyboard.type("המילה heap חשובה"); await word(page, "heap");
  await page.getByRole("toolbar", { name: "עיצוב", exact: true }).getByRole("button", { name: "מודגש" }).click();
  await page.keyboard.press("End"); await page.keyboard.press("Enter");
  await page.keyboard.type("- אחת"); await page.keyboard.press("Enter"); await page.keyboard.type("שתיים"); await page.keyboard.press("Tab");
  await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  await page.keyboard.type("קוד `x = 1` ונוסחה $n^2$ סוף");
  await expect(box.locator(".katex")).toHaveCount(1);
  await expect.poll(() => body(page, "demo-note-2")).toBe("## כותרת\n\nהמילה **heap** חשובה\n\n- אחת\n  - שתיים\n\nקוד `x = 1` ונוסחה $n^2$ סוף");
  // "/" at the start of a line
  await page.keyboard.press("Enter"); await page.keyboard.type("/טבל"); await expect(page.getByRole("option")).toHaveCount(1); await page.keyboard.press("Enter");
  await page.keyboard.type("א"); await page.keyboard.press("Tab"); await page.keyboard.type("ב");
  await expect.poll(() => body(page, "demo-note-2")).toContain("| א | ב |  |\n| --- | --- | --- |");
  await expect(box.locator("td")).toHaveCount(9);
  await expectNoOverflow(page, "rich editor");
  for (let i = 0; i < 12; i++) await page.keyboard.press("ControlOrMeta+z");
  for (let i = 0; i < 12; i++) await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(box.locator("td")).toHaveCount(9);
  // the same text as Markdown, and back
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  const raw = page.getByRole("textbox", { name: "תוכן הפתק" }); await expect(raw).toHaveValue(/\*\*heap\*\*/);
  await raw.fill("- [ ] לקרוא\n- [x] לפתור"); await page.getByRole("button", { name: "כתיבה", exact: true }).click();
  await expect(box.locator("li[data-k=todo]")).toHaveCount(2);
  const li = await box.locator("li").first().boundingBox(); await page.mouse.click(li!.x + li!.width - 8, li!.y + 12);
  await expect.poll(() => body(page, "demo-note-2")).toBe("- [x] לקרוא\n- [x] לפתור");
  expect(errors).toEqual([]);
});

test("a note only opened is not rewritten, and directions are set line by line", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page);
  const was = await body(page, "demo-note-1"), box = await openNote(page, "demo-note-1");
  await box.locator("p").first().click(); await page.keyboard.press("End"); await page.keyboard.type("x"); await page.keyboard.press("Backspace"); await page.waitForTimeout(1000);
  expect(await body(page, "demo-note-1")).toBe(was);
  await wipe(page); await page.keyboard.type("English line first"); await page.keyboard.press("Enter"); await page.keyboard.type("ואז BFS בעברית");
  await expect(box.locator("p").nth(0)).toHaveAttribute("dir", "ltr"); await expect(box.locator("p").nth(1)).toHaveAttribute("dir", "rtl");
  expect(errors).toEqual([]);
});

test("a keyboard that builds words (Android): every letter is saved, and the menus follow", async ({ page, errors }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await enterDemo(page); const box = await openNote(page); await wipe(page);
  const cdp = await page.context().newCDPSession(page), compose = (text: string) => cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await compose("של"); await compose("שלום"); await expect(box).not.toHaveAttribute("data-placeholder"); await expect.poll(() => body(page, "demo-note-2")).toBe("שלום");
  await cdp.send("Input.insertText", { text: "שלום" }); await page.keyboard.type(" [["); await compose("מאס"); await expect(page.getByRole("option")).toHaveCount(2);
  await page.getByRole("option", { name: "משפט המאסטר" }).click(); await expect.poll(() => body(page, "demo-note-2")).toBe("שלום [[משפט המאסטר]]");
  expect(errors).toEqual([]);
});

test("pasted pages keep their shape and bring no code of their own", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); const box = await openNote(page); await wipe(page);
  await box.evaluate((r) => { const d = new DataTransfer(); d.setData("text/html", '<h2>כותרת</h2><p onclick="x()">טקסט <b>חזק</b><img src=x onerror="window.bad=1"></p><script>window.bad=1</script><ul><li>א</li></ul>'); d.setData("text/plain", "x"); r.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
  await expect.poll(() => body(page, "demo-note-2")).toBe("## כותרת\n\nטקסט **חזק**\n\n- א");
  expect(await page.evaluate(() => (window as { bad?: number }).bad)).toBeUndefined(); await expect(box.locator("img,script")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("[[ links notes across the notebook, makes a new one on the way, and the other side knows", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); const box = await openNote(page); await wipe(page);
  await page.keyboard.type("ראו [[מאס"); await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true"); await page.keyboard.press("Enter");
  await page.keyboard.type(" ו-[[עצי AVL"); await page.getByRole("option", { name: /עצי AVL/ }).click();
  await expect.poll(() => body(page, "demo-note-2")).toBe("ראו [[משפט המאסטר]] ו-[[עצי AVL]]");
  await expect.poll(async () => (await notes(page)).some((n) => n.title === "עצי AVL")).toBe(true);
  await box.locator("[data-wiki]").first().click(); await expect(page.getByRole("textbox", { name: "כותרת הפתק" })).toHaveValue("משפט המאסטר");
  await expect(page.locator("[data-linked]").getByRole("button", { name: "BFS" })).toBeVisible();
  // a new name is followed by the links
  await page.getByRole("textbox", { name: "כותרת הפתק" }).fill("Master"); await page.keyboard.press("Enter");
  await expect.poll(() => body(page, "demo-note-2")).toContain("[[Master]]");
  await page.locator("[data-linked]").getByRole("button", { name: "תוכנית לתקופת המבחנים" }).click(); await expect(page).toHaveURL(/#\/notebooks\/general\/demo-note-general/);
  await expect(page.locator("[data-rich]")).toBeVisible(); expect(errors).toEqual([]);
});

test("selected text becomes a flashcard that leads back to its note", async ({ page, errors }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); await openNote(page); await wipe(page);
  await page.keyboard.type("ערימה: עץ בינארי כמעט שלם"); await page.keyboard.press("Shift+Home");
  await page.getByRole("toolbar", { name: "עיצוב הטקסט שסומן" }).getByRole("button", { name: "הפוך לכרטיסייה" }).click();
  const form = page.locator("[data-make-card]"); await expect(form.getByRole("textbox").first()).toHaveValue("ערימה"); await expect(form.getByRole("textbox").nth(1)).toHaveValue("עץ בינארי כמעט שלם");
  await form.getByRole("button", { name: "שמירת הכרטיסייה" }).click(); await expect(form).toHaveCount(0);
  await expect.poll(async () => (await demoTable<{ front: string; sourceNoteId?: string }>(page, "flashcards")).find((c) => c.front === "ערימה")?.sourceNoteId).toBe("demo-note-2");
  await expect(page.locator("[data-linked]")).toContainText("ערימה"); expect(errors).toEqual([]);
});

for (const width of [375, 1440]) test(`files: folder, move, copy, open and save, ${width}px`, async ({ page, errors }) => {
  await page.setViewportSize({ width, height: 860 }); await enterDemo(page);
  const c = (await notes(page)).find((n) => n.id === "demo-note-2")!.courseId; await go(page, `#/notebooks/${encodeURIComponent(c)}`);
  const list = page.locator("[data-notebook]"), into = () => list.locator('[data-inside] [data-folder="סיכומים"]').click();
  await add(page, "תיקייה חדשה"); await list.locator("[data-naming]").fill("סיכומים"); await page.keyboard.press("Enter");
  await expect(list.locator('[data-folder="סיכומים"]')).toBeVisible();
  await list.getByRole("button", { name: "פעולות: BFS" }).click(); await page.getByRole("menuitem", { name: "העברה אל…" }).click();
  await page.getByRole("dialog").getByRole("combobox").nth(1).selectOption("סיכומים"); await page.getByRole("dialog").getByRole("button", { name: "העברה", exact: true }).click();
  await expect.poll(async () => (await notes(page)).find((n) => n.id === "demo-note-2")?.folder).toBe("סיכומים");
  await into();
  await list.getByRole("button", { name: "פעולות: BFS" }).click(); await page.getByRole("menuitem", { name: "שכפול" }).click();
  await expect.poll(async () => (await notes(page)).some((n) => n.title === "BFS (2)" && n.folder === "סיכומים")).toBe(true);
  await page.getByRole("button", { name: "כל הפתקים" }).click();
  await list.locator('input[type="file"]').setInputFiles({ name: "מבחוץ.md", mimeType: "text/markdown", buffer: Buffer.from("# שלום\n\nטקסט") });
  await expect(page.getByRole("textbox", { name: "כותרת הפתק" })).toHaveValue("מבחוץ"); await expect(page.locator("[data-rich] h1")).toHaveText("שלום");
  const down = page.waitForEvent("download"); await page.getByRole("button", { name: /שמירה כקובץ/ }).click(); expect((await down).suggestedFilename()).toBe("מבחוץ.md");
  await expectNoOverflow(page, "notebook files"); expect(errors).toEqual([]);
});

test("what is typed right after \"new note\" goes to the new note, and the open one stays as it was", async ({ page, errors }) => {
  await page.addInitScript(() => localStorage.setItem("havruta.notes.list", "1")); await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page); await openNote(page); const was = (await notes(page)).find((n) => n.id === "demo-note-2")!;
  // The click and what is on the screen in the same moment, before the database had time to answer.
  const left = await page.evaluate(async () => { [...document.querySelectorAll("aside button")].find((b) => b.hasAttribute("data-add"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); document.querySelector<HTMLElement>("[role=menuitem]")!.click(); await Promise.resolve(); return document.querySelector<HTMLInputElement>('section.note input')?.value ?? ""; });
  expect(left).not.toBe(was.title);
  await page.getByRole("textbox", { name: "כותרת הפתק" }).fill("מיד"); await page.keyboard.press("Enter"); await page.keyboard.type("שורה");
  await expect.poll(async () => (await notes(page)).find((n) => n.title === "מיד")?.body).toBe("שורה");
  expect((await notes(page)).find((n) => n.id === "demo-note-2")).toMatchObject({ title: was.title, body: was.body }); expect(errors).toEqual([]);
});

test("a folder on the computer: files come in, changes go out, and a clash waits for a choice", async ({ page, errors }) => {
  await page.addInitScript(() => localStorage.setItem("havruta.notes.list", "1"));
  // A real directory of the browser's own file system stands in for the one a person would pick.
  await page.addInitScript(() => {
    const D = FileSystemDirectoryHandle.prototype as unknown as Record<string, unknown>; D.queryPermission = async () => (localStorage.getItem("t.locked") ? "prompt" : "granted"); D.requestPermission = async () => { localStorage.removeItem("t.locked"); return "granted"; };
    (window as unknown as Record<string, unknown>).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("Havruta-Notes", { create: true });
  });
  const file = (name: string, text?: string) => page.evaluate(async ([n, x]) => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("Havruta-Notes", { create: true }), h = await d.getFileHandle(n!, { create: x !== undefined }); if (x !== undefined) { const w = await h.createWritable(); await w.write(x); await w.close(); } return (await h.getFile()).text(); }, [name, text] as const);
  await page.setViewportSize({ width: 1440, height: 900 }); await enterDemo(page);
  await file("מהמחשב.md", "שורה מהקובץ"); await go(page, "#/notebooks/general");
  await page.locator("[data-sync-pill]").click(); await page.getByRole("button", { name: "חבר תיקייה במחשב" }).click(); await expect(page.locator('[data-disk="on"]')).toContainText("Havruta-Notes"); await page.keyboard.press("Escape");
  await page.locator("[data-note]", { hasText: "מהמחשב" }).click(); const box = page.locator("[data-rich]"); await expect(box).toContainText("שורה מהקובץ");
  await box.click(); await page.keyboard.press("ControlOrMeta+End"); await page.keyboard.type(" ועוד"); await expect.poll(() => file("מהמחשב.md")).toBe("שורה מהקובץ ועוד");
  await expect(page.getByRole("status").filter({ hasText: "נשמר בתיקייה Havruta-Notes" })).toBeVisible();
  // a new note becomes a file
  await add(page, "פתק חדש"); await page.getByRole("textbox", { name: "כותרת הפתק" }).fill("חדש"); await page.keyboard.press("Enter"); await page.keyboard.type("תוכן");
  await expect.poll(() => file("חדש.md").catch(() => ""), { timeout: 8000 }).toBe("תוכן");
  // changed outside while the page is open, and here as well
  await file("חדש.md", "מבחוץ"); await page.keyboard.type(" שלי"); await expect(page.getByText("הקובץ השתנה גם מחוץ לחברותא")).toBeVisible({ timeout: 8000 }); expect(await file("חדש.md")).toBe("מבחוץ");
  await page.getByRole("button", { name: "טעינת הגרסה מהתיקייה" }).click(); await expect(box).toContainText("מבחוץ"); await expect(page.getByText("הקובץ השתנה גם מחוץ לחברותא")).toHaveCount(0);
  // back another day: one button renews
  await page.evaluate(() => localStorage.setItem("t.locked", "1")); await page.reload(); await settle(page, 600); await go(page, "#/notebooks/general");
  await page.locator("[data-renew]").getByRole("button", { name: "חדש גישה לתיקייה" }).click(); await expect(page.locator('[data-sync-pill="disk"]')).toBeVisible(); await expect(page.locator("[data-renew]")).toHaveCount(0); expect(errors).toEqual([]);
});

test("where a folder can't be opened, no button offers it", async ({ page, errors }) => {
  await page.addInitScript(() => { delete (window as unknown as Record<string, unknown>).showDirectoryPicker; delete (Window.prototype as unknown as Record<string, unknown>).showDirectoryPicker; });
  await page.setViewportSize({ width: 375, height: 812 }); await enterDemo(page); await go(page, "#/notebooks/general");
  await page.locator("[data-sync-pill]").click(); await expect(page.locator('[data-disk="none"]')).toBeVisible(); await expect(page.getByRole("button", { name: /חבר תיקייה/ })).toHaveCount(0); await page.keyboard.press("Escape");
  await page.locator("[data-add]").click(); await expect(page.getByRole("menuitem", { name: "הוסף קובץ מהמכשיר" })).toBeVisible();
  expect(errors).toEqual([]);
});
