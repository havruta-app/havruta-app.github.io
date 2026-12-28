import { expect, test } from "@playwright/test";
import { enterDemo, expectNoOverflow, go, settle } from "./fixtures";

/** A real directory handle without the system's window: folders in the browser's private storage. */
async function folders(page: import("@playwright/test").Page) {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const put = async (path: string, text: string) => {
      const parts = path.split("/"), name = parts.pop()!; let d = root;
      for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close();
    };
    await put("Lectures 2026/week 1/intro.txt", "one"); await put("Lectures 2026/graphs.txt", "two"); await put("Everything/Unknown thing/x.txt", "x");
    const next = ["Lectures 2026", "Everything"];
    (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = async () => root.getDirectoryHandle(next.shift()!);
  });
}
test("a folder is linked straight to a course, and another one to all of them", async ({ page }) => {
  await enterDemo(page, { lang: "en" });
  const id = await page.evaluate(() => new Promise<string>((ok) => { const o = indexedDB.open("HavrutaDemoDB"); o.onsuccess = () => { const q = o.result.transaction("courses").objectStore("courses").getAll(); q.onsuccess = () => ok(q.result[0].id); }; }));
  await go(page, `#/course/${encodeURIComponent(id)}?tab=notes`);
  await folders(page);
  await page.locator("[data-link-course-folder]").click();
  await expect(page.getByText(/Linked: Lectures 2026/).first()).toBeVisible();
  await page.getByRole("tab", { name: /My (notes|summaries)/ }).click();
  await expect(page.getByRole("button", { name: /^graphs/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^intro/ })).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem("havruta.scrollTo", "set-notesapps")); await go(page, "#/settings");
  const links = page.locator("[data-folder-link]");
  await expect(links).toHaveCount(1);
  await page.getByRole("button", { name: "Link another folder" }).click();
  await expect(links).toHaveCount(2);
  await expect(links.nth(1).getByText("Unknown thing").first()).toBeVisible();
  await settle(page);
  if (process.env.SHOTS) { await links.first().scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/folders.png` }); }
  await page.setViewportSize({ width: 375, height: 800 }); await expectNoOverflow(page, "folders");
});
test("on a phone the notebook says how files get there", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await enterDemo(page, { lang: "he" });
  await go(page, "#/notebooks");
  await expect(page.locator("[data-from-computer]").first()).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone-notes.png` });
  await expectNoOverflow(page, "notes");
  await page.getByRole("button", { name: "חיבור ענן" }).first().click();
  await expect(page.locator("#set-cloud")).toBeInViewport();
});
