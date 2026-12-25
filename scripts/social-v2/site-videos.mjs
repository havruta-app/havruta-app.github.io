// node scripts/social-v2/site-videos.mjs   Puts the v2 reels first among the short videos of the About us screen (public/news, src/news/posts.json).
// First: JOBS=3 REELS_PYTHON=... node scripts/social-v2/render-reels.mjs --all --site   (without "coming soon" and the closing call)
import { OUT, ROOT } from "./env.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ORDER, reels, siteVideos } from "./reels.mjs";
const IN = path.join(OUT, "reels"), PUB = path.join(ROOT, "public/news"), DATA = path.join(ROOT, "src/news/posts.json");
const videos = Object.entries(siteVideos).sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0])).map(([n, [he, en, hook, text]]) => {
  const r = reels.find((x) => x.n === n);
  fs.copyFileSync(path.join(IN, "_site", `${n}.mp4`), path.join(PUB, `vs${n}.mp4`));
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", path.join(IN, `${n}-${r.slug}`, "cover.png"), "-frames:v", "1", "-vf", "scale=480:-2:flags=lanczos", "-c:v", "libwebp", "-quality", "74", "-compression_level", "6", path.join(PUB, `vs${n}-s.webp`)]);
  return { id: `s${n}`, fresh: true, date: "2026-12-25", he, en, hook, text };
});
const old = JSON.parse(fs.readFileSync(DATA, "utf8"));
fs.writeFileSync(DATA, `${JSON.stringify({ ...old, videos: [...videos, ...old.videos.filter((v) => !v.fresh)] }, null, 1)}\n`);
console.log(`${videos.length} videos`);
