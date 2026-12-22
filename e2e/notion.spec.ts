import { strToU8, zipSync } from "fflate";
import { demoTable, enterDemo, expect, expectNoOverflow, go, settle, test } from "./fixtures";

const SHOTS = process.env.NOTION_SHOTS;
const A = "0123456789abcdef0123456789abcdef", B = "fedcba9876543210fedcba9876543210";
/** What Notion really gives: an archive inside an archive, ids in the names, Hebrew links URL-encoded. */
const notionZip = () => Buffer.from(zipSync({ "ExportBlock-1-Part-1.zip": zipSync({
  [`מבני נתונים ${A}.md`]: strToU8(`# מבני נתונים\n\nהשבוע: [עצי חיפוש](${encodeURIComponent("מבני נתונים")}%20${A}/${encodeURIComponent("עצי חיפוש")}%20${B}.md)\n\n- [x] לקרוא פרק 3\n- [ ] תרגיל 2\n    - סעיף א\n`),
  [`מבני נתונים ${A}/עצי חיפוש ${B}.md`]: strToU8(`# עצי חיפוש\n\nגובה מאוזן: $h = O(\\log n)$\n\n$$\nT(n) = 2T(n/2) + n\n$$\n\n<details>\n<summary>מה הגובה של עץ AVL?</summary>\n\n$O(\\log n)$\n\n</details>\n\n<aside>\n💡 מופיע במבחן\n\n</aside>\n\n- **עלה** — צומת בלי ילדים\n\n![Untitled](Untitled.png)\n\n| פעולה | זמן |\n| --- | --- |\n| חיפוש | $O(h)$ |\n`),
  [`Tasks ${A}.csv`]: strToU8("Name\nx"),
}) }));

for (const [width, lang, dark] of [[375, "he", false], [1440, "he", true], [375, "en", true], [1440, "en", false]] as const) {
  test(`notion import: notes, formula sheet and cards, ${width}px ${lang}${dark ? " dark" : ""}`, async ({ page, errors }) => {
    const he = lang === "he", shot = async (n: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/notion-${n}-${width}-${lang}.png` }); };
    await page.setViewportSize({ width, height: 860 });
    await enterDemo(page, { lang, dark });
    const course = (await demoTable<{ courseId: string }>(page, "notes"))[0].courseId, at = `#/course/${encodeURIComponent(course)}?tab=notes`;
    await go(page, at);
    await page.getByRole("button", { name: he ? "ייבוא מ-Notion" : "Import from Notion" }).click();
    const box = page.getByRole("dialog");
    await expect(box).toContainText("Markdown & CSV");
    await expectNoOverflow(page, "notion drop"); await shot("1drop");
    await page.getByTestId("notion-file").setInputFiles({ name: "Export.zip", mimeType: "application/zip", buffer: notionZip() });
    await expect(box.getByRole("checkbox")).toHaveCount(2);
    await expect(box).toContainText(he ? "נוסחאות" : "formulas");
    await expectNoOverflow(page, "notion pages"); await shot("2pages");
    await box.getByRole("button", { name: he ? "ייבוא 2 דפים" : "Import 2 pages" }).click();
    await expect(page.getByTestId("notion-done")).toBeVisible(); await shot("3done");
    // Cards first: the toggle and the bold term, without any AI.
    await page.getByTestId("notion-done").getByRole("button", { name: he ? "חילוץ כרטיסיות מהסיכום" : "Extract flashcards" }).click();
    const cards = page.getByRole("dialog");
    await expect(cards.getByText("מה הגובה של עץ AVL?")).toBeVisible(); await expect(cards.getByText("צומת בלי ילדים")).toBeVisible();
    await expectNoOverflow(page, "notion cards"); await shot("4cards");
    await cards.getByRole("button", { name: he ? /^הוספת/ : /^Add/ }).click();
    await expect.poll(async () => (await demoTable<{ front: string }>(page, "flashcards")).some((c) => c.front === "עלה")).toBe(true);
    await page.getByTestId("notion-done").getByRole("button", { name: he ? /3 עמודות/ : /3 columns/ }).click();
    await expect(page.locator("#cheat-sheet")).toContainText("מופיע במבחן");
    await settle(page, 500); await shot("5sheet");
    await page.getByRole("button", { name: he ? "חזרה לפתקים" : /Back to/ }).click();
    const notes = await demoTable<{ title: string; body: string }>(page, "notes");
    const main = notes.find((n) => n.title.startsWith("מבני נתונים") && n.body.includes("השבוע"))!, sub = notes.find((n) => n.title === "עצי חיפוש" && n.body.includes("[!toggle]"))!;
    expect(main.body).toContain("[[עצי חיפוש]]"); expect(sub.body).not.toMatch(/<\/?(details|summary|aside)/);
    await page.getByRole("complementary").getByRole("button", { name: /עצי חיפוש/ }).last().click();
    await page.getByRole("button", { name: he ? "תצוגה מקדימה" : "Preview", exact: true }).click();
    await expect(page.locator("details.md-toggle summary").first()).toBeVisible();
    await page.locator("details.md-toggle summary").first().click();
    await settle(page, 500); await expectNoOverflow(page, "notion note"); await shot("6note");
    expect(errors).toEqual([]);
  });
}
