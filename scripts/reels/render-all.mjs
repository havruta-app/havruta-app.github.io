// Renders the three Instagram reels from the real app in demo mode.
// Usage: node scripts/reels/render-all.mjs [reel-name ...]   (needs a built dist/ for the fonts)
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launch, demoPage, recorder, click, sleep, BASE } from "./lib.mjs";
import { reels, log, step } from "./scenes.mjs";
import { drawCanvas, roundMask, composeScene, joinScenes, contactSheet } from "./compose.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(ROOT, "reels-output"), WORK = path.join(OUT, ".work");
fs.mkdirSync(WORK, { recursive: true });
const only = process.argv.slice(2);

async function serverUp() { try { return (await fetch(BASE)).ok; } catch { return false; } }
let server = null;
if (!(await serverUp())) {
  server = spawn("npx", ["vite", "--port", "5173", "--strictPort"], { cwd: ROOT, stdio: "ignore", detached: true });
  for (let i = 0; i < 60 && !(await serverUp()); i++) await sleep(500);
}
if (!fs.existsSync(path.join(ROOT, "dist/assets"))) execFileSync("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit" });

const browser = await launch();
const mask = path.join(WORK, "mask.png"); await roundMask(browser, mask);

/** The share climax: share the cheat sheet, then open the link in a brand-new, empty browser. */
async function shareScene(dir) {
  const { ctx, page } = await demoPage(browser);
  await page.goto(`${BASE}#/course/demo-technion%3A1%3A1?tab=notes`); await page.waitForTimeout(1500);
  await step("sheet", () => click(page, page.getByRole("button", { name: /🖨️/ }), { pause: 600 }));
  const rec = await recorder(page, path.join(dir, "a"));
  let link = "";
  await step("share", () => click(page, page.getByRole("button", { name: /📤 שיתוף/ }), { pause: 1200 }));
  await step("link", async () => { link = await page.evaluate(() => { const all = [...document.querySelectorAll("a[href*='wa.me']")].map((a) => decodeURIComponent(new URL(a.href).searchParams.get("text") || "")).join(" ") + " " + document.body.innerHTML; const m = all.match(/https?:\/\/[^"'<\s]*#\/s\/[^"'<\s]+/); return m ? m[0].replace(/&amp;/g, "&") : ""; }); });
  await step("copy", () => click(page, page.getByRole("button", { name: /העתקת הקישור/ }), { pause: 700 }));
  const a = path.join(dir, "a.mp4"); await rec.stop(a); await ctx.close();
  if (!link) { log.push("share: no link found"); return [a]; }
  link = link.replace(/^https?:\/\/[^/]+\//, BASE);
  const fresh = await demoPage(browser, { demo: false });
  const r2 = await recorder(fresh.page, path.join(dir, "b"));
  await fresh.page.goto(link); await fresh.page.waitForTimeout(1800);
  await step("guest scroll", async () => { await fresh.page.mouse.wheel(0, 250); await sleep(900); });
  await step("save", async () => { const s = fresh.page.getByRole("button", { name: /שמירה בחברותא|אתגרו/ }); await s.first().scrollIntoViewIfNeeded(); await click(fresh.page, s, { pause: 900, scroll: false }); });
  const b = path.join(dir, "b.mp4"); await r2.stop(b); await fresh.ctx.close();
  const ab = path.join(dir, "ab.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", a, "-i", b, "-filter_complex", "[0][1]concat=n=2:v=1[v]", "-map", "[v]", "-c:v", "libx264", "-crf", "16", "-preset", "veryfast", ab]);
  return [ab];
}

const report = [];
for (const [name, scenes] of Object.entries(reels)) {
  if (only.length && !only.includes(name)) continue;
  const dir = path.join(WORK, name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const { ctx, page } = await demoPage(browser);
  const parts = [], durs = [];
  for (const [i, s] of scenes.entries()) {
    const canvas = path.join(dir, `canvas${i}.png`); await drawCanvas(browser, s, canvas);
    let clip = null;
    if (s.share) [clip] = await shareScene(path.join(dir, `share${i}`));
    else if (s.run) {
      log.push(`-- ${name} scene ${i}`);
      if (s.setup) await s.setup(page);
      const rec = await recorder(page, path.join(dir, `rec${i}`));
      await sleep(250); await s.run(page); await sleep(300);
      clip = path.join(dir, `clip${i}.mp4`); await rec.stop(clip);
    }
    const out = path.join(dir, `scene${i}.mp4`); composeScene({ canvas, clip, mask, dur: s.dur, out });
    parts.push(out); durs.push(s.dur);
  }
  await ctx.close();
  const file = path.join(OUT, `${name}.mp4`);
  const T = joinScenes(parts, durs, path.join(dir, "music.wav"), file);
  contactSheet(file, path.join(OUT, `qa-${name.split("-").slice(0, 2).join("-")}.png`));
  report.push(`${file}  ${T.toFixed(1)}s  ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
}
await browser.close();
if (server) process.kill(-server.pid);
console.log(log.filter((l) => !l.startsWith("--") || true).join("\n"));
console.log("\n" + report.join("\n"));
