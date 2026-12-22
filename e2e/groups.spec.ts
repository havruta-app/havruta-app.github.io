/** A study group: one thing on screen at a time, a board that fills the window and stays for next time, and tasks that move. */
import { enterDemo, expectNoOverflow, go, settle, test, expect } from "./fixtures";

for (const [w, h] of [[1440, 900], [375, 812]] as const) {
  test(`group workspace ${w}px: tabs, whiteboard, tasks, live room`, async ({ page, errors }) => {
    void errors;
    await page.setViewportSize({ width: w, height: h });
    await enterDemo(page);
    await go(page, "#/groups/demo-group-ds");
    const tab = (name: string) => page.getByRole("tab", { name });
    await expect(page.getByText("נפגשים ביום חמישי")).toBeVisible();
    await expectNoOverflow(page, "group chat");

    await tab("משימות").click();
    const col = (id: string) => page.locator(`[data-col=${id}]`);
    await col("todo").getByRole("button", { name: "העברה אל בכתיבה" }).first().click();
    await expect(col("todo").getByRole("listitem")).toHaveCount(1);
    await expect(col("writing").getByRole("listitem")).toHaveCount(2);
    await col("todo").getByRole("button", { name: "הוספת משימה" }).click();
    await page.keyboard.type("לתאם שיעור חזרה"); await page.keyboard.press("Enter"); await page.keyboard.press("Escape");
    await expect(col("todo").getByText("לתאם שיעור חזרה")).toBeVisible();
    // An open card holds everything inside its own column.
    await col("todo").getByText("לתאם שיעור חזרה").click();
    expect(await page.evaluate(() => [...document.querySelectorAll("[data-col] li *")].filter((e) => { const r = e.getBoundingClientRect(), c = e.closest("[data-col]")!.getBoundingClientRect(); return r.width && (r.left < c.left - 1 || r.right > c.right + 1); }).length)).toBe(0);
    await expectNoOverflow(page, "group tasks");

    await tab("לוח משותף").click();
    await expect(page).toHaveURL(/tab=board/);
    await page.getByRole("button", { name: "פתיחת הלוח" }).click();
    const canvas = page.locator("[data-board] canvas").first();
    await expect(canvas).toBeVisible(); await settle(page);
    const box = (await canvas.boundingBox())!;
    expect(box.height / h).toBeGreaterThan(0.75);
    const count = () => page.evaluate(() => (document.querySelector("[data-board] canvas") as HTMLCanvasElement).getAttribute("aria-label"));
    const before = await count();
    await page.mouse.move(box.x + 60, box.y + 120); await page.mouse.down(); await page.mouse.move(box.x + 160, box.y + 180, { steps: 8 }); await page.mouse.up();
    const undo = page.getByRole("button", { name: "ביטול", exact: true });
    await expect(undo).toBeEnabled();
    expect(await count()).not.toBe(before);
    if (w < 640) await page.getByRole("button", { name: "יציאה ממסך מלא" }).click();

    await tab("חדר חי").click();
    await expect(page.getByRole("toolbar", { name: "שליטה בחדר" })).toBeVisible();
    await expectNoOverflow(page, "live room");
    await page.getByRole("button", { name: "יציאה מהחדר" }).click();
    // Coming back: the drawing is still there.
    await tab("לוח משותף").click();
    await page.getByRole("button", { name: "פתיחת הלוח" }).click();
    await expect(canvas).toBeVisible();
    await expect.poll(count).not.toBe(before);
  });
}
