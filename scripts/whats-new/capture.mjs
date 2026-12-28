// The pictures of "What's new": real screens in demo mode (made-up data), in both languages, light and dark.
// Some also get a silent loop (`film`): drawn frame by frame, so it comes out the same every time, then ffmpeg makes the MP4 (needed for those only).
// npm run build && npx vite preview --port 4181 &   then   node scripts/whats-new/capture.mjs [--only=grades,split] [--lang=he] [--theme=light] [--out=dir]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const arg = (k, d) => process.argv.find((x) => x.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const BASE = process.env.APP_URL || "http://localhost:4181", OUT = arg("out", "public/whats-new"), only = arg("only")?.split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 880, H = 550; // every picture has this shape: 16:10
fs.mkdirSync(OUT, { recursive: true });
const HIDE = `div[role=region].bg-violet-50,[data-feedback-bubble],[data-ask-fab],[data-toasts],[data-hide]{display:none!important}*{scrollbar-width:none!important;caret-color:transparent!important;user-select:none!important}*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;transition-duration:.001s!important}`;

const go = async (p, hash, ms = 1500) => { await p.evaluate((h) => { location.hash = h; }, hash); await sleep(ms); };
const he = (p) => p.evaluate(() => document.documentElement.lang === "he");

/** Everything from `top` down to the end of `last`, whole, in the shape of a picture: when it is tall, there is more page on both sides. */
const fit = async (p, top, last, pad = 12) => { 
  // The page alone, in the middle: the menu and the bars around it are taken away.
  await p.evaluate(() => { const m = document.querySelector("main"), w = m.getBoundingClientRect().width; for (let e = m; e !== document.body; e = e.parentElement) { for (const s of e.parentElement.children) if (s !== e && !s.contains(m)) s.style.display = "none"; if (e !== m) Object.assign(e.style, { display: "block", padding: "0", margin: "0", width: "100%", maxWidth: "none", overflow: "visible" }); } Object.assign(m.style, { width: `${w}px`, maxWidth: "none", marginInline: "auto", overflow: "visible" }); scrollTo(0, 0); }); await sleep(400);
  const a = await top.boundingBox(), z = await last.boundingBox(), view = p.viewportSize().width, h = z.y + z.height + pad - a.y, width = Math.max(a.width, (h * W) / H); if (width > view) throw new Error(`does not fit: ${Math.round(width)} of ${view}`); return { x: a.x + (a.width - width) / 2, y: a.y, width, height: (width * H) / W }; };
