/** Accessibility basics on every screen: icon-only buttons and links have a name, images have alt, inputs have labels. */
import { demoTable, enterDemo, go, test, expect } from "./fixtures";

const ROUTES = ["#/", "#/courses", "#/calendar?view=week", "#/calendar?view=board", "#/schedule", "#/grades", "#/recordings", "#/groups", "#/mail", "#/cards", "#/notes", "#/focus", "#/messages", "#/settings"];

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
