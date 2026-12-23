import { enterDemo, expect, go, test } from "./fixtures";
import he from "../src/i18n/he.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };

for (const v of [{ lang: "he", w: 360 }, { lang: "en", w: 375 }, { lang: "he", w: 1280 }] as const) {
  test.describe(`${v.lang} ${v.w}px`, () => {
    test.use({ viewport: { width: v.w, height: 780 }, hasTouch: v.w < 500, isMobile: v.w < 500 });
    test("the course color stands beside the text in flashcards and the notebook", async ({ page, errors }) => {
      void errors;
      await enterDemo(page, { lang: v.lang }, "stress");
      for (const r of ["#/cards", "#/notes"]) {
        await go(page, r);
        await expect(page.locator("[data-tool-course] [data-color-button]").first()).toBeVisible();
        expect(await page.evaluate(() => [...document.querySelectorAll("[data-tool-course]")].flatMap((card) => {
          const q = card.querySelector("[data-color-button]")!.getBoundingClientRect(), hits: string[] = [];
          const tw = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
          while (tw.nextNode()) {
            const g = document.createRange(); g.selectNodeContents(tw.currentNode);
            for (const x of g.getClientRects()) if (x.width && x.right > q.left && x.left < q.right && x.bottom > q.top && x.top < q.bottom) hits.push(tw.currentNode.textContent!);
          }
          return hits;
        })), r).toEqual([]);
      }
    });
  });
}

test("a long review ends with 'see more', not with the list of colleges", () => {
  expect(he.campus.more).toBe("לראות עוד"); expect(en.campus.more).toBe("Read more");
  expect(he.campus.moreSites).toContain("מכללות");
});
