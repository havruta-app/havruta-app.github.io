/** Havruta v2, phase 3: recordings, split study, syllabus scan, partner mode and appeals, in demo mode. */
import { demoTable, expect, expectNoOverflow, enterDemo, go, test, settle } from "./fixtures";
import type { Page } from "@playwright/test";

const course = async (page: Page) => (await demoTable<{ id: string }>(page, "courses")).map((c) => c.id).sort()[0];
const open = async (page: Page, q: string) => { const id = await course(page); await go(page, `#/course/${encodeURIComponent(id)}?${q}`); return id; };

test("recordings: progress, chapters, and a guest opens them", async ({ page, errors, context }) => {
  void errors;
  await enterDemo(page);
  await open(page, "tab=recordings");
  await expect(page.getByText("0/1 הרצאות נצפו").first()).toBeVisible();
  await page.getByRole("button", { name: /^פרקים וזמנים:/ }).first().click();
  await page.getByLabel("זמן בהקלטה").fill("1:02:03");
  await page.getByLabel("שם הפרק").fill("הוכחת הסיבוכיות");
  await page.getByRole("button", { name: "הוספה", exact: true }).click();
  await expect(page.getByText("הוכחת הסיבוכיות")).toBeVisible();
  await page.getByRole("button", { name: /^מצב הצפייה/ }).first().click();
  await expect(page.getByText("1/1 הרצאות נצפו").first()).toBeVisible();
  await page.getByRole("button", { name: "שיתוף הפרקים" }).click();
  const href = await page.getByRole("link", { name: /שליחה בוואטסאפ/ }).getAttribute("href");
  const link = decodeURIComponent(href!).match(/#\/s\/\S+/)![0];
  const guest = await context.newPage();
  await guest.goto(`./${link}`);
  await expect(guest.getByText("הוכחת הסיבוכיות")).toBeVisible();
  await expect(guest.getByText("לחזור על זה לפני המבחן")).toHaveCount(0);
  // Chapters shared from the demo carry no address: the demo never leads outside.
  await expect(guest.getByRole("link", { name: /הוכחת הסיבוכיות/ })).toHaveCount(0);
  await expectNoOverflow(guest, "chapters guest");
});

async function selectText(page: Page) {
  await expect(page.locator(".pdfText span").nth(1)).toBeAttached({ timeout: 15_000 });
  await page.evaluate(() => { const el = document.querySelectorAll(".pdfText span")[1]; const r = document.createRange(); r.selectNodeContents(el); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); });
}
test("split study: quote and flashcard from a PDF", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await open(page, "tab=materials");
  await page.getByRole("button", { name: "מבחנים ופתרונות" }).click();
  const btn = page.getByRole("button", { name: /^מצב לימוד מפוצל/ }).first();
  await btn.click();
  await selectText(page);
  await page.getByRole("button", { name: "צטט למחברת" }).click();
  await expect(page.getByText("נוסף למחברת")).toBeVisible();
  await page.waitForTimeout(1200);
  const notes = await demoTable<{ body: string }>(page, "notes");
  expect(notes.some((n) => /> .*AVL tree.* — \[.*עמ׳ 1\]/.test(n.body))).toBe(true);
  await page.getByRole("button", { name: "העמוד הבא" }).click();
  await expect(page.locator(".pdfText")).toContainText("Rotations");
  await selectText(page);
  await page.getByRole("toolbar", { name: "פעולות על הטקסט שסומן" }).getByRole("button", { name: "הפוך לכרטיסייה" }).click(); // the notebook beside it has one too
  await page.getByLabel("שאלה", { exact: true }).fill("מה עושים אחרי הכנסה?");
  await page.getByRole("button", { name: "שמירת הכרטיסייה" }).click();
  await expect(page.getByText("הכרטיסייה נשמרה")).toBeVisible();
  const cards = await demoTable<{ front: string; source?: string }>(page, "flashcards");
  expect(cards.find((c) => c.front === "מה עושים אחרי הכנסה?")?.source).toMatch(/עמ׳ 2/);
  await expectNoOverflow(page, "studio");
});

test("split study from the notebook: a quote survives closing at once", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => localStorage.setItem("havruta.notes.mode", "raw"));
  await enterDemo(page);
  await go(page, `#/notebooks/${encodeURIComponent(await course(page))}`);
  await page.locator("[data-inside] [data-note]").first().click();
  const study = async () => { await page.getByRole("button", { name: /^אפשרויות/ }).click(); await page.getByRole("menuitem", { name: "לימוד עם PDF לצד המחברת" }).click(); };
  await study();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const area = page.locator("main textarea").first();
  await area.fill("טקסט חדש לגמרי");
  await study(); // leaves the editor before its delayed save
  await expect(page.getByRole("dialog").locator("textarea").first()).toHaveValue("טקסט חדש לגמרי");
  const inner = page.getByRole("dialog").locator("textarea").first();
  await inner.fill("טקסט מתוך המסך המפוצל");
  await page.getByRole("dialog").getByRole("button", { name: "סגירה" }).click();
  await expect(area).toHaveValue("טקסט מתוך המסך המפוצל");
  await page.waitForTimeout(900);
  expect((await demoTable<{ body: string }>(page, "notes")).some((n) => n.body === "טקסט מתוך המסך המפוצל")).toBe(true);
});

