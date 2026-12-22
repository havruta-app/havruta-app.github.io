// Screenshot Havruta's main screens in demo mode and flag layout problems.
// Usage: node .claude/skills/havruta-frontend-qa/shoot.mjs [outDir] [--routes=a,b] [--quick]
//   needs the dev server on http://localhost:5173 (npx vite --port 5173)
//   --quick: only 375px Hebrew light + 1440px English dark
import { createRequire } from "module";
import fs from "fs";
const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch { pw = createRequire("/home/user/")("playwright"); }
const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith("--")) ?? "qa-shots";
const routesArg = args.find((a) => a.startsWith("--routes="))?.slice(9);
const ROUTES = routesArg ? routesArg.split(",") : ["", "courses", "course", "calendar", "schedule", "grades", "recordings", "groups", "mail", "cards", "notes", "focus", "settings"];
const BASE = process.env.HAVRUTA_URL ?? "http://localhost:5173/";
const combos = args.includes("--quick")
  ? [[375, "he", "light"], [1440, "en", "dark"]]
  : [375, 1440].flatMap((w) => ["he", "en"].flatMap((l) => ["light", "dark"].map((t) => [w, l, t])));
fs.mkdirSync(out, { recursive: true });
const opts = fs.existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {};
const browser = await pw.chromium.launch(opts).catch(() => pw.chromium.launch());
const report = [];
for (const [w, lang, theme] of combos) {
  const page = await browser.newPage({ viewport: { width: w, height: w < 600 ? 812 : 900 } });
  await page.addInitScript(([l, t]) => { localStorage.setItem("havruta.lang", l); sessionStorage.setItem("havruta.tour.seen", "1"); localStorage.setItem("havruta.theme", t); }, [lang, theme]);
  await page.goto(BASE);
  await page.getByText(lang === "he" ? /נסו עכשיו/ : /Try it now|Try now/i).first().click({ timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(2500);
  for (const r of ROUTES) {
    let hash = r ? `#/${r}` : "#/";
    if (r === "course") { // first course in demo
      const id = await page.evaluate(async () => { const q = indexedDB.open("HavrutaDemoDB"); const db = await new Promise((ok) => (q.onsuccess = () => ok(q.result)));
        return await new Promise((ok) => { const g = db.transaction("courses").objectStore("courses").getAll(); g.onsuccess = () => ok(g.result[0]?.id); }); }).catch(() => null);
      if (!id) continue; hash = `#/course/${id}`;
    }
    await page.goto(BASE + hash); await page.waitForTimeout(1200);
    const issues = await page.evaluate((vw) => {
      const out = []; const de = document.documentElement;
      if (de.scrollWidth > vw + 1) out.push(`page scrolls sideways: ${de.scrollWidth}px > ${vw}px`);
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
        const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || cs.position === "fixed") continue;
        let p = el.parentElement, clipped = false; while (p) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden") { clipped = true; break; } p = p.parentElement; }
        if (!clipped && (r.right > vw + 1 || r.left < -1)) out.push(`off screen: <${el.tagName.toLowerCase()} class="${(el.className?.baseVal ?? el.className ?? "").toString().slice(0, 60)}"> ${Math.round(r.left)}..${Math.round(r.right)}`);
        if ((el.tagName === "BUTTON" || el.tagName === "A") && vw < 600 && (r.height < 32 || r.width < 32) && el.textContent.trim().length < 3) out.push(`small tap target: <${el.tagName.toLowerCase()}> ${Math.round(r.width)}x${Math.round(r.height)} "${el.textContent.trim()}"`);
      }
      return [...new Set(out)].slice(0, 15);
    }, w);
    const name = `${r || "dashboard"}-${w}-${lang}-${theme}`;
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: false });
    report.push(`${issues.length ? "⚠" : "✓"} ${name}${issues.length ? "\n    " + issues.join("\n    ") : ""}`);
  }
  await page.close();
}
await browser.close();
fs.writeFileSync(`${out}/report.txt`, report.join("\n") + "\n");
console.log(report.join("\n"));
console.log(`\n${report.filter((l) => l.startsWith("⚠")).length} screens with issues · shots in ${out}/`);
