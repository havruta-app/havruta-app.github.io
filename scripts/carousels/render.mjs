#!/usr/bin/env node
// Instagram carousels from real demo-mode screens.
//   node scripts/carousels/render.mjs --all                 screens + every carousel + upload kit + QA sheets
//   node scripts/carousels/render.mjs --only=02,05          only these
//   ... --no-shots                                          reuse the screens captured last time
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { BASE, OUT, ROOT, SHOTS, launch, sleep } from "./lib.mjs";
import { capture } from "./capture.mjs";
import { families } from "./shots.mjs";
import { carousels } from "./content.mjs";
import { audit, slideHtml } from "./slides.mjs";
import { dirOf, writeIndex, writeKit, writePlan } from "./kit.mjs";

const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
const only = arg("only")?.split(",");
if (!only && !process.argv.includes("--all")) { console.log("Usage: render.mjs --all | --only=02[,05] [--no-shots]"); process.exit(1); }
const list = carousels.filter((c) => !only || only.includes(c.id));
const up = () => fetch(BASE).then((r) => r.ok, () => false);

let server;
if (!process.argv.includes("--no-shots")) {
  if (!(await up())) {
    // Placeholder ids only make the Drive and Dropbox buttons look as they do on the live site.
    server = spawn("npx", ["vite", "--port", new URL(BASE).port || "5173", "--strictPort"], { cwd: ROOT, stdio: "ignore", detached: true, env: { ...process.env, VITE_GOOGLE_CLIENT_ID: "demo", VITE_DROPBOX_APP_KEY: "demo" } });
    for (let i = 0; i < 40 && !(await up()); i++) await sleep(500);
  }
  // Only the recipe families whose screens these carousels use.
  const need = new Set(list.flatMap((c) => c.slides.flatMap((s) => [s.img, s.img2].filter(Boolean))));
  const fams = Object.entries(families).filter(([, f]) => { const src = String(f); return [...need].some((n) => src.includes(`"${n}"`) || src.includes(`/${n}.png`) || src.includes("`sheet-${n}`") && n.startsWith("sheet-") || src.includes("guest-${name}") && /^(share|guest)-(deck|sheet|starter)/.test(n)); }).map(([k]) => k);
  console.log("capturing:", fams.join(", ")); await capture(fams);
  if (server) process.kill(-server.pid);
}
let bad = 0; const browser = await launch(); fs.mkdirSync(path.join(OUT, "_qa"), { recursive: true });
const queue = [...list];
await Promise.all([0, 1, 2].map(async () => {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
  for (let c; (c = queue.shift()); ) {
    const dir = dirOf(c); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const files = [];
    for (const [i, s] of c.slides.entries()) {
      await page.setContent(slideHtml(s, i + 1, c.slides.length)); await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((x) => x.decode())); });
      for (const m of await page.evaluate(audit)) { bad++; console.log(`  ! ${c.id}/${i + 1} ${m}`); }
      const f = path.join(dir, `${String(i + 1).padStart(2, "0")}.png`); await page.screenshot({ path: f }); files.push(f);
    }
    writeKit(c);
    const sheet = await browser.newPage({ viewport: { width: files.length * 442 + 10, height: 560 } });
    await sheet.setContent(`<body style="margin:0;background:#888;display:flex;gap:10px;padding:5px">${files.map((f) => `<img style="height:540px" src="data:image/png;base64,${fs.readFileSync(f).toString("base64")}">`).join("")}</body>`);
    await sheet.evaluate(() => Promise.all([...document.images].map((x) => x.decode()))); await sheet.screenshot({ path: path.join(OUT, "_qa", `qa-${c.id}-${c.slug}.png`) }); await sheet.close();
    console.log(`✓ ${c.id} ${c.slug}: ${files.length} slides`);
  }
}));
await browser.close(); writePlan(); writeIndex(carousels.filter((c) => fs.existsSync(path.join(dirOf(c), "01.png"))).map((c) => c.id));
console.log(bad ? `${bad} layout problems` : "layout: clean", "\nopen", path.join(OUT, "index.html")); void SHOTS;
process.exit(bad ? 2 : 0);