test("syllabus scan: review, then the course is set up", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  const id = await open(page, "tab=notes&view=syllabus&scan=1");
  await page.getByText("או הדביקו את הטקסט של הסילבוס").click();
  await page.getByRole("textbox", { name: "או הדביקו את הטקסט של הסילבוס" }).fill("מבחן סופי 70%\nתרגילי בית 30% (מגן)\nיש להגיש 9 מתוך 11 תרגילים\nמועד א׳: 12.2.2099\nשבוע 1: ערימות בינומיות\nשבוע 2: עצי קטעים");
  await page.getByRole("button", { name: "סריקת הטקסט" }).click();
  await expect(page.getByText("סה״כ 100%")).toBeVisible();
  await page.getByRole("checkbox", { name: "עצי קטעים" }).uncheck();
  // The calendar already has a first sitting on another day: offered as an update, and only if the student ticks it.
  const sitting = page.getByRole("checkbox", { name: "מועד א׳" });
  await expect(sitting).not.toBeChecked(); await sitting.check();
  await expect(page.getByText("עדכון לקיים").first()).toBeVisible();
  await expectNoOverflow(page, "scan review");
  await page.getByRole("button", { name: "שמירה בקורס" }).click();
  await expect(page.getByTestId("scheme")).toContainText("70%");
  await expect(page.locator("span", { hasText: "ערימות בינומיות" })).toBeVisible();
  await expect(page.getByText("עצי קטעים")).toHaveCount(0);
  const planner = (await demoTable<{ id: string; kind: string; courseId?: string; title: string; due: number }>(page, "plannerItems")).filter((p) => p.kind === "exam" && p.courseId === id && /מועד א/.test(p.title));
  expect(planner.map((p) => new Date(p.due * 1000).getFullYear())).toEqual([2099]); // moved, no second one
});

test("syllabus scan finds the course information by itself", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  const id = (await demoTable<{ id: string }>(page, "courses")).map((c) => c.id).sort()[1];
  await go(page, `#/course/${encodeURIComponent(id)}?tab=notes&view=syllabus`);
  await page.getByRole("button", { name: "סרוק סילבוס" }).click();
  await expect(page.getByTestId("scan-from")).toContainText("מידע כללי על הקורס");
  await expect(page.getByText("סה״כ 100%")).toBeVisible();
  // The lecturer is already in the course from Moodle, without an address: an update, not a second person.
  const staff = page.getByTestId("scan-staff");
  await expect(staff.getByRole("checkbox")).toHaveCount(1); await expect(staff.getByRole("checkbox")).toBeChecked();
  await expect(staff).toContainText("עדכון לקיים"); await expect(staff).toContainText("+ מייל (lecturer@example.org)");
  await expectNoOverflow(page, "scan found");
  await page.getByRole("button", { name: "קובץ אחר" }).click();
  await expect(page.getByText("נמצא בחומרי הקורס")).toBeVisible();
  await page.getByRole("button", { name: /מידע כללי על הקורס/ }).click();
  await page.getByRole("button", { name: "שמירה בקורס" }).click();
  await expect(page.getByTestId("scheme")).toContainText("75%");
  // Scanned again: nothing left to change, and one lecturer in the header.
  await page.getByRole("button", { name: "סרוק סילבוס" }).click();
  await expect(page.getByText("הכול כבר מעודכן", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("header, main").getByRole("button", { name: /אורי דוגמה/ }).first().click();
  await expect(page.getByRole("dialog", { name: "סגל הקורס" }).getByText("lecturer@example.org")).toHaveCount(1);
});

test("partner mode: room, task, link and hand-in", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await open(page, "tab=assignments");
  await page.getByRole("button", { name: "עבודה בזוגות" }).first().click();
  await page.getByRole("button", { name: "יצירת קישור לשותף" }).click();
  const box = page.getByTestId("partner");
  await box.getByLabel("הוספת משימה").fill("שאלה 1");
  await box.getByLabel("הוספת משימה").press("Enter");
  await expect(box.getByText("שאלה 1")).toBeVisible();
  await box.getByLabel("הוספת קישור עבודה").fill("overleaf.com/project/1");
  await box.getByLabel("הוספת קישור עבודה").press("Enter");
  await expect(box.getByRole("link", { name: "Overleaf" })).toHaveAttribute("href", "https://overleaf.com/project/1");
  await box.getByRole("button", { name: "הוגש למודל" }).click();
  await expect(box.getByRole("status")).toContainText("הוגש למודל על ידי");
  await expectNoOverflow(page, "partner");
  await go(page, "#/groups");
  await expect(page.getByText(/^בזוג:/)).toHaveCount(0);
});

test("after the exam: days passed and an appeal text", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await open(page, "tab=examhub");
  await expect(page.getByTestId("after-exam")).toContainText("עברו 9/14 ימים");
  await page.getByRole("button", { name: "כתיבת ערעור" }).click();
  await page.getByLabel("שאלה/סעיף", { exact: true }).fill("3ב");
  await page.getByLabel("קיבלתי", { exact: true }).fill("4");
  await page.getByLabel("נימוק עובדתי").fill("הפתרון נכון לפי הגדרה 2");
  await expect(page.getByLabel("הנוסח (אפשר לערוך)")).toHaveValue(/ניקוד שהתקבל: 4[\s\S]*הפתרון נכון לפי הגדרה 2/);
  await expectNoOverflow(page, "appeal");
  await settle(page);
});
