import { enterDemo, expect, go, test } from "./fixtures";

test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 780 } });

/** Small buttons keep their look, and a finger that lands a little outside still presses them. */
test("small buttons have a finger-sized touch area, and buttons inside cards still get their own taps", async ({ page, errors }) => {
  void errors;
  await enterDemo(page);
  for (const r of ["", "grades", "calendar", "calendar?view=month", "schedule", "groups", "cards"]) {
    await go(page, `#/${r}`);
    // While screens cross-fade, the page underneath can't be hit.
    await expect.poll(() => page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.tagName)).not.toBe("HTML");
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      for (const b of document.querySelectorAll<HTMLElement>("#main button, #main [role=button]")) {
        b.scrollIntoView({ block: "center" });
        const q = b.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2;
        if (q.width < 5 || q.height < 5 || x < 0 || x > innerWidth || b.matches(":disabled") || b.closest("[inert]")) continue;
        const hit = document.elementFromPoint(x, y);
        if (hit && hit.closest("button, a, summary, [role=button]") !== b && !b.contains(hit) && !hit.closest(".fixed, .sticky, nav")) out.push(`${(b.innerText || b.ariaLabel || "").slice(0, 30)} is covered by ${hit.tagName} ${String(hit.className).slice(0, 60)}`);
      }
      return out;
    });
    expect(bad, `#/${r}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth), `#/${r} width`).toBe(true);
  }
  // The add button of a small chip: 14px above its top edge still counts.
  await go(page, "#/");
  const grown = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#main button")].filter((b) => { const h = b.getBoundingClientRect().height; return h > 0 && h < 30 && !b.closest(".overflow-x-auto, [data-dense]") && !b.querySelector("button,a"); }).every((b) => parseFloat(getComputedStyle(b, "::after").height) >= 39.5));
  expect(grown).toBe(true);
});
