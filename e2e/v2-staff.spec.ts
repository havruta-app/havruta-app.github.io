/** Havruta v2, phase 4: tools for teaching staff, in demo mode. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";
import type { Page } from "@playwright/test";

const open = async (page: Page, q: string) => {
  const id = (await demoTable<{ id: string; role?: string }>(page, "courses")).find((c) => c.role === "staff")!.id;
  await go(page, `#/course/${encodeURIComponent(id)}?${q}`);
};

test("factor lab: live curve, and grades never reach storage", async ({ page, errors }) => {
  void errors;
  await enterDemo(page, {}, "staff");
  await open(page, "tab=staff&tool=factor");
  await expect(page.getByText("בזיכרון בלבד — נמחק אוטומטית בסגירת הלשונית")).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({ name: "g.csv", mimeType: "text/csv", buffer: Buffer.from("First name,ID number,Exam\nZebulon,313131313,40.25\nQuentin,323232323,53\nXanthe,343434343,54\nYorick,353535353,91\n") });
  await expect(page.getByTestId("factor-saved")).toHaveText("2");
  await page.getByLabel("סוג הפקטור").selectOption("expr");
  await page.getByLabel("נוסחה משלכם").fill("alert(1)");
  await expect(page.getByText(/הנוסחה לא תקינה/)).toBeVisible();
  await page.getByLabel("נוסחה משלכם").fill("x+20");
  await expect(page.getByTestId("factor-saved")).toHaveText("3");
  await expect(page.locator("code")).toHaveText("=round(min(100,[[exam]]+20))");
  // Another tool and back, or another screen and back: the file and the factor are still there.
  await page.getByRole("tab", { name: "תמונת מצב" }).click();
  await page.getByRole("tab", { name: "פקטור" }).click();
  await expect(page.getByTestId("factor-saved")).toHaveText("3");
  await go(page, "#/calendar");
  await open(page, "tab=staff&tool=factor");
  await expect(page.getByTestId("factor-saved")).toHaveText("3");
  const kept = JSON.stringify([await demoTable(page, "kv"), await demoTable(page, "grades"), await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }])]);
  expect(kept).not.toMatch(/40\.25|313131313|Zebulon/);
  await expectNoOverflow(page, "factor");
});

test("grading comments: keys, score, copy, next student and sharing", async ({ page, errors, context }) => {
  void errors;
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await enterDemo(page, {}, "staff");
  await open(page, "tab=staff&tool=snippets");
  await expect(page.getByTestId("graded-today")).toContainText("23");
  await page.keyboard.press("1"); await page.keyboard.press("3");
  await expect(page.getByTestId("snippet-score")).toHaveText("88");
  await page.getByLabel("הערה חדשה").fill("כתיב לא ברור (-2)");
  await page.getByRole("button", { name: "הוספה", exact: true }).click();
  await page.getByRole("button", { name: /כתיב לא ברור/ }).click();
  await expect(page.getByTestId("snippet-score")).toHaveText("86");
  await page.getByRole("button", { name: /העתקה ל-Moodle/ }).click();
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/[\u2066\u2069]/g, "")).toContain("ציון: 86/100");
  await expect(page.getByTestId("graded-today")).toContainText("24");
  await page.getByRole("button", { name: /איפוס לסטודנט הבא/ }).click();
  await expect(page.getByTestId("snippet-score")).toHaveText("100");
});

test("live queue: a guest joins, sees the place and is called", async ({ page, errors, context }) => {
  void errors;
  await enterDemo(page, {}, "staff");
  await open(page, "tab=staff&tool=queue");
  await page.getByLabel(/^חדר או קישור/).fill("https://zoom.us/j/1");
  await page.getByRole("button", { name: /פתיחת התור/ }).click();
  await expect(page.getByText("3 ממתינים")).toBeVisible();
  const link = await page.getByRole("link", { name: "פתיחת מסך הסטודנט" }).getAttribute("href");
  const guest = await context.newPage();
  await guest.goto(link!);
  await guest.getByLabel("איך לקרוא לך?").fill("נגה");
  await guest.getByRole("button", { name: "הצטרפות לתור" }).click();
  await expect(guest.getByTestId("queue-place")).toContainText("4");
  await expect(page.getByText("נגה")).toBeVisible();
  await expect(guest.getByText("מאיה")).toHaveCount(0);
  await expectNoOverflow(guest, "queue guest");
  await guest.reload(); // the place is kept
  await expect(guest.getByTestId("queue-place")).toContainText("4");
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: /קריאה לבא בתור/ }).click();
  await expect(guest.getByText("הגיע תורך!")).toBeVisible();
  await expect(guest.getByRole("link", { name: /כניסה לחדר/ })).toHaveAttribute("href", "https://zoom.us/j/1");
  await page.getByRole("button", { name: /סיום טיפול/ }).click();
  await expect(guest.getByText(/סיימת בתור/)).toBeVisible();
  await page.getByRole("button", { name: /השהיית הכניסה/ }).click();
  await expect(guest.getByText(/הכניסה לתור מושהית/)).toBeVisible();
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: /סיום המפגש/ }).click();
  await expect(guest.getByText("שעת הקבלה הסתיימה")).toBeVisible();
});

test("pulse: one vote per person", async ({ page, errors, context }) => {
  void errors;
  await enterDemo(page, {}, "staff");
  await open(page, "tab=staff&tool=pulse");
  await page.getByRole("button", { name: /פתיחת מד דופק/ }).click();
  const link = await page.getByRole("link", { name: "פתיחת מסך הסטודנט" }).getAttribute("href");
  const guest = await context.newPage();
  await guest.goto(link!);
  await guest.getByRole("button", { name: /איטי מדי/ }).click();
  await guest.getByLabel(/הכי פחות ברור/).fill("עצי AVL <b>x</b>");
  await guest.getByRole("button", { name: "שליחה" }).click();
  await expect(guest.getByText("תודה, התשובה התקבלה!")).toBeVisible();
  await expect(page.getByText("עצי AVL <b>x</b>")).toBeVisible();
  await guest.reload();
  await expect(guest.getByText("תודה, התשובה התקבלה!")).toBeVisible();
  await expectNoOverflow(guest, "pulse guest");
});

test("course check and clarifications", async ({ page, errors }) => {
  void errors;
  await enterDemo(page, {}, "staff");
  await open(page, "tab=staff&tool=preflight");
  await page.getByRole("button", { name: /בדיקת הקורס/ }).last().click();
  for (const x of [/תאריך הגשה מסמסטר קודם/, /פתרון גלוי לפני/, /קישור שלא יעבוד/, /תיקייה ריקה/, /מסתכמים ל-90%/]) await expect(page.getByText(x).first()).toBeVisible();
  await open(page, "tab=feed");
  await page.getByRole("button", { name: /הפקת הודעת הבהרות/ }).click();
  const text = page.getByLabel("נוסח ההודעה");
  await expect(text).toHaveValue(/צריך לממש לבד/);
  await expect(text).not.toHaveValue(/נועם|יואב|שיניתי במקום/);
  await page.getByRole("checkbox").last().check();
  await expect(text).toHaveValue(/שיניתי במקום/);
});

test("live queue: its Havruta room opens beside it, and the queue goes on from any screen", async ({ page, errors, context }) => {
  void errors;
  await enterDemo(page, {}, "staff");
  await open(page, "tab=staff&tool=queue");
  await page.getByRole("button", { name: /חדר חברותא|יצירת חדר/ }).click();
  await expect(page.getByLabel(/^חדר או קישור/)).toHaveValue(/#join=/);
  await page.getByRole("button", { name: /פתיחת התור/ }).click();
  const link = await page.getByRole("link", { name: "פתיחת מסך הסטודנט" }).getAttribute("href");
  const pages = context.pages().length;
  await page.getByRole("link", { name: /כניסה לחדר/ }).click();
  await expect(page.locator("[data-pane]")).toHaveCount(2);
  await expect(page.getByRole("timer").first()).toBeVisible();
  await expect(page.getByText("3 ממתינים")).toBeVisible();
  expect(context.pages().length).toBe(pages);
  await expect(page.locator("[data-live-dock]")).toHaveCount(0);
  // Away from the queue altogether: a new student is still answered.
  await page.setViewportSize({ width: 375, height: 800 });
  await go(page, "#/calendar");
  await expect(page.locator("[data-live-dock]")).toContainText("3 ממתינים");
  const guest = await context.newPage();
  await guest.goto(link!);
  await guest.getByLabel("איך לקרוא לך?").fill("נגה");
  await guest.getByRole("button", { name: "הצטרפות לתור" }).click();
  await expect(guest.getByTestId("queue-place")).toContainText("4");
  await expect(page.locator("[data-live-dock]")).toContainText("4 ממתינים");
  await expectNoOverflow(page, "queue dock");
  await page.locator("[data-live-dock]").click();
  await expect(page.getByText("נגה")).toBeVisible();
});
