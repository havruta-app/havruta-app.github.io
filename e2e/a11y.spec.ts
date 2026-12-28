/** Accessibility basics on every screen: icon-only buttons and links have a name, images have alt, inputs have labels. */
import { demoTable, enterDemo, go, test, expect } from "./fixtures";

const ROUTES = ["#/", "#/courses", "#/calendar?view=week", "#/calendar?view=board", "#/schedule", "#/free", "#/hours", "#/grades", "#/recordings", "#/groups", "#/groups/demo-group-ds", "#/groups/demo-group-ds?tab=tasks", "#/mail", "#/cards", "#/notebooks", "#/focus", "#/messages", "#/settings"];

async function problems(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const visible = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    // Text made only of symbols/emoji (no letters or digits) does not tell a screen reader what the control does.
    const onlySymbols = (s: string) => !!s.trim() && !/[\p{L}\p{N}]/u.test(s);
    for (const el of document.querySelectorAll("button, a[href], [role=button], [role=tab]")) {
      if (!visible(el) || el.closest("[aria-hidden=true]")) continue;
      const name = (el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("aria-labelledby") || "").trim();
      const text = (el.textContent || "").trim();
      if (!name && (!text || onlySymbols(text))) out.push(`${el.tagName.toLowerCase()} "${text.slice(0, 12)}" ${(el as HTMLElement).outerHTML.slice(0, 120)}`);
    }
    // Reachable with Tab but nothing drawn in it: the focus disappears there.
    for (const el of document.querySelectorAll<HTMLElement>("a[href], button")) {
      if (visible(el) || !el.checkVisibility({ visibilityProperty: true }) || el.tabIndex < 0 || el.closest("[aria-hidden=true], [inert]")) continue;
      if (!(el.textContent || "").trim() && !el.getAttribute("aria-label")) out.push(`empty ${el.outerHTML.slice(0, 120)}`);
    }
    for (const el of document.querySelectorAll("[role=progressbar]")) if (visible(el) && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")) out.push(`progressbar ${el.outerHTML.slice(0, 100)}`);
    for (const el of document.querySelectorAll("[role=columnheader], [role=gridcell]")) if (!el.closest("[role=row], tr")) { out.push(`cell outside a row ${el.outerHTML.slice(0, 100)}`); break; }
    for (const el of document.querySelectorAll("[role=tablist] button")) if (el.getAttribute("role") !== "tab") out.push(`button inside tabs ${el.outerHTML.slice(0, 100)}`);
    for (const el of document.querySelectorAll("input:not([type=hidden]), select, textarea")) {
      if (!visible(el)) continue;
      const id = el.id;
      const labelled = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title") || el.closest("label") || (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) || el.getAttribute("placeholder");
      if (!labelled) out.push(`input ${(el as HTMLElement).outerHTML.slice(0, 120)}`);
    }
    for (const img of document.querySelectorAll("img")) if (visible(img) && !img.hasAttribute("alt")) out.push(`img ${img.outerHTML.slice(0, 100)}`);
    return out;
  });
}

test("every control on every screen has an accessible name", async ({ page, errors }) => {
  void errors;
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page);
  const [course] = await demoTable<{ id: string }>(page, "courses");
  const found: string[] = [];
  for (const r of [...ROUTES, `#/course/${encodeURIComponent(course.id)}?tab=materials`, `#/course/${encodeURIComponent(course.id)}?tab=assignments`]) {
    await go(page, r);
    for (const p of await problems(page)) found.push(`${r}: ${p}`);
  }
  expect([...new Set(found)]).toEqual([]);
});

/** WCAG AA text contrast (4.5:1, 3:1 for large text) on the main screens, light and dark. Gradients are judged by their first color. */
test.describe("contrast", () => {
test.use({ contextOptions: { reducedMotion: "reduce" } }); // no mid-animation colors
for (const dark of [false, true]) test(`text contrast AA (${dark ? "dark" : "light"})`, async ({ page, errors }) => {
  void errors;
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterDemo(page, { dark });
  const bad: string[] = [];
  for (const r of ["#/", "#/courses", "#/calendar?view=week", "#/grades", "#/cards", "#/settings", "#/schedule", "#/focus", "#/messages"]) {
    await go(page, r);
    bad.push(...(await page.evaluate(() => {
      const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const rgb = (c: string) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
      const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      const bgOf = (el: Element | null): number[] | null => {
        const layers: number[][] = [];
        for (let e = el; e; e = e.parentElement) {
          const st = getComputedStyle(e);
          if (st.backgroundImage.startsWith("url(")) return null; // a picture: can't judge
          const g = st.backgroundImage.match(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*(?:\([^()]*\)[^()]*)*\)/);
          if (g) { const c = rgb(g[0]); if (c[3] > 0) { layers.push(c); if (c[3] >= 0.99) break; } }
          const c = rgb(st.backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 0.99) break; }
        }
        let base = layers.length && layers[layers.length - 1][3] >= 0.99 ? layers.pop()! : rgb(getComputedStyle(document.body).backgroundColor);
        for (const c of layers.reverse()) base = [0, 1, 2].map((i) => c[i] * c[3] + base[i] * (1 - c[3]));
        return base;
      };
      const out: string[] = []; const seen = new Set<Element>();
      const w = document.createTreeWalker(document.querySelector("#main") ?? document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const n = w.currentNode, el = n.parentElement;
        if (!el || seen.has(el) || !/[\p{L}\p{N}]/u.test(n.textContent ?? "")) continue; seen.add(el);
        const st = getComputedStyle(el); const r = el.getBoundingClientRect();
        let op = 1; for (let e: Element | null = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity;
        if (!r.width || st.visibility === "hidden" || op < 0.5 || el.closest("[aria-hidden=true], s, del, [disabled], .line-through")) continue;
        const bg = bgOf(el); if (!bg) continue;
        const a = lum(rgb(st.color)), b = lum(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const large = parseFloat(st.fontSize) >= 24 || (parseFloat(st.fontSize) >= 18.66 && +st.fontWeight >= 700);
        if (ratio < (large ? 3 : 4.5)) out.push(`${location.hash} ${ratio.toFixed(2)} "${(n.textContent ?? "").trim().slice(0, 30)}"`);
      }
      return out;
    })));
  }
  expect(bad).toEqual([]);
});
});
