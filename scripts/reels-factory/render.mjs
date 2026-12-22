// node scripts/reels-factory/render.mjs --all | --only=03,06   [--capture] [--stills=2.5,9 (frames only, for checking)]
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { CLIPS, OUT, ROOT, launch } from "./lib.mjs";
import { SHOTS } from "../carousels/lib.mjs";
import { reels, spoken } from "./scripts.mjs";
import { stamp, timeline } from "./timeline.mjs";
const args = process.argv.slice(2), opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const only = opt("only")?.split(","), list = reels.filter((r) => args.includes("--all") || only?.includes(r.n));
if (!list.length) { console.log("usage: render.mjs --all | --only=03,06 [--capture] [--stills=2.5,9]"); process.exit(1); }
const HERE = path.join(ROOT, "scripts/reels-factory"), FPS = 30, PY = process.env.REELS_PYTHON || "python3";
const b64 = (f) => fs.readFileSync(f).toString("base64"), fontDir = path.join(ROOT, "node_modules/@fontsource-variable/rubik/files");
const fonts = [["hebrew", "U+0590-05FF,U+20AA,U+FB1D-FB4F"], ["latin", "U+0000-00FF,U+2000-206F,U+20AC,U+2190-2193,U+2212"]].map(([s, u]) => `@font-face{font-family:R;font-weight:300 900;unicode-range:${u};src:url(data:font/woff2;base64,${b64(path.join(fontDir, `rubik-${s}-wght-normal.woff2`))}) format("woff2")}`).join("");
const logo = `data:image/png;base64,${b64(path.join(ROOT, "public/icon-512.png"))}`;
const css = fonts + fs.readFileSync(path.join(HERE, "stage.css"), "utf8"), js = fs.readFileSync(path.join(HERE, "stage.js"), "utf8");
const html = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>${css}</style><body><div id="brand"><img src="${logo}">חברותא</div><div id="track"><div id="bar"></div></div><div id="stage"></div><div id="cap"></div><script>window.LOGO=${JSON.stringify(logo)}</script><script>${js}</script></body></html>`;
export const rich = (s) => s.replace(/[A-Za-z0-9][A-Za-z0-9+.#/:%-]*/g, "<bdi>$&</bdi>");
const coverHtml = (r) => `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>${css}
#c{position:absolute;left:90px;width:900px;top:470px;height:960px;text-align:center}#c h1{font-size:112px;font-weight:900;line-height:1.06;letter-spacing:-2px;white-space:nowrap}
#c .im{margin:44px auto 0;width:640px;height:640px;border-radius:52px;overflow:hidden;box-shadow:0 0 0 12px rgba(255,255,255,.12),0 40px 100px rgba(3,10,22,.6);transform:rotate(-3deg);background:#f5f7fa}#c .im img{width:100%;display:block}
#play{position:absolute;left:0;bottom:-20px;width:150px;height:150px;border-radius:50%;background:#F5C431;display:grid;place-items:center;box-shadow:0 20px 60px rgba(3,10,22,.6)}#play:after{content:"";border-inline-start:0;border-style:solid;border-width:34px 0 34px 54px;border-color:transparent transparent transparent #11223A;margin-left:14px}
</style><body><div id="brand" style="top:372px">${`<img src="${logo}">`}חברותא</div><div id="c"><h1 id="t">${rich(r.cover[0])}<br><span class="g">${rich(r.cover[1])}</span></h1><div class="im">${r.coverShot ? `<img src="file://${SHOTS}/${r.coverShot}.png">` : `<div id="svg" style="position:relative;width:780px;height:940px;transform:scale(.68);transform-origin:0 0;margin:0 55px;color:#fff"></div>`}</div><div id="play"></div></div></body></html>`;

if (args.includes("--capture")) { const { capture } = await import("./capture.mjs"); const f = await capture(); if (f.length) console.log(f.join("\n")); }
const browser = await launch();
async function open(content, name) { const f = path.join(OUT, `_${name}.html`); fs.writeFileSync(f, content); const p = await (await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 })).newPage(); p.on("pageerror", (e) => console.log(name, e.message)); await p.goto(`file://${f}`); return p; }

