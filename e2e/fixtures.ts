import { test as base, expect, type Page } from "@playwright/test";

export type Lang = "he" | "en";
export interface Opts { lang?: Lang; dark?: boolean }

/** Messages from third parties or the browser itself that are not app errors. */
const IGNORE = [
  /Failed to load resource: net::ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|CONNECTION_REFUSED|BLOCKED)/,
  /Failed to load resource: the server responded with a status of 404 \(Not Found\).*favicon/,
];

/**
 * Every test gets `errors`: console errors, page errors and failed same-origin requests.
 * A test fails at the end if any were collected (the zero-error invariant).
 */
export const test = base.extend<{ errors: string[]; opts: Opts }>({
  opts: [{ lang: "he", dark: false }, { option: true }],
  errors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error" && !IGNORE.some((r) => r.test(m.text()))) errors.push(`console: ${m.text()}`); });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("requestfailed", (r) => {
      const u = new URL(r.url());
      if (u.hostname === "localhost" && !/ERR_ABORTED|ERR_INTERNET_DISCONNECTED/.test(r.failure()?.errorText ?? "")) errors.push(`request: ${r.url()} ${r.failure()?.errorText}`);
    });
    await use(errors);
    expect(errors, "no console or page errors").toEqual([]);
  },
});
export { expect };

/** Language, theme and "tour already seen", before any app code runs. */
export async function prepare(page: Page, { lang = "he", dark = false }: Opts = {}) {
  await page.addInitScript(([l, d]) => {
    localStorage.setItem("havruta.lang", l as string);
    sessionStorage.setItem("havruta.tour.seen", "1");
    localStorage.setItem("havruta.theme", d ? "dark" : "light");
    localStorage.setItem("havruta.feedback.hidden", "0");
  }, [lang, dark] as const);
}

/** Opens demo mode (sample data in HavrutaDemoDB, nothing real touched) and waits for the dashboard. */
export async function enterDemo(page: Page, opts: Opts = {}, preset = "student") {
  await prepare(page, opts);
  await page.goto(`./?demo=${preset}`);
  await page.waitForFunction(() => sessionStorage.getItem("havruta.demo") === "1");
  await page.waitForSelector("main", { timeout: 20_000 });
  await settle(page);
}

/** Wait for lazy chunks and live queries to finish painting. */
export async function settle(page: Page, ms = 400) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(ms);
}

export async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await settle(page);
}

/** No sideways scrolling: the page is never wider than the screen. */
export async function expectNoOverflow(page: Page, where: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, `horizontal overflow on ${where}`).toBeLessThanOrEqual(0);
}

/** Read a table of the demo database straight from IndexedDB (works against the built app). */
export async function demoTable<T = Record<string, unknown>>(page: Page, table: string): Promise<T[]> {
  return page.evaluate(async (t) => {
    const db: IDBDatabase = await new Promise((ok, no) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    return new Promise((ok) => { const g = db.transaction(t).objectStore(t).getAll(); g.onsuccess = () => { ok(g.result as never); db.close(); }; });
  }, table);
}

/** A tiny PDF with `n` pages; the reader rebuilds its missing table of contents. */
export const pdf = (n: number) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count ${n}/Kids[${Array.from({ length: n }, (_, i) => `${10 + i * 2} 0 R`).join(" ")}]>>endobj\n3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n${
  Array.from({ length: n }, (_, i) => { const s = `BT /F1 28 Tf 60 720 Td (Question ${i + 1}) Tj ET`; return `${10 + i * 2} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${11 + i * 2} 0 R>>endobj\n${11 + i * 2} 0 obj<</Length ${s.length}>>stream\n${s}\nendstream\nendobj\n`; }).join("")}trailer<</Root 1 0 R>>\n%%EOF`);
