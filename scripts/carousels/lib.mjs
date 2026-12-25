// Screen capture for the Instagram carousels: real app screens in demo mode (HavrutaDemoDB), never real data.
// Cards are shot at phone width so their text stays readable when enlarged on a 1080px slide.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
export const { chromium } = createRequire(import.meta.url)("playwright");

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const OUT = process.env.CAROUSELS_OUT || path.join(ROOT, "carousels-output");
export const SHOTS = path.join(OUT, "_shots");
export const BASE = (process.env.CAROUSELS_URL || "http://localhost:5173").replace(/\/$/, "");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const failures = [];

const CSS = `div[role=region].bg-violet-50,[data-feedback-bubble],.feedback-bubble,[data-tour-bubble],[data-ask-fab]{display:none!important}
*{scrollbar-width:none!important;caret-color:transparent!important}*::-webkit-scrollbar{display:none!important}
*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;transition-duration:.001s!important}
[data-toasts],.pointer-events-none.fixed{display:none!important}
[data-hide]{display:none!important}
html.cardshot header.sticky,html.cardshot nav.fixed,html.cardshot .fixed.bottom-0:not([role=dialog]){display:none!important}`;

export async function launch() { return chromium.launch({ args: ["--lang=he-IL"], env: { ...process.env, LANGUAGE: "he", LANG: "he_IL.UTF-8" } }); }

/** A page in Hebrew, light theme. preset: student | staff | null (a visitor who never opened Havruta). */
export async function open(browser, { preset = "student", w = 360, h = 720, dsf = 3, context } = {}) {
  const ctx = context ?? await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, locale: "he-IL", timezoneId: "Asia/Jerusalem", isMobile: w < 700, hasTouch: w < 700, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await page.addInitScript((css) => {
    for (const [k, v] of Object.entries({ "havruta.lang": "he", "havruta.theme": "light", "havruta.feedback.hidden": "1" })) localStorage.setItem(k, v); sessionStorage.setItem("havruta.tour.seen", "1");
    addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); });
  }, CSS);
  page.setDefaultTimeout(9000); page.setDefaultNavigationTimeout(45000);
  if (preset) {
    await page.goto(`${BASE}/?demo=${preset}`);
    await page.waitForFunction(() => sessionStorage.getItem("havruta.demo") === "1", null, { timeout: 40000 });
    await page.waitForSelector("main", { timeout: 40000 }); await sleep(1800);
  }
  return page;
}
export async function go(page, hash, wait = 1100) { await page.evaluate((h) => { location.hash = h; }, hash); await sleep(wait); await page.evaluate(() => scrollTo(0, 0)); }
export const course = (n, q = "") => `#/course/demo-technion%3A1%3A${n}${q}`;
export const btn = (page, name) => page.getByRole("button", { name }).first();

const live = (page) => page.evaluate((b) => { for (const e of document.querySelectorAll('input,textarea')) if (e.value.includes(b)) { const v = e.value.replace(b, 'https://havruta-app.github.io'); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v); } }, BASE);
const file = (name) => path.join(SHOTS, `${name}.png`);
/** Marks the innermost box around a text (or a selector) that looks like a card and is wide enough. */
async function mark(page, target, { up = 0, min = 0.72 } = {}) {
  return page.evaluate(([t, up, min]) => {
    document.querySelectorAll("[data-shot]").forEach((e) => e.removeAttribute("data-shot"));
    const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    let el;
    if (t.startsWith("css:")) el = [...document.querySelectorAll(t.slice(4))].find(shown);
    else {
      const scope = [...document.querySelectorAll("[role=dialog]")].filter(shown).at(-1) ?? document.querySelector("main") ?? document.body;
      const all = [...scope.querySelectorAll("*")].filter((e) => shown(e) && e.textContent.includes(t));
      el = all.filter((e) => ![...e.children].some((c) => c.textContent.includes(t) && shown(c)))[0];
      const wide = Math.min(innerWidth, scope.getBoundingClientRect().width) * min;
      while (el && el !== scope && !(parseFloat(getComputedStyle(el).borderTopLeftRadius) >= 10 && el.getBoundingClientRect().width >= wide)) el = el.parentElement;
    }
    for (let i = 0; el && i < up; i++) el = el.parentElement;
    if (!el) return false;
    el.setAttribute("data-shot", "1"); return true;
  }, [target, up, min]);
}
/** One card, cut at maxH CSS pixels. */
export async function card(page, name, target, opts = {}) {
  await live(page); await page.evaluate(() => document.activeElement?.blur());
  if (!(await mark(page, target, opts))) throw new Error(`no card for "${target}"`);
  await page.evaluate(() => { document.documentElement.classList.add("cardshot"); document.querySelector("[data-shot]").scrollIntoView({ block: "center" }); });
  await sleep(250);
  const box = await page.locator("[data-shot]").evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; });
  if (opts.from) { const y = await page.getByText(opts.from).first().evaluate((e) => e.getBoundingClientRect().y + scrollY); box.height -= y - box.y - 12; box.y = y - 12; }
  if (opts.cutLeft) { box.x += opts.cutLeft; box.width -= opts.cutLeft; }
  if (opts.maxH) box.height = Math.min(box.height, opts.maxH);
  const inDialog = await page.locator("[data-shot]").evaluate((e) => !!e.closest("[role=dialog]") || !!e.closest(".fixed"));
  if (inDialog) { const s = await page.evaluate(() => [scrollX, scrollY]); box.x -= s[0]; box.y -= s[1]; await page.screenshot({ path: file(name), clip: box }); }
  else await page.screenshot({ path: file(name), clip: box, fullPage: true });
  await page.evaluate(() => document.documentElement.classList.remove("cardshot"));
}
/** The whole phone screen, scrolled so that a text sits near the top. */
export async function phone(page, name, target, offset = 70) {
  await live(page); await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
  if (target) await page.evaluate(([t, off]) => {
    const all = [...document.querySelectorAll("main *")].filter((e) => e.textContent.includes(t) && e.getBoundingClientRect().height > 0);
    const el = all.filter((e) => ![...e.children].some((c) => c.textContent.includes(t)))[0];
    if (el) scrollTo(0, el.getBoundingClientRect().y + scrollY - off);
  }, [target, offset]);
  await sleep(350); await page.screenshot({ path: file(name) });
}
/** One step of a recipe: a failure is logged, and the next step goes on. */
export async function step(name, fn) { try { await fn(); } catch (e) { failures.push(`${name}: ${String(e.message).split("\n").slice(0, 2).join(" ")}`); } }
export function initShots() { fs.mkdirSync(SHOTS, { recursive: true }); }
