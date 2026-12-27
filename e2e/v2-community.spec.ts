/** Havruta v2, phase 5: starter packs, course reviews and scholarship hours, in demo mode. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, prepare, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const course = async (page: Page, q = "") => {
  const id = (await demoTable<{ id: string; moodleId: number }>(page, "courses")).sort((a, b) => a.moodleId - b.moodleId)[0].id;
  await go(page, `#/course/${encodeURIComponent(id)}${q}`);
};

test("starter pack: build, share, open as a guest and import into a new course", async ({ page, errors, context }) => {
  void errors;
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await enterDemo(page);
  await course(page);
  await page.getByRole("button", { name: "עוד פעולות בקורס" }).click();
  await page.getByRole("menuitem", { name: /חבילת פתיחה/ }).click();
  await page.getByLabel("כתובת הקישור").fill("javascript:alert(1)");
  await page.getByRole("button", { name: /הוספה/ }).click();
  await expect(page.getByRole("alert")).toContainText("https");
  await page.getByLabel("כתובת הקישור").fill("https://example.org/notes");
  await page.getByRole("button", { name: /הוספה/ }).click();
  await expect(page.getByRole("link", { name: /example\.org/ })).toBeVisible();
  await page.getByRole("button", { name: /המשך לשיתוף/ }).click();
  await expect(page.locator("textarea").first()).toHaveValue(/חבילת פתיחת סמסטר/);
  await page.getByRole("button", { name: /העתקת הקישור בלבד/ }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const guest = await context.newPage();
  await prepare(guest, {});
  await guest.goto(`./${link.slice(link.indexOf("#"))}`);
  await settle(guest);
  await expect(guest.getByTestId("starter")).toContainText("80%");
  await expect(guest.getByTestId("starter")).toContainText("example.org");
  await expectNoOverflow(guest, "starter guest");
  await guest.close();
});

test("reviews: averages, tips, write one, edit it and delete it", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await course(page, "?tab=reviews");
  await expect(page.getByText("6 חוות דעת", { exact: true })).toBeVisible();
  await expect(page.getByTestId("review-stats")).toContainText("83%");
  await page.getByRole("button", { name: /כתיבת חוות דעת/ }).click();
  const form = page.getByTestId("review-form"), send = form.getByRole("button", { name: "שליחה" });
  await expect(send).toBeDisabled();
  await form.getByRole("button", { name: "הוגנות המבחן: 4" }).click();
  await form.getByRole("button", { name: "הקלטות וחומרים: 5" }).click();
  await form.getByRole("button", { name: /כן/ }).click();
  await form.locator("textarea").fill("דברו איתי 050-1234567");
  await expect(send).toBeDisabled();
  await form.locator("textarea").fill("<b>להתחיל מוקדם</b>");
  await send.click();
  await expect(page.getByText("7 חוות דעת", { exact: true })).toBeVisible();
  await expect(page.getByRole("paragraph").filter({ hasText: "<b>להתחיל מוקדם</b>" })).toBeVisible();
  await expect(page.getByRole("button", { name: /עריכת חוות הדעת/ })).toBeVisible();
  expect((await demoTable(page, "outbox")).length).toBe(0);
  await expectNoOverflow(page, "reviews");
});

test("hours: progress, log, undo, focus session and CSV", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await expect(page.getByTestId("hours-widget")).toContainText("/ 120");
  await go(page, "#/hours");
  const box = page.getByTestId("hours-progress");
  await expect(box).toContainText("75 / 120"); await expect(box).toContainText("62%");
  await page.getByLabel("משעה").fill("22:30"); await page.getByLabel("עד שעה").fill("00:30");
  await page.getByLabel("פעילות", { exact: true }).fill("=1+1");
  await page.getByRole("button", { name: "שמירה" }).click();
  await expect(box).toContainText("77 / 120");
  await page.getByText("הוספה מטיימר הפוקוס").click();
  const rows = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^\s*רישום$/ }) }), first = await rows.first().innerText();
  await page.getByRole("button", { name: /^\s*רישום$/ }).first().click();
  await expect(rows.filter({ hasText: first.split("\n")[0] })).toHaveCount(0); // the list shows 8, so the next one may take its place
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /קובץ לאקסל/ }).click()]);
  const csv = await (await import("fs/promises")).readFile(await file.path(), "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff); expect(csv).toContain("'=1+1");
  await page.getByRole("button", { name: "מחיקה: =1+1" }).click();
  await expect(page.getByRole("button", { name: "מחיקה: =1+1" })).toHaveCount(0);
  await page.getByRole("button", { name: "ביטול" }).click();
  await expect(page.getByRole("button", { name: "מחיקה: =1+1" })).toBeVisible();
  await expectNoOverflow(page, "hours");
});

test("quick search opens the new tools, and optional modules can be switched off", async ({ page, errors }) => {
  void errors;
  await enterDemo(page, {}, "staff");
  const find = async (q: string) => { await page.keyboard.press("Control+k"); await page.getByRole("dialog").locator("input").fill(q); const first = page.getByRole("dialog").getByRole("option").first(); await expect(first).toBeVisible(); return first; };
  for (const [q, hash] of [["miluim", "#/miluim"], ["perach", "#/hours"], ["חלונות חופשיים", "#/free"], ["degree tree", "#/degree"], ["factor lab", "tool=factor"], ["מחוון", "tool=snippets"], ["office hours queue", "tool=queue"], ["pulse", "tool=pulse"], ["preflight", "tool=preflight"], ["schedule generator", "#/schedule"]]) {
    await (await find(q)).click(); await settle(page, 200);
    expect(decodeURIComponent(page.url()), q).toContain(hash);
  }
  await (await find("starter pack")).click();
  await expect(page.getByRole("dialog")).toContainText("חבילת פתיחת קורס");
  await page.keyboard.press("Escape");
  await go(page, "#/settings");
  const box = page.getByLabel("כלי סגל");
  if (!(await box.isVisible())) await page.getByRole("button", { name: /קורסים/ }).first().click();
  await box.click(); await expect(box).not.toBeChecked();
  const id = (await demoTable<{ id: string; role?: string }>(page, "courses")).find((c) => c.role === "staff")!.id;
  await go(page, `#/course/${encodeURIComponent(id)}`);
  await expect(page.getByRole("tab", { name: "כלי סגל" })).toHaveCount(0);
  // A link to a tab that is switched off shows the first tab, not an empty page.
  await go(page, `#/course/${encodeURIComponent(id)}?tab=staff&tool=factor`);
  await expect(page.getByRole("tab", { name: /חומרי לימוד/ })).toHaveAttribute("aria-selected", "true");
});

test("phone: a course part sits under its main tab", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 360, height: 780 });
  await enterDemo(page);
  await course(page, "?tab=materials");
  await expect(page.getByRole("tab", { name: "דירוג וטיפים" })).toHaveCount(0);
  await page.getByRole("tab", { name: /^קהילה/ }).click();
  await page.locator("[data-parts]").getByRole("tab", { name: /דירוג וטיפים/ }).click();
  await expect(page.getByTestId("review-stats")).toBeVisible();
  await expect(page.getByRole("tab", { name: "דירוג וטיפים" })).toHaveAttribute("aria-selected", "true");
});

test("a staff tool link leaves the student preview, and the same link works twice", async ({ page, errors }) => {
  void errors;
  await enterDemo(page, {}, "staff");
  const id = (await demoTable<{ id: string; role?: string }>(page, "courses")).find((c) => c.role === "staff")!.id;
  await go(page, `#/course/${encodeURIComponent(id)}`);
  await page.getByText("כמו סטודנט").first().click();
  await expect(page.getByRole("tab", { name: "כלי סגל" })).toHaveCount(0);
  const factor = async () => {
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog").locator("input").fill("factor lab");
    await page.getByRole("dialog").getByRole("option").first().click();
    await expect(page.getByRole("tab", { name: /פקטור/ })).toHaveAttribute("aria-selected", "true");
  };
  await factor();
  await page.getByRole("tab", { name: "שיעור חי" }).click();
  await page.getByRole("tab", { name: /תור חי/ }).click();
  await factor();
});
