import { enterDemo, expect, expectNoOverflow, go, test } from "./fixtures";
const shot = process.env.SHOTS;

test("the degree tree builds itself, and the student corrects it", async ({ page, errors }) => {
  void errors;
  await enterDemo(page); await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("navigation").getByRole("link", { name: "עץ התואר" }).click();
  await expect(page.locator("[data-node]").first()).toBeVisible(); await expect(page.locator("[data-head]").first()).toBeVisible();
  if (shot) await page.screenshot({ path: `${shot}/degree-pc.png` });
  const node = page.locator('[data-node="02340218"]'), done = page.locator("[data-degree-counts]");
  const before = await done.textContent();
  await node.click(); await page.getByRole("button", { name: "עברתי", exact: true }).click();
  await expect(done).not.toHaveText(before!); await expect(node).toHaveAttribute("aria-label", /עברתי/);
  await page.getByRole("button", { name: "חזרה לזיהוי אוטומטי" }).click(); await expect(done).toHaveText(before!);
  await page.getByRole("button", { name: "לא קורס בתואר" }).click(); await expect(node).toHaveCount(0);
  await page.getByText("הוסרו מהעץ: 1").click(); await page.getByRole("button", { name: "החזרה" }).click(); await expect(node).toBeVisible();
  await page.getByRole("button", { name: "לפי קדמים" }).click(); await expect(page.locator("[data-head]")).toHaveCount(0); await expect(node).toBeVisible();
});

test("my degree on a phone: a group in the menu, and tools can be hidden", async ({ page, errors }) => {
  void errors;
  await enterDemo(page); await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "עוד", exact: true }).click();
  const group = page.getByRole("group", { name: "התואר שלי" }); await expect(group.getByRole("link")).toHaveCount(4);
  if (shot) await page.screenshot({ path: `${shot}/degree-more.png` });
  await group.getByRole("link", { name: "עץ התואר" }).click(); await expect(page.locator("[data-node]").first()).toBeVisible();
  await expectNoOverflow(page, "degree"); if (shot) await page.screenshot({ path: `${shot}/degree-phone.png` });
  await go(page, "#/settings#set-courses"); await page.locator("#grp-courses").getByLabel("תיק מילואים").click();
  await page.getByRole("button", { name: "עוד", exact: true }).click(); await expect(group.getByRole("link")).toHaveCount(3);
});