/** 2.3.0: larger pictures, for the wider window. */
const BIG = [1280, 800], CLIP = [960, 600], FPS = 20, MAX_CLIP = 350 * 1024;
const demoDb = (p, rows) => p.evaluate(async (all) => {
  const db = await new Promise((ok, no) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  for (const [t, l] of Object.entries(all)) await new Promise((ok, no) => { const x = db.transaction(t, "readwrite"); for (const r of l) x.objectStore(t).put(r); x.oncomplete = ok; x.onerror = () => no(x.error); }); db.close();
}, rows);
const cloudRows = () => { const now = Date.now(), kv = (key, value) => ({ key, value, updatedAt: now }); return [kv("settings.googleClientId", "demo"), kv("settings.dropboxAppKey", "demo"), kv("cloud.active", "gdrive"), kv("cloud.gdrive.account", "student@example.com"), kv("cloud.lastSync", now)]; };
/** The pen and the marker on the first page of the demo's PDF. `f` keeps a frame after every step, when it is filmed. */
async function annotate(p, f = async () => {}) {
  const b = await p.locator("[data-page][data-n]").first().boundingBox(), k = b.width / 595, at = (x, y) => [b.x + x * k, b.y + y * k];
  const line = async (pts) => { await p.mouse.move(...at(...pts[0])); await f(1); await p.mouse.down(); for (const q of pts.slice(1)) { await p.mouse.move(...at(...q)); await f(1); } await p.mouse.up(); await f(2); };
  const pick = async (id) => { const t = p.locator(`.ps-tools [data-tool-id="${id}"]`), c = await t.boundingBox(); await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await f(2); await t.click(); await f(2); };
  await pick("hl"); await line(Array.from({ length: 11 }, (_, i) => [60 + i * 26.5, 168 + Math.sin(i) * 0.8]));
  await pick("pen"); await line(Array.from({ length: 22 }, (_, i) => [296 + 148 * Math.cos(-1.9 + i * 0.315), 316 + 43 * Math.sin(-1.9 + i * 0.315)]));
  await sleep(1300); // the draft is written after 0.8 s
  const kept = await p.evaluate(async () => { const db = await new Promise((ok) => { const q = indexedDB.open("HavrutaDemoDB"); q.onsuccess = () => ok(q.result); }); return new Promise((ok) => { const g = db.transaction("pdfDrafts").objectStore("pdfDrafts").get("demo-pdf-summary"); g.onsuccess = () => { ok(g.result.doc.pages[0].objs.slice(-2).map((o) => `${o.k}:${o.pen ?? ""}`)); db.close(); }; }); });
  if (kept[0] !== "ink:hl" || !kept[1]?.startsWith("ink:")) throw new Error(`the marks came out as ${kept}`);
}
/** Open with the demo's own marks on it (four pages, not the bare file's three), a little down the page, where the formula is. */
const pdfReady = async (p) => { await p.locator("[data-page][data-n]").first().waitFor(); await p.getByText(/(מתוך|of) 4$/).first().waitFor({ state: "attached" }); await sleep(1200); const a = await p.locator("[data-page][data-n]").first().boundingBox(); await p.mouse.move(480, 400); await p.mouse.wheel(0, 216); await sleep(700); if (Math.abs((await p.locator("[data-page][data-n]").first().boundingBox()).y - a.y) < 100) throw new Error("the page did not scroll"); };
const openPdf = async (p) => { await p.locator('[data-inside] [data-file="demo-pdf-summary"]').first().click(); await pdfReady(p); };
const settingsBox = async (p) => { const b = await p.locator(".set").boundingBox(); return { x: b.x - 16, y: b.y - 12, width: b.width + 32, height: ((b.width + 32) * H) / W }; };

const shots = {
  notebooks: { w: 960, h: 600, size: BIG, fps: 27,
    async run(p) { await go(p, "#/pdf/f/demo-pdf-summary", 800); await pdfReady(p); await annotate(p); await p.mouse.move(5, 5); await sleep(1500); return { x: 0, y: 0, width: 960, height: 600 }; },
    async film(p, f) {
      await go(p, "#/notebooks", 1800); 
      const card = p.locator('[data-book$=":1"] a').first(), c = await card.boundingBox(), to = [c.x + c.width / 2, c.y + 90]; await p.mouse.move(to[0] - 60, to[1] + 130); await f(6);
      for (let i = 1; i <= 6; i++) { await p.mouse.move(to[0] - 60 + i * 10, to[1] + 130 - i * 21.6); await f(1); } await f(2); await card.click(); await sleep(1500);
      const pdf = p.locator('[data-inside] [data-file="demo-pdf-summary"]').first(); await pdf.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 210)); await sleep(500); await f(7);
      const d = await pdf.boundingBox(); await p.mouse.move(d.x + d.width / 2, d.y + 120, { steps: 2 }); await f(4); await openPdf(p); await f(5); await annotate(p, f); await p.mouse.move(-60, -60); await f(18);
      return { x: 0, y: 0, width: 960, height: 600 }; } },
  // The list of devices is left out of the demo, which syncs with nothing: here it is shown, still on the demo's own database, with made-up devices.
  sync: { w: 960, h: 1100, size: BIG,
    async before(p) { await p.route(/\/assets\/SettingsPage-[^/]+\.js$/, async (r) => { const a = await r.fetch(), js = await a.text(), out = js.replace(/(\.id===[`"]devices[`"])&&[\w$]+\(\)/, "$1&&!1"); if (out === js) throw new Error("the demo's check in SettingsPage was not found"); await r.fulfill({ response: a, body: out }); }); },
    async run(p) {
      const l = (await he(p)) ? ["המחשב שלי", "הטלפון שלי", "מחשב בספרייה"] : ["My laptop", "My phone", "Library computer"], now = Date.now(), dev = (name, type, ago, officeMode = false) => ({ name, type, officeMode, lastSeenAt: now - ago, lastSyncAt: now - ago });
      await demoDb(p, { kv: cloudRows(),
        syncMeta: [["deviceId", "demolaptop"], ["deviceName", l[0]], ["deviceType", "laptop"], ["manifest", { version: 2, keyEpoch: 1, shards: {}, devices: { demolaptop: dev(l[0], "laptop", 0), demophone: dev(l[1], "phone", 40_000), demooffice: dev(l[2], "desktop", 90_000, true) } }]].map(([key, value]) => ({ key, value })) });
      await go(p, "#/settings#set-devices", 2000); if (!(await p.locator("#set-cloud-body").count())) await p.locator("#set-cloud h2 button").click(); await p.locator("[data-cloud-more] > summary").click(); await p.locator("[data-my-devices]").waitFor(); await sleep(600);
      // Only the clouds and the devices: what is between them on the screen is left out of the picture.
      await p.evaluate(() => {
        const only = (el, top) => { for (let e = el; e !== top; e = e.parentElement) for (const s of e.parentElement.children) if (s !== e && s.tagName !== "H2") s.style.display = "none"; };
        const cloud = document.querySelector("#set-cloud"); only(cloud.querySelector("[role=radiogroup]"), cloud); document.querySelector("#set-google").style.display = "none"; cloud.querySelector("h2").style.display = "none"; document.querySelector("[data-settings-cat]").style.borderRadius = "0";
        const mine = document.querySelector("[data-my-devices]"); mine.style.display = "none"; mine.parentElement.style.paddingBlock = "0"; for (const b of document.querySelectorAll("#set-cloud-body, #set-devices-body")) b.style.paddingBlock = ".5rem"; for (let e = mine.nextElementSibling.nextElementSibling; e; e = e.nextElementSibling) e.style.display = "none"; for (let e = document.querySelector("#set-devices .set-body > :first-child").nextElementSibling; e; e = e.nextElementSibling) e.style.display = "none";
        for (const e of cloud.querySelectorAll(".border-t")) { e.style.border = "0"; e.style.padding = "0"; }
      }); await sleep(400);
      await p.locator("#set-cloud").evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 160)); await sleep(300);
      if ((await p.locator("[data-device]").count()) !== 3) throw new Error("three devices expected"); return fit(p, p.locator("#set-cloud"), p.locator("[data-device]").last()); } },
  settings: { w: 1100, h: 900, size: BIG,
    async run(p) { await go(p, "#/settings", 1500); await p.locator("[data-settings-search]").fill((await he(p)) ? "ענן" : "cloud"); await sleep(400); return settingsBox(p); },
    async film(p, f) {
      await demoDb(p, { kv: cloudRows() }); await go(p, "#/settings", 1500); await p.locator("[data-cat=general]").click(); await sleep(400); const clip = await settingsBox(p), rtl = await he(p); await f(8, clip);
      const over = async (l) => { const b = await l.boundingBox(); await p.mouse.move(rtl ? b.x + 16 : b.x + b.width - 16, b.y + b.height / 2); await f(2, clip); await l.click(); await sleep(300); };
      for (const c of ["moodle", "reminders"]) { await over(p.locator(`[data-cat=${c}]`)); await p.evaluate(() => scrollTo(0, 0)); await f(7, clip); }
      const q = p.locator("[data-settings-search]"); await over(q); for (const ch of rtl ? "ענן" : "cloud") { await p.keyboard.type(ch); await sleep(60); await f(rtl ? 5 : 3, clip); } await f(16, clip);
      const hit = p.locator("[data-settings-hits] button").filter({ hasText: rtl ? "סנכרון בענן" : "Cloud sync" }).first(); await over(hit); await sleep(1200); await p.evaluate(() => scrollTo(0, 0)); await p.mouse.move(-60, -60); await f(18, clip); return clip; } },
  smart: { w: 960, h: 1500, size: BIG, async run(p) {
    await go(p, "#/calendar?suggest=1", 2200);
    // Two of them, whole, under the title of the card.
    await p.locator("li[data-intent]").evaluateAll((l) => { for (const e of l) if (!["several", "update"].includes(e.dataset.intent)) e.style.display = "none"; for (const e of l[0].closest("ul").parentElement.querySelectorAll(":scope > p")) e.style.display = "none"; }); await sleep(300);
    return fit(p, p.locator('li[data-intent="several"]').locator("xpath=ancestor::ul[1]/.."), p.locator('li[data-intent="update"]')); } },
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
/** A fresh page, so the demo starts from its beginning; every frame is a picture, and a dot shows where the pointer is. */
async function film(c, s, file) {
  const p = await c.newPage(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "whats-new-")); let n = 0; p.setDefaultTimeout(9000);
  try {
    await p.addInitScript(() => addEventListener("DOMContentLoaded", () => { const d = document.createElement("div"); d.style.cssText = "position:fixed;z-index:99999;left:-50px;top:-50px;width:18px;height:18px;margin:-9px;border-radius:50%;background:rgba(37,99,235,.35);border:2px solid #fff;box-shadow:0 1px 5px rgba(8,15,40,.45);pointer-events:none"; document.documentElement.append(d); addEventListener("pointermove", (e) => { d.style.left = `${e.clientX}px`; d.style.top = `${e.clientY}px`; }, true); }));
    await p.goto(`${BASE}/?demo=student`); await p.waitForSelector("main"); await sleep(1800);
    // `times`: how many frames the same picture stays.
    await s.film(p, async (times = 1, clip) => { const jpg = await p.screenshot({ type: "jpeg", quality: 95, ...(clip ? { clip } : {}) }); for (let i = 0; i < times; i++) fs.writeFileSync(path.join(dir, `${String(n++).padStart(4, "0")}.jpg`), jpg); });
    for (const crf of [24, 27, 30, 33]) {
      const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(s.fps ?? FPS), "-i", path.join(dir, "%04d.jpg"), "-vf", `scale=${CLIP.join(":")}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p`, "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:v", "libx264", "-preset", "veryslow", "-tune", "animation", "-crf", String(crf), "-an", "-movflags", "+faststart", file]);
      if (r.error || r.status) throw new Error(`ffmpeg: ${r.error?.message ?? r.stderr}`);
      if (fs.statSync(file).size < MAX_CLIP) break;
    }
    console.log(path.basename(file), `${(n / (s.fps ?? FPS)).toFixed(1)} s`, `${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); await p.close(); }
}
const b = await chromium.launch(), jobs = [];
for (const lang of arg("lang", "he,en").split(",")) for (const theme of arg("theme", "light,dark").split(",")) for (const k of Object.keys(shots)) if (!only || only.includes(k)) jobs.push([k, lang, theme]);
let bad = 0;
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift()); ) {
  const [k, lang, theme] = j, s = shots[k];
  const c = await b.newContext({ viewport: { width: s.w, height: s.h ?? 900 }, deviceScaleFactor: 2, locale: lang === "he" ? "he-IL" : "en-US", timezoneId: "Asia/Jerusalem", serviceWorkers: "block" }), p = await c.newPage();
  p.setDefaultTimeout(9000);
  try {
    await c.addInitScript(([css, l, t]) => { const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms === 380 ? 1e9 : ms, ...a); /* the studio straightens a line that is held still (HOLD_MS), and here every frame is a pause */ for (const [a, v] of Object.entries({ "havruta.lang": l, "havruta.theme": t, "havruta.feedback.hidden": "1" })) localStorage.setItem(a, v); sessionStorage.setItem("havruta.tour.seen", "1"); addEventListener("DOMContentLoaded", () => { const e = document.createElement("style"); e.textContent = css; document.head.append(e); }); }, [HIDE, lang, theme]);
    await s.before?.(p); await p.goto(`${BASE}/?demo=student`); await p.waitForSelector("main"); await sleep(1800);
    const clip = await s.run(p); if (process.env.SHOW) console.log(k, lang, clip); const png = await p.screenshot({ clip }), [ow, oh] = s.size ?? [W, H];
    // Chromium itself makes the small WebP file, so no image library is needed.
    const data = await p.evaluate(async ([src, w, h]) => { const i = new Image(); i.src = src; await i.decode(); const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const g = cv.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(i, 0, 0, w, h); return cv.toDataURL("image/webp", 0.82); }, [`data:image/png;base64,${png.toString("base64")}`, ow, oh]);
    fs.writeFileSync(`${OUT}/${k}-${lang}-${theme}.webp`, Buffer.from(data.split(",")[1], "base64"));
    await p.close();
    if (s.film) await film(c, s, `${OUT}/${k}-${lang}-${theme}.mp4`);
  } catch (e) { bad++; console.log(k, lang, theme, e.message.split("\n").slice(0, 3).join(" ")); await p.screenshot({ path: `${process.env.TMPDIR || "/tmp"}/whats-new-fail-${k}.png` }).catch(() => {}); }
  await c.close();
} }));
await b.close(); process.exit(bad ? 1 : 0);
