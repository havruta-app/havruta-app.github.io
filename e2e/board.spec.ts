/** The shared board as a tool for solving together: it opens at once, tidies shapes, keeps arrows attached, has pages, formulas and PDFs. */
import type { Page } from "@playwright/test";
import { demoTable, enterDemo, expectNoOverflow, go, test, expect } from "./fixtures";

const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
interface Item { id: string; kind: string; x: number; y: number; w: number; h: number; tex?: boolean; text?: string; lock?: boolean; from?: [string, number, number]; to?: [string, number, number] }
const items = async (page: Page): Promise<Item[]> => {
  const row = (await demoTable<{ key: string; value: { els?: Item[] } }>(page, "kv")).find((r) => r.key.includes("demo-group-ds") && Array.isArray(r.value?.els));
  return row?.value.els ?? [];
};
/** A tiny PDF with `n` pages; the reader rebuilds its missing table of contents. */
const pdf = (n: number) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count ${n}/Kids[${Array.from({ length: n }, (_, i) => `${10 + i * 2} 0 R`).join(" ")}]>>endobj\n3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n${
  Array.from({ length: n }, (_, i) => { const s = `BT /F1 28 Tf 60 720 Td (Question ${i + 1}) Tj ET`; return `${10 + i * 2} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${11 + i * 2} 0 R>>endobj\n${11 + i * 2} 0 obj<</Length ${s.length}>>stream\n${s}\nendstream\nendobj\n`; }).join("")}trailer<</Root 1 0 R>>\n%%EOF`);

for (const [w, h] of [[1440, 900], [360, 780]] as const) {
  test(`board tools ${w}px: opens at once, tidy shapes, held arrows, pages, formula, PDF`, async ({ page, errors }) => {
    void errors;
    await page.setViewportSize({ width: w, height: h });
    await enterDemo(page);
    await go(page, "#/groups/demo-group-ds?tab=board");
    const canvas = page.locator("[data-board] canvas").first();
    await expect(canvas).toBeVisible(); // no button in between
    const btn = (name: string | RegExp) => page.locator("[data-board]").getByRole("button", { name });
    const add = async (name: string) => { await btn("צורות").click(); await page.getByRole("menuitem", { name }).or(page.getByRole("menuitemradio", { name })).first().click(); };

    // A page of our own, empty.
    await btn("עמוד חדש").click();
    await expect(page.locator("[data-board-pages]")).toContainText("2 מתוך 2");
    { const a = (await page.locator("[data-board-pages]").boundingBox())!, b = (await btn("יציאה מהחדר").boundingBox())!, c = (await page.locator("[data-board]").getByText("אחד בחדר").locator("..").boundingBox())!; expect(a.x).toBeGreaterThanOrEqual(c.x + c.width); expect(c.x).toBeGreaterThan(b.x); } // the bars do not touch
    await expect(canvas).toHaveAttribute("aria-label", "לוח משותף, 0 פריטים");
    const box = (await canvas.boundingBox())!, cx = box.x + box.width / 2, cy = box.y + box.height / 2 - 40;
    const old = (await items(page)).length;

    // A crooked circle; one tap makes it a real one, and undo gives the drawing back.
    await btn("עט").click();
    await page.mouse.move(cx + 60, cy); await page.mouse.down();
    for (let i = 1; i <= 40; i++) await page.mouse.move(cx + Math.cos(i / 6.4) * (60 + (i % 3) * 2), cy + Math.sin(i / 6.4) * (57 + (i % 2) * 3));
    await page.mouse.up();
    await shot(page, `offer-${w}`);
    await page.locator("[data-board-offer]").click();
    await expect.poll(async () => (await items(page)).at(-1)?.kind).toBe("ellipse");
    const circle = (await items(page)).at(-1)!;
    expect(circle.w).toBe(circle.h);
    await btn("ביטול").click();
    await expect.poll(async () => (await items(page)).at(-1)?.kind).toBe("stroke");
    await btn("ביטול").click();
    await expect.poll(async () => (await items(page)).length).toBe(old);

    // Resting the pen at the end does the same without a tap.
    await page.mouse.move(cx - 60, cy - 40); await page.mouse.down();
    for (const [x, y] of [[60, -38], [62, 40], [-58, 41], [-60, -38]]) await page.mouse.move(cx + x, cy + y, { steps: 10 });
    await page.waitForTimeout(700); await page.mouse.up();
    await expect.poll(async () => (await items(page)).at(-1)?.kind).toBe("rect");

    // An arrow that ends on the rectangle holds on to it.
    await add("חץ");
    await page.mouse.move(cx, cy + 170); await page.mouse.down(); await page.mouse.move(cx + 2, cy + 48, { steps: 6 }); await page.mouse.up();
    await expect.poll(async () => (await items(page)).at(-1)?.kind).toBe("arrow");
    const rect = (await items(page)).at(-2)!, arrow = (await items(page)).at(-1)!;
    expect(arrow.to).toEqual([rect.id, 0.5, 1]);
    expect(arrow.y + arrow.h).toBeCloseTo(rect.y + rect.h, 3);
    await btn("בחירה והזזה").click();
    await page.mouse.move(cx - 60, cy); await page.mouse.down(); await page.mouse.move(cx - 25, cy - 50, { steps: 6 }); await page.mouse.up();
    await expect.poll(async () => { const all = await items(page), r = all.find((e) => e.id === rect.id)!, a = all.find((e) => e.id === arrow.id)!; return r.y !== rect.y && Math.abs(a.y + a.h - r.y - r.h) + Math.abs(a.x + a.w - r.x - r.w / 2) < 0.01; }).toBe(true);
    await shot(page, `arrow-${w}`);

    // A tree, ready to fill in, on a third page; then a formula.
    await btn("עמוד חדש").click();
    await add("עץ");
    await expect(canvas).toHaveAttribute("aria-label", "לוח משותף, 13 פריטים");
    await shot(page, `tree-${w}`);
    await add("נוסחה");
    const math = page.locator("[data-board-math]");
    await math.getByRole("button", { name: "a/b" }).click();
    await page.keyboard.type("n(n+1)");
    await expect(math.getByRole("textbox")).toHaveValue("\\frac{n(n+1)}{}");
    await math.getByRole("textbox").fill("\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2} + \\sqrt{x_1^2}");
    await expectNoOverflow(page, "formula");
    await shot(page, `math-${w}`);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await items(page)).at(-1)).toMatchObject({ kind: "text", tex: true });
    await shot(page, `mathon-${w}`);

    // An exam as PDF: too long, so the pages are chosen; it lands on a page of its own and cannot be dragged by mistake.
    await page.locator('[data-board] input[type="file"]').setInputFiles({ name: "exam.pdf", mimeType: "application/pdf", buffer: pdf(14) });
    await expect(page.getByText("בקובץ 14 עמודים")).toBeVisible();
    await page.getByLabel("עד", { exact: true }).fill("2");
    await shot(page, `pdfask-${w}`);
    await btn("הוספה ללוח").click();
    await expect(page.locator("[data-board-pages]")).toContainText("4 מתוך 4");
    await expect(canvas).toHaveAttribute("aria-label", "לוח משותף, 2 פריטים", { timeout: 15_000 });
    await expect.poll(async () => (await items(page)).filter((e) => e.kind === "image").map((e) => e.lock)).toEqual([true, true]);
    const pages = (await items(page)).filter((e) => e.kind === "image");
    await btn("בחירה והזזה").click();
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 50, cy + 50, { steps: 4 }); await page.mouse.up();
    expect((await items(page)).filter((e) => e.kind === "image").map((e) => e.x)).toEqual(pages.map((e) => e.x));
    await shot(page, `pdf-${w}`);

    // Back to the first page: what was there is still there.
    for (let i = 0; i < 3; i++) await btn("העמוד הקודם").click();
    await expect(page.locator("[data-board-pages]")).toContainText("1 מתוך 4");
    await expect(canvas).not.toHaveAttribute("aria-label", "לוח משותף, 0 פריטים");
    await expectNoOverflow(page, "board");
  });
}
