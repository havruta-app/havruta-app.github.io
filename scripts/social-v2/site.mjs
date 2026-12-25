// node scripts/social-v2/site.mjs   Puts the v2 carousels at the top of the About us screen (public/news, src/news/posts.json),
// without the closing slide, "swipe", dots and the "coming soon" label. Needs the captured screens (capture.mjs --stills).
import { OUT, ROOT } from "./env.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { carousels, siteOrder, siteSlides, siteText, siteTitles } from "./content.mjs";
const run = promisify(execFile), IN = path.join(OUT, "carousels/_site"), PUB = path.join(ROOT, "public/news"), DATA = path.join(ROOT, "src/news/posts.json");
execFileSync("node", [path.join(ROOT, "scripts/social-v2/render-carousels.mjs"), "--site"], { stdio: "inherit" });
for (const f of fs.readdirSync(PUB)) if (/^ps\d/.test(f)) fs.rmSync(path.join(PUB, f));
const webp = (from, to, w, q) => run("ffmpeg", ["-v", "error", "-y", "-i", from, "-frames:v", "1", "-vf", `scale=${w}:-2:flags=lanczos`, "-c:v", "libwebp", "-quality", String(q), "-compression_level", "6", path.join(PUB, to)]);
const plain = (s) => s.replace(/\*/g, "").replace(/\s+/g, " ").trim(), jobs = [], posts = siteOrder.map((id) => {
  const c = carousels.find((x) => x.id === id), dir = path.join(IN, `${c.id}-${c.slug}`), n = siteSlides(c).length;
  for (let i = 1; i <= n; i++) { const f = path.join(dir, `slide-${String(i).padStart(2, "0")}.png`); jobs.push([f, `ps${id}-${i}.webp`, 1080, 78]); if (i === 1) jobs.push([f, `ps${id}-s.webp`, 480, 76]); }
  return { id: `s${id}`, fresh: true, date: "2026-12-25", he: c.name, en: siteTitles[id], hook: c.hook, text: siteText[id] ?? c.body, slides: siteSlides(c).map((s) => [plain(s.t), s.a].filter(Boolean).join(" ")) };
});
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift()); ) await webp(...j); }));
const old = JSON.parse(fs.readFileSync(DATA, "utf8"));
fs.writeFileSync(DATA, `${JSON.stringify({ ...old, posts: [...posts, ...old.posts.filter((p) => !p.fresh)] }, null, 1)}\n`);
console.log(`${posts.length} posts`);
