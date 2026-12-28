// The pictures of "What's new": real screens in demo mode (made-up data), in both languages, light and dark.
// npm run build && npx vite preview --port 4181 &   then   node scripts/whats-new/capture.mjs [--only=grades,split] [--lang=he] [--theme=light] [--out=dir]
import fs from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const arg = (k, d) => process.argv.find((x) => x.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const BASE = process.env.APP_URL || "http://localhost:4181", OUT = arg("out", "public/whats-new"), only = arg("only")?.split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 880, H = 550; // every picture has this shape: 16:10
fs.mkdirSync(OUT, { recursive: true });
const HIDE = `div[role=region].bg-violet-50,[data-feedback-bubble],[data-ask-fab],[data-toasts],[data-hide]{display:none!important}*{scrollbar-width:none!important;caret-color:transparent!important}*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;transition-duration:.001s!important}`;

const go = async (p, hash, ms = 1500) => { await p.evaluate((h) => { location.hash = h; }, hash); await sleep(ms); };
const he = (p) => p.evaluate(() => document.documentElement.lang === "he");

const shots = {
  grades: { w: 560, async run(p) {
    const id = await p.evaluate(async () => { location.hash = "#/courses"; await new Promise((r) => setTimeout(r, 1500)); return [...document.querySelectorAll('a[href*="#/course/"]')].map((a) => a.getAttribute("href")).sort()[2]; });
    await go(p, `${id.split("?")[0]}?tab=grades`, 1800);
    const need = p.locator("[data-scheme-card]").getByRole("button", { name: "85", exact: true }); await need.click(); await sleep(400);
    await p.locator("[data-required]").evaluate((e) => scrollTo(0, e.getBoundingClientRect().y + scrollY - 330)); await sleep(300);
    const c = await p.locator("[data-scheme-card]").boundingBox(), y = (await need.boundingBox()).y - 76;
    return { x: c.x + 4, y, width: c.width - 8, height: ((c.width - 8) * H) / W }; } },
  split: { w: 1100, async run(p) {
    await go(p, "#/calendar"); await p.locator('nav a[href="#/notebooks"], aside a[href="#/notebooks"]').first().click({ modifiers: ["Alt"] }); await sleep(2000);
    return { x: 0, y: 0, width: 1100, height: (1100 * H) / W }; } },
  groups: { w: 900, h: 715, async run(p) {
    await go(p, "#/groups/demo-group-ds?tab=board", 2500);
    const c = await p.locator("[data-board]").first().boundingBox(), h = (c.width * H) / W; return { x: c.x, y: c.y + c.height - h, width: c.width, height: h }; } },
  degree: { w: 1240, async run(p) {
    await go(p, "#/degree", 2200);
    const i = await p.locator("main svg").evaluateAll((all) => all.map((e, i) => [e.getBoundingClientRect().width * e.getBoundingClientRect().height, i]).sort((a, b) => b[0] - a[0])[0][1]);
    const c = await p.locator("main svg").nth(i).evaluate((e) => { let x = e; while (x.parentElement.tagName !== "MAIN" && !/auto|scroll|hidden/.test(getComputedStyle(x).overflowX)) x = x.parentElement; const r = x.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    const w = Math.min(c.width, (c.height * W) / H); return { x: (await he(p)) ? c.x + c.width - w : c.x, y: c.y, width: w, height: (w * H) / W }; } },
  // Notifications belong to the phone, not to the page, so this one is drawn, with the exact words the app sends.
  notify: { w: 440, async run(p) {
    const l = (await he(p)) ? "he" : "en", x = JSON.parse(fs.readFileSync(`src/i18n/${l}.json`, "utf8")).remind.watchText, dark = await p.evaluate(() => document.documentElement.classList.contains("dark"));
    const icon = `data:image/png;base64,${fs.readFileSync("public/icon-192.png").toString("base64")}`;
    const now = l === "he" ? "עכשיו" : "now", app = l === "he" ? "חברותא" : "Havruta", course = l === "he" ? "מבני נתונים 1" : "Data Structures 1", hw = l === "he" ? "תרגיל בית 4 · אלגוריתמים 1" : "Homework 4 · Algorithms 1", day = l === "he" ? "יום ראשון, 27 בדצמבר" : "Sunday, December 27";
    const card = (t, b) => `<div style="display:flex;gap:12px;align-items:center;padding:12px 14px;border-radius:18px;background:${dark ? "rgba(38,46,66,.94)" : "rgba(255,255,255,.95)"};color:${dark ? "#f1f5f9" : "#0f172a"};box-shadow:0 8px 24px rgba(8,15,40,.22)"><img src="${icon}" style="width:40px;height:40px;border-radius:10px"><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;font-size:11px;opacity:.65"><span>${app}</span><span>${now}</span></div><div style="font-weight:700;font-size:16px">${t}</div><div style="font-size:14px;opacity:.8">${b}</div></div></div>`;
    await p.evaluate((h) => { document.body.innerHTML = h; }, `<div style="position:fixed;top:0;left:0;width:440px;height:275px;overflow:hidden;background:linear-gradient(160deg,${dark ? "#0b1226,#1c2a55 60%,#3a2a63" : "#c9dcff,#dccffb 60%,#ffe3cf"})"><div style="position:absolute;top:16px;left:50%;transform:translateX(-50%);width:350px;height:420px;border-radius:40px;border:7px solid ${dark ? "#05070f" : "#16203c"};background:linear-gradient(170deg,#1d2f63,#4a3a86 70%,#b06b7c);padding:14px 12px;box-sizing:border-box;box-shadow:0 18px 44px rgba(8,15,40,.35)"><div style="text-align:center;color:#fff"><div style="font-size:34px;font-weight:700;line-height:1.05" dir="ltr">9:41</div><div style="font-size:12px;opacity:.85;margin-bottom:10px">${day}</div></div><div style="display:grid;gap:8px">${card(x.grade, course)}${card(x.assign, hw)}</div></div></div>`);
    await sleep(300); return { x: 0, y: 0, width: 440, height: 275 }; } },
};
const b = await chromium.launch(), jobs = [];
for (const lang of arg("lang", "he,en").split(",")) for (const theme of arg("theme", "light,dark").split(",")) for (const k of Object.keys(shots)) if (!only || only.includes(k)) jobs.push([k, lang, theme]);
let bad = 0;
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift()); ) {
  const [k, lang, theme] = j, s = shots[k];
  const c = await b.newContext({ viewport: { width: s.w, height: s.h ?? 900 }, deviceScaleFactor: 2, locale: lang === "he" ? "he-IL" : "en-US", timezoneId: "Asia/Jerusalem", serviceWorkers: "block" }), p = await c.newPage();
  p.setDefaultTimeout(9000);
  try {
    await p.addInitScript(([css, l, t]) => { for (const [a, v] of Object.entries({ "havruta.lang": l, "havruta.theme": t, "havruta.feedback.hidden": "1" })) localStorage.setItem(a, v); sessionStorage.setItem("havruta.tour.seen", "1"); addEventListener("DOMContentLoaded", () => { const e = document.createElement("style"); e.textContent = css; document.head.append(e); }); }, [HIDE, lang, theme]);
    await p.goto(`${BASE}/?demo=student`); await p.waitForSelector("main"); await sleep(1800);
    const clip = await s.run(p), png = await p.screenshot({ clip });
    // Chromium itself makes the small WebP file, so no image library is needed.
    const data = await p.evaluate(async ([src, w, h]) => { const i = new Image(); i.src = src; await i.decode(); const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const g = cv.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(i, 0, 0, w, h); return cv.toDataURL("image/webp", 0.82); }, [`data:image/png;base64,${png.toString("base64")}`, W, H]);
    fs.writeFileSync(`${OUT}/${k}-${lang}-${theme}.webp`, Buffer.from(data.split(",")[1], "base64"));
  } catch (e) { bad++; console.log(k, lang, theme, e.message.split("\n").slice(0, 3).join(" ")); await p.screenshot({ path: `${process.env.TMPDIR || "/tmp"}/whats-new-fail-${k}.png` }).catch(() => {}); }
  await c.close();
} }));
await b.close(); process.exit(bad ? 1 : 0);
