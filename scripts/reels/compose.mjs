// Draws the caption canvases (HTML → PNG) and composes scenes into the final 1080×1920 reel with ffmpeg.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WIN } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const font = (re) => path.join(ROOT, "dist/assets", fs.readdirSync(path.join(ROOT, "dist/assets")).find((f) => re.test(f)));
// App window in the canvas, clear of Instagram's top 220px, bottom 380px and right 150px.
export const FRAME = { x: 90, y: 545, w: WIN.w, h: WIN.h };

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const mark = (s, hl) => (hl && s.includes(hl) ? esc(s).replace(esc(hl), `<span class="hl">${esc(hl)}</span>`) : esc(s));

function html(body) {
  const logo = fs.readFileSync(path.join(ROOT, "public/icon-512.png")).toString("base64");
  return `<!doctype html><meta charset=utf-8><style>
@font-face{font-family:R,sans-serif;src:url(file://${font(/^rubik-hebrew-wght/)});unicode-range:U+0590-05FF,U+FB1D-FB4F}@font-face{font-family:R,sans-serif;src:url(file://${font(/^rubik-latin-wght/)});unicode-range:U+0000-024F,U+2000-206F}
*{margin:0;box-sizing:border-box}body{width:1080px;height:1920px;font-family:R,sans-serif;direction:rtl;color:#fff;overflow:hidden;
background:radial-gradient(900px 700px at 8% 4%,rgba(246,200,76,.22),transparent 60%),radial-gradient(900px 900px at 100% 100%,rgba(124,196,250,.14),transparent 60%),linear-gradient(165deg,#11223A,#1E3C62)}
.brand{position:absolute;top:232px;right:90px;display:flex;align-items:center;gap:14px;font-size:38px;font-weight:700}
.brand img{width:58px;height:58px;border-radius:15px}
.cap{position:absolute;top:310px;right:90px;left:90px}
.h{font-size:66px;font-weight:900;line-height:1.08;letter-spacing:-.5px}
.s{margin-top:16px;font-size:38px;font-weight:500;line-height:1.3;color:#dbe6f5}
.hl{background:linear-gradient(90deg,#B79CED,#7CC4FA,#8CE0B0,#F6C84C);-webkit-background-clip:text;background-clip:text;color:transparent}
.win{position:absolute;left:${FRAME.x}px;top:${FRAME.y}px;width:${FRAME.w}px;height:${FRAME.h}px;border-radius:44px;box-shadow:0 0 0 8px rgba(255,255,255,.12),0 40px 90px rgba(0,0,0,.5)}
.end{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:40px;text-align:center;padding:0 110px 120px}
.end img{width:230px;height:230px;border-radius:54px;box-shadow:0 30px 80px rgba(0,0,0,.45)}
.end h1{font-size:64px;font-weight:900;line-height:1.15}.end h2{font-size:42px;font-weight:500;color:#dbe6f5}
.cta{background:#F5C431;color:#11223A;font-weight:900;font-size:46px;padding:24px 56px;border-radius:999px;direction:ltr}
.ig{direction:ltr;font-size:38px;color:#dbe6f5}
</style><body>${body.replace("LOGO", `data:image/png;base64,${logo}`)}`;
}

export async function drawCanvas(browser, scene, out) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  const body = scene.outro
    ? `<div class="end"><img src="LOGO"><h1>${mark(scene.outro[0], "חברותא")}</h1><h2>${esc(scene.outro[1])}</h2><div class="cta">havruta-app.github.io</div><div class="ig">@havrutaapp</div></div>`
    : `<div class="brand"><img src="LOGO">חברותא</div><div class="cap"><div class="h">${mark(scene.caption[0], scene.hl)}</div><div class="s">${mark(scene.caption[1], scene.hl)}</div></div><div class="win"></div>`;
  await page.setContent(html(body)); await page.waitForTimeout(300);
  await page.screenshot({ path: out }); await page.close();
}

export async function roundMask(browser, out) {
  const page = await browser.newPage({ viewport: { width: FRAME.w, height: FRAME.h } });
  await page.setContent(`<body style="margin:0;background:#000"><div style="width:${FRAME.w}px;height:${FRAME.h}px;border-radius:44px;background:#fff"></div>`);
  await page.screenshot({ path: out }); await page.close();
}

const ff = (args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
const dur = (f) => parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());

/** One scene: the recorded clip fitted to its slot (sped up or held), inside the canvas. */
export function composeScene({ canvas, clip, mask, dur: D, out }) {
  if (!clip) { ff(["-loop", "1", "-t", String(D), "-i", canvas, "-vf", "fps=30,format=yuv420p,fade=t=in:st=0:d=0.25", "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", out]); return; }
  const L = dur(clip);
  const fit = L > D ? `setpts=PTS*${(D / L).toFixed(4)},` : `tpad=stop_mode=clone:stop_duration=${(D - L + 0.1).toFixed(2)},`;
  ff(["-loop", "1", "-t", String(D), "-i", canvas, "-i", clip, "-loop", "1", "-t", String(D), "-i", mask, "-filter_complex",
    `[1]${fit}fps=30,trim=0:${D},setpts=PTS-STARTPTS,format=rgba[c];[2]format=gray[m];[c][m]alphamerge[w];[0][w]overlay=${FRAME.x}:${FRAME.y}:shortest=1,format=yuv420p`,
    "-t", String(D), "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", out]);
}

/** Joins scenes with short cross-fades and lays the music under them. */
export function joinScenes(parts, durs, music, out) {
  const X = 0.25; const ins = parts.flatMap((p) => ["-i", p]); const f = parts.map((_, i) => `[${i}:v]settb=AVTB,fps=30,format=yuv420p[v${i}]`); let last = "[v0]", off = 0;
  for (let i = 1; i < parts.length; i++) { off += durs[i - 1] - X; f.push(`${last}[v${i}]xfade=transition=fade:duration=${X}:offset=${off.toFixed(3)}[x${i}]`); last = `[x${i}]`; }
  const T = durs.reduce((a, b) => a + b, 0) - X * (parts.length - 1);
  execFileSync("python3", ["-I", path.join(HERE, "music.py"), music, String(T + 0.3)]);
  ff([...ins, "-i", music, "-filter_complex", `${f.join(";")};[${parts.length}:a]volume=0.8,afade=t=out:st=${(T - 1.2).toFixed(2)}:d=1.2[a]`, "-map", last, "-map", "[a]",
    "-t", T.toFixed(2), "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out]);
  return T;
}

/** A 4×3 grid of frames for checking a reel by eye. */
export function contactSheet(video, out) {
  const T = dur(video);
  ff(["-i", video, "-vf", `fps=12/${T.toFixed(2)},scale=270:480,tile=4x3`, "-frames:v", "1", out]);
}