async function one(r) {
  const T = timeline(r, { draft: !!opt("stills") }), dir = path.join(OUT, `${r.n}-${r.slug}`), base = path.join(dir, `reel-${r.n}-${r.slug}`); fs.mkdirSync(dir, { recursive: true });
  const p = await open(html, r.n); await p.evaluate((T) => window.setup(T), T);
  if (opt("stills")) { const st = opt("stills") === "auto" ? T.visuals.map((v) => v.t0 + (v.t1 - v.t0) * 0.72) : opt("stills").split(",").map(Number); fs.mkdirSync(path.join(OUT, "_check"), { recursive: true });
    for (const [i, t] of st.entries()) { await p.evaluate((t) => window.seek(t), t); await p.screenshot({ path: path.join(OUT, "_check", `${r.n}-${String(i).padStart(2, "0")}.jpg`), type: "jpeg", quality: 85 }); } await p.context().close(); return console.log(r.n, T.dur, "s,", st.length, "frames"); }
  const tj = path.join(dir, "timeline.json"), silent = path.join(OUT, `_${r.n}.mp4`), wv = path.join(OUT, `_${r.n}v.wav`), wc = path.join(OUT, `_${r.n}c.wav`); fs.writeFileSync(tj, JSON.stringify(T));
  execFileSync(PY, [path.join(HERE, "audio.py"), tj, wv, wc]);
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-r", String(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-maxrate", "12M", "-bufsize", "20M", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", silent], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((ok, no) => ff.on("close", (c) => (c ? no(new Error(`ffmpeg ${c}`)) : ok())));
  const cdp = await p.context().newCDPSession(p);
  for (let f = 0; f < Math.round(T.dur * FPS); f++) { await p.evaluate((t) => window.seek(t), f / FPS); const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 94, optimizeForSpeed: true }); if (!ff.stdin.write(Buffer.from(data, "base64"))) await new Promise((r) => ff.stdin.once("drain", r)); }
  ff.stdin.end(); await done;
  const measure = (w) => { const e = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "${w}" -af loudnorm=I=-14:TP=-1.5:LRA=7:print_format=json -f null - 2>&1`]).toString(); return JSON.parse(e.slice(e.lastIndexOf("{"), e.lastIndexOf("}") + 1)); };
  const m = measure(wv), norm = `loudnorm=I=-14:TP=-2:LRA=7:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset},alimiter=limit=0.72:attack=2:release=60:level=false`;
  const mux = (wav, af, out, title) => execFileSync("ffmpeg", ["-v", "error", "-y", "-i", silent, "-i", wav, "-c:v", "copy", "-af", af, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", "-metadata", `title=${title}`, "-shortest", out]);
  mux(wv, norm, `${base}-voiced.mp4`, r.cover.join(" ")); mux(wc, "anull", `${base}-clean.mp4`, r.cover.join(" "));
  fs.writeFileSync(path.join(dir, "voiceover-script.txt"), `${r.cover.join(" ")}\n${"=".repeat(30)}\nקצב רגוע, בגובה העיניים. לעצור רגע בכל נקודה.\n\n` + T.said.map((s, i) => `[${stamp(s.t)}–${stamp(s.t1)}]  ${spoken(r.lines[i])}`).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "subtitles.srt"), T.captions.map((c, i) => `${i + 1}\n${stamp(Math.max(0, c.t0), 1)} --> ${stamp(c.t1, 1)}\n\u200F${c.words.map((w) => w.w).join(" ")}\n`).join("\n"));
  await p.context().close(); const q = await open(coverHtml(r), `cover${r.n}`); await q.evaluate(async ([js]) => { await document.fonts.load("900 40px R", "שלום A"); await document.fonts.ready; const t = document.getElementById("t"); let s = 124; while (s > 60) { t.style.fontSize = `${s}px`; if (t.scrollWidth <= 900) break; s -= 2; } const b = document.getElementById("svg"); if (b) { b.innerHTML = ""; } }, [js]);
  if (!r.coverShot) await q.evaluate(([js, logo]) => { window.LOGO = logo; (0, eval)(`${js};document.getElementById("svg").innerHTML=scenes.ours(9)`); const im = document.querySelector(".im"); im.style.background = "linear-gradient(165deg,#1a3357,#274b78)"; }, [js, logo]);
  await q.waitForTimeout(200); await q.screenshot({ path: path.join(dir, "cover.png") }); await q.context().close();
  for (const f of [silent, wv, wc]) fs.rmSync(f); console.log(r.n, r.slug, T.dur, "s");
}
const jobs = [...list], t0 = Date.now();
await Promise.all(Array.from({ length: Number(process.env.JOBS || 3) }, async () => { for (let r; (r = jobs.shift()); ) await one(r); }));
for (const f of fs.readdirSync(OUT)) if (/^_(cover)?\d\d\.html$/.test(f)) fs.rmSync(path.join(OUT, f));
await browser.close(); console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s`);
if (!opt("stills")) await import("./kit.mjs").then((m) => m.kit()).catch((e) => console.log("kit:", e.message));
