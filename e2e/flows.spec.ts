/** Real user flows in demo mode, start to finish. */
import { demoTable, enterDemo, expectNoOverflow, go, prepare, settle, test, expect } from "./fixtures";
import { encodeItem } from "../src/share/codec";
import type { SharedDeck } from "../src/share/payload";

async function putKV(page: import("@playwright/test").Page, key: string, value: unknown) {
  await page.evaluate(async ([k, v]) => {
    const db: IDBDatabase = await new Promise((ok, no) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    await new Promise((ok) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put({ key: k, value: v, updatedAt: Date.now() }); tx.oncomplete = () => ok(null); });
    db.close();
  }, [key, value] as const);
}

test("personal deadline extension (miluim) shows everywhere and stays private", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  const ext = page.getByRole("button", { name: "דחייה אישית / מילואים" }).first();
  await ext.click();
  await page.getByRole("radio", { name: "מילואים" }).click();
  await page.getByRole("button", { name: "שמירה", exact: true }).first().click();
  await expect(page.getByText("דחיית מילואים").first()).toBeVisible();
  // Kept only on this device, under a private.* key that is never shared or posted.
  const kv = await demoTable<{ key: string; value: Record<string, { reason: string }> }>(page, "kv");
  const o = kv.find((r) => r.key === "private.dueOverrides");
  expect(Object.values(o?.value ?? {}).map((x) => x.reason)).toContain("miluim");
  await go(page, "#/calendar?view=agenda");
  await expect(page.getByText("דחיית מילואים").first()).toBeVisible();
});

test("calendar: add a task, tick it, edit it, delete it", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page);
  await go(page, "#/calendar?quickAdd=1");
  const dlg = page.getByRole("dialog");
  await dlg.locator('input[name="title"]').fill("לסיים תרגיל 4 בהסתברות");
  await expectNoOverflow(page, "quick add");
  await dlg.getByRole("button", { name: "שמירה" }).click();
  await expect(dlg).toBeHidden();
  const find = async () => (await demoTable<{ id: string; title: string; status: string; deleted?: boolean }>(page, "plannerItems")).find((p) => p.title.includes("תרגיל 4 בהסתברות"));
  const added = await find();
  expect(added?.status).toBe("todo");
  // Edit (open by link, as the dashboard does) and tick done
  await go(page, `#/calendar?item=${encodeURIComponent(added!.id)}`);
  await dlg.locator('input[name="title"]').fill("לסיים תרגיל 4 בהסתברות (עם הפתרון)");
  await dlg.getByRole("checkbox").last().check();
  await dlg.getByRole("button", { name: "שמירה" }).click();
  await settle(page);
  const edited = await find();
  expect(edited?.title).toContain("עם הפתרון");
  expect(edited?.status).toBe("done");
  // Delete
  await go(page, `#/calendar?item=${encodeURIComponent(added!.id)}`);
  await dlg.getByRole("button", { name: /מחיקה/ }).click();
  await settle(page);
  expect((await find())?.deleted).toBe(true);
});

test("timetable → calendar twice in a row: no duplicates", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await putKV(page, "schedule.plan", {
    source: "manual", sem: "", codes: [], locked: {}, done: [], mode: "auto", prefs: {},
    manual: [{ code: "99001", name: "קורס בדיקה", manual: true, examA: "2027-02-05", examB: "2027-03-01", groups: [
      { id: "11", lessons: [{ type: "הרצאה", day: 0, start: 600, end: 720, where: "טאוב 2", who: "ד״ר כהן" }, { type: "תרגול", day: 2, start: 840, end: 900 }] },
    ] }],
  });
  await go(page, "#/schedule");
  for (const round of [1, 2]) {
    await page.getByRole("button", { name: round === 1 ? "📅 ייבא ליומן חברותא" : "📅 עדכן ביומן חברותא" }).click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.getByText(/ייבוא 2 שיעורים שבועיים \+ 2 מבחנים/)).toBeVisible();
    await dlg.getByRole("button", { name: round === 1 ? "ייבא ליומן" : "עדכן ביומן" }).click();
    await expect(dlg).toBeHidden();
    await settle(page);
  }
  const classes = (await demoTable<{ source: string; deleted?: boolean }>(page, "classes")).filter((c) => c.source === "timetable" && !c.deleted);
  const exams = (await demoTable<{ source?: string; deleted?: boolean }>(page, "plannerItems")).filter((c) => c.source === "timetable" && !c.deleted);
  expect(classes).toHaveLength(2);
  expect(exams).toHaveLength(2);
});

test("shared flashcards open in a clean browser with no login, and 'save' is kept for later", async ({ browser, errors }) => {
  void errors;
  const deck: SharedDeck = { v: 1, t: "deck", title: "מבני נתונים – מבחן", course: "234218", cards: [{ f: "סיבוכיות חיפוש בינארי?", b: "O(log n)" }, { f: "מהו ערימה?", b: "עץ בינארי כמעט שלם" }] };
  const payload = await encodeItem(deck);
  const ctx = await browser.newContext(); // empty storage: never opened Havruta
  const page = await ctx.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await prepare(page);
  await page.goto(`./#/s/u/${payload}`);
  await expect(page.getByText("מבני נתונים – מבחן").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("סיבוכיות חיפוש בינארי?").first()).toBeVisible();
  await expectNoOverflow(page, "guest view");
  await page.getByRole("button", { name: /שמירה בחברותא שלי/ }).click();
  expect(await page.evaluate(() => localStorage.getItem("havruta.pendingShare"))).toContain(payload.slice(0, 40));
  expect(errs).toEqual([]);
  await ctx.close();
});

test("broken share link shows a calm error, not a crash", async ({ page, errors }) => {
  void errors;
  await prepare(page);
  await page.goto("./#/s/u/AAAA-this-is-not-a-real-link");
  await expect(page.locator("body")).toContainText(/קישור|link/i);
});
