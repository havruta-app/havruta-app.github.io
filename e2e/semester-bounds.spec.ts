import { demoTable, enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";

interface Row { id: string; from?: string; until?: string; source: string; deleted?: boolean }
test("timetable classes stop when the semester ends; changing the dates updates the same rows", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  await go(page, "#/schedule");
  const line = page.locator("[data-bounds]").first();
  await expect(line).toContainText("14/03/2027 – 25/06/2027"); await expect(line).toContainText("לפי קטלוג הקורסים");
  await page.getByRole("button", { name: "ייבא ליומן חברותא" }).click();
  const box = page.getByRole("dialog");
  await expect(box.locator("[data-bounds]")).toContainText("25/06/2027");
  await box.getByRole("button", { name: "ייבא ליומן", exact: true }).click();
  const rows = async () => (await demoTable<Row>(page, "classes")).filter((c) => c.source === "timetable" && !c.deleted);
  await expect.poll(async () => (await rows()).length).toBeGreaterThan(2);
  const before = await rows();
  expect(before.every((r) => r.from === "2027-03-14" && r.until === "2027-06-25")).toBe(true);

  await line.getByRole("button", { name: "שינוי" }).click();
  await line.locator("input[type=date]").nth(1).fill("2027-06-11");
  await line.getByRole("button", { name: "שמירה" }).click();
  await expect(line).toContainText("תאריכים שקבעתם");
  await expect.poll(async () => (await rows()).every((r) => r.until === "2027-06-11")).toBe(true);
  expect((await rows()).map((r) => r.id).sort()).toEqual(before.map((r) => r.id).sort());
  await expectNoOverflow(page, "timetable dates");
  await line.getByRole("button", { name: "חזרה לתאריכים האוטומטיים" }).click();
  await expect.poll(async () => (await rows()).every((r) => r.until === "2027-06-25")).toBe(true);
});
