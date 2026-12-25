/** Havruta v2 features, end to end in demo mode. */
import { demoTable, expect, expectNoOverflow, enterDemo, go, test } from "./fixtures";

test("timetable: generator, constraints and prerequisites tree", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/schedule");
  await expect(page.getByText(/^מערכת 1 מתוך/)).toBeVisible();
  await page.getByText("לאפשר חפיפה בין הרצאות").click();
  await page.getByRole("slider").fill("3");
  await expect(page.getByText("לפחות 3 ימים בין מבחני מועד א׳")).toBeVisible();
  await page.getByRole("button", { name: "עוד כלים" }).click();
  await page.getByRole("menuitem", { name: "עץ תואר וקדמים" }).click();
  await expect(page.getByRole("heading", { name: "עץ התואר", exact: true })).toBeVisible();
  await page.locator('[data-node="02340218"]').click();
  await page.getByLabel("מה אם אדחה או אכשל בקורס הזה?").check();
  await expect(page.getByText(/דחיית .* חוסמת/)).toBeVisible();
  await expectNoOverflow(page, "degree tree");
});

test("free time: link opens for a guest with no account", async ({ page, errors, context }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/free");
  await page.getByLabel("השם שיופיע לחברים").fill("דנה");
  await page.getByRole("button", { name: "יצירת קישור והעתקה" }).click();
  const href = await page.getByRole("link", { name: "WhatsApp" }).getAttribute("href");
  const link = decodeURIComponent(href!).match(/#\/s\/u\/\S+/)![0];
  expect(link.length).toBeLessThan(250);
  const guest = await context.newPage();
  await guest.goto(`./${link}`);
  await expect(guest.getByRole("heading", { name: "השעות הפנויות של דנה" })).toBeVisible();
  await expect(guest.getByText(/כולם פנויים \(2\/2\)/).first()).toBeVisible();
  const cell = guest.locator('[data-day="0"][data-slot="0"]');
  await cell.click();
  await expect(cell).toHaveAttribute("aria-label", /מתוך 2/);
  await expectNoOverflow(guest, "free guest");
});

test("catalog import: a pasted table becomes searchable courses", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/schedule");
  await page.getByRole("button", { name: "עוד כלים" }).click();
  await page.getByRole("menuitem", { name: "ייבוא קטלוג" }).click();
  await page.getByLabel("טבלת קורסים").fill("10203; סטטיסטיקה למתחילים; 1; הרצאה; א; 10:00-12:00\n10203; סטטיסטיקה למתחילים; 1; תרגול; ג; 14:00-15:00");
  await page.getByRole("button", { name: "ייבוא קורס אחד" }).click();
  await page.getByLabel("חיפוש קורס").fill("סטטיס");
  await page.getByRole("button", { name: /סטטיסטיקה למתחילים/ }).click();
  await expect(page.locator('[data-lesson="10203"]')).toHaveCount(2);
});

test("what's new: changes card, jump to the file, mark all read", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  const card = page.locator("[data-changes]");
  await expect(card.getByText("מה השתנה מאז הסנכרון האחרון")).toBeVisible();
  await card.getByText("מבחנים ופתרונות").click();
  await expect(page.locator('[data-mod="190"]')).toBeInViewport();
  await go(page, "#/");
  await card.getByRole("button", { name: /סימון הכול כנקרא/ }).click();
  await expect(card).toHaveCount(0);
});

test("submission quota: lowest grade is dropped, and the rule can be changed", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  const ids = (await demoTable<{ id: string; fullname: string }>(page, "courses"));
  const lab = ids.find((c) => c.fullname.includes("פיזיקה"))!;
  await go(page, `#/course/${encodeURIComponent(lab.id)}?tab=grades`);
  await expect(page.getByText("הושמט", { exact: true })).toHaveCount(1);
  await expect(page.getByText(/3\/4 הוגשו/).first()).toBeVisible();
  await page.getByRole("button", { name: /חובת הגשה והשמטת ציונים/ }).click();
  const drop = page.getByLabel("הנמוכים שלא נספרים").first();
  await drop.fill("0"); await drop.blur();
  await expect(page.getByText("הושמט", { exact: true })).toHaveCount(0);
});

test("reserve duty dossier: impact, catch-up, extension; stays on the device", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/miluim");
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await page.getByLabel("מתאריך").fill(day(1));
  await page.getByLabel("עד תאריך").fill(day(12));
  await page.getByRole("button", { name: /הוספת תקופה/ }).click();
  await page.getByRole("button", { name: /הכול לרשימת ההשלמות/ }).click();
  await expect(page.getByText("ברשימת ההשלמות").first()).toBeVisible();
  await page.getByRole("button", { name: "דחיית כל המועדים אצלי" }).click();
  await expect(page.locator("s").first()).toBeVisible();
  await expect(page.getByLabel("תוכן המייל")).toHaveValue(/מילואים/);
  const row = (await demoTable<{ key: string; value: unknown }>(page, "kv")).find((r) => r.key === "miluim.dossier")!;
  expect(JSON.stringify(row.value)).not.toContain(day(12)); // sealed, not plain text
  await expectNoOverflow(page, "miluim");
});
