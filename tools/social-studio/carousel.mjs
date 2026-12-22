// Havruta carousel maker: slides from a JSON file → 1080×1350 PNGs in the brand look (.claude/skills/havruta-social-studio).
// Usage: node tools/social-studio/carousel.mjs tools/social-studio/example.json [outDir]
// Screens ("shot") are taken live from the app in demo mode: run `npx vite --port 5173` first.
// Not part of the app: uses the machine's Playwright, adds nothing to package.json or the bundle.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const req = createRequire(import.meta.url);
let pw; try { pw = req("playwright"); } catch { pw = createRequire("/home/user/")("playwright"); }
const [specFile, outArg] = process.argv.slice(2);
if (!specFile) { console.error("usage: carousel.mjs <slides.json> [outDir]"); process.exit(1); }
const spec = JSON.parse(fs.readFileSync(specFile, "utf8"));
const out = outArg ?? path.join(ROOT, "social-output", spec.name ?? path.basename(specFile, ".json"));
fs.mkdirSync(out, { recursive: true });
const BASE = process.env.HAVRUTA_URL ?? "http://localhost:5173/";
const lang = spec.lang ?? "he";

const fontDir = path.join(ROOT, "node_modules/@fontsource-variable/rubik/files");
const b64 = (f) => fs.readFileSync(f).toString("base64");
const fonts = ["hebrew", "latin"].map((s) => `@font-face{font-family:R;font-weight:100 900;src:url(data:font/woff2;base64,${b64(path.join(fontDir, `rubik-${s}-wght-normal.woff2`))}) format("woff2")}`).join("");
const logo = `data:image/png;base64,${b64(path.join(ROOT, "public/icon-512.png"))}`;
const esc = (s = "") => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const mark = (s, hl) => { let h = esc(s); for (const w of [].concat(hl ?? [])) h = h.split(esc(w)).join(`<span class="hl">${esc(w)}</span>`); return h; };

const css = `${fonts}*{margin:0;box-sizing:border-box}
body{width:1080px;height:1350px;overflow:hidden;font-family:R,sans-serif;color:#fff;position:relative;
background:radial-gradient(900px 700px at ${lang === "he" ? "92%" : "8%"} 4%,rgba(246,200,76,.22),transparent 60%),radial-gradient(900px 900px at ${lang === "he" ? "0%" : "100%"} 100%,rgba(124,196,250,.14),transparent 60%),linear-gradient(165deg,#11223A,#1E3C62)}
.top{position:absolute;top:60px;inset-inline:70px;display:flex;align-items:center;justify-content:space-between}
.brand{display:flex;align-items:center;gap:14px;font-size:36px;font-weight:700}.brand img{width:56px;height:56px;border-radius:15px}
.count{font-size:26px;font-weight:600;padding:8px 20px;border-radius:999px;background:rgba(255,255,255,.12);direction:ltr}
.cap{position:absolute;top:170px;inset-inline:70px}
.h{font-size:72px;font-weight:900;line-height:1.08;letter-spacing:-.5px}.h.small{font-size:60px}
.s{margin-top:22px;font-size:36px;font-weight:500;line-height:1.35;color:#dbe6f5;white-space:pre-line}
.hl{background:linear-gradient(90deg,#B79CED,#7CC4FA,#8CE0B0,#F6C84C);-webkit-background-clip:text;background-clip:text;color:transparent}
.phone{position:absolute;bottom:-60px;left:50%;transform:translateX(-50%);width:500px;border-radius:44px;overflow:hidden;box-shadow:0 0 0 8px rgba(255,255,255,.12),0 40px 90px rgba(0,0,0,.5)}
.phone img{display:block;width:100%}
.end{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:36px;text-align:center;padding:0 100px}
.end img{width:200px;height:200px;border-radius:48px;box-shadow:0 30px 80px rgba(0,0,0,.45)}
.cta{background:#F5C431;color:#11223A;font-weight:900;font-size:42px;padding:22px 52px;border-radius:999px}
.ig{direction:ltr;font-size:34px;color:#dbe6f5}`;

async function shoot(browser, shot) {
  const page = await browser.newPage({ viewport: { width: 390, height: shot.height ?? 760 }, deviceScaleFactor: 2 });
  await page.addInitScript((l) => { localStorage.setItem("havruta.lang", l); localStorage.setItem("havruta.tour.done", "1"); localStorage.setItem("havruta.theme", "light"); }, lang);
  await page.goto(BASE);
  await page.getByText(lang === "he" ? /נסו עכשיו/ : /Try it now|Try now/i).first().click({ timeout: 15000 });
  await page.waitForTimeout(2500);
  let route = shot.route ?? "";
  if (route === "course") {
    const id = await page.evaluate(async () => { const q = indexedDB.open("HavrutaDemoDB"); const db = await new Promise((ok) => (q.onsuccess = () => ok(q.result)));
      return await new Promise((ok) => { const g = db.transaction("courses").objectStore("courses").getAll(); g.onsuccess = () => ok(g.result[0]?.id); }); });
    route = `course/${id}`;
  }
  await page.goto(`${BASE}#/${route}`); await page.waitForTimeout(1500);
  // the demo banner tells nothing in a post
  await page.evaluate(() => document.querySelectorAll('[role="status"].bg-violet-50').forEach((e) => e.remove()));
  await page.waitForTimeout(200);
  if (shot.scroll) { await page.mouse.wheel(0, shot.scroll); await page.waitForTimeout(400); }
  const buf = await page.screenshot();
  await page.close();
  return `data:image/png;base64,${buf.toString("base64")}`;
}

const opts = fs.existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {};
const browser = await pw.chromium.launch(opts).catch(() => pw.chromium.launch());
const n = spec.slides.length;
const files = [];
for (const [i, s] of spec.slides.entries()) {
  const top = `<div class="top"><div class="brand"><img src="${logo}">${lang === "he" ? "חברותא" : "Havruta"}</div><div class="count">${i + 1}/${n}</div></div>`;
  const body = s.end
    ? `<div class="end"><img src="${logo}"><div class="h">${mark(s.title, s.hl)}</div>${s.text ? `<div class="s">${mark(s.text, s.hl)}</div>` : ""}<div class="cta">${esc(s.cta ?? "havruta-app.github.io")}</div><div class="ig">@havrutaapp</div></div>`
    : `${top}<div class="cap"><div class="h${s.shot ? " small" : ""}">${mark(s.title, s.hl)}</div>${s.text ? `<div class="s">${mark(s.text, s.hl)}</div>` : ""}</div>${s.shot ? `<div class="phone"><img src="${await shoot(browser, s.shot)}"></div>` : ""}`;
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
  await page.setContent(`<!doctype html><html dir="${lang === "he" ? "rtl" : "ltr"}"><meta charset="utf-8"><style>${css}</style><body>${body}</body></html>`);
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(200);
  const f = path.join(out, `${String(i + 1).padStart(2, "0")}.png`);
  await page.screenshot({ path: f }); await page.close(); files.push(f);
  console.log("✓", f);
}
await browser.close();
if (spec.caption) fs.writeFileSync(path.join(out, "caption.txt"), spec.caption + "\n");
if (spec.slides.some((s) => s.alt)) fs.writeFileSync(path.join(out, "alt.txt"), spec.slides.map((s, i) => `${i + 1}. ${s.alt ?? ""}`).join("\n") + "\n");
console.log(`${files.length} slides in ${out}`);
