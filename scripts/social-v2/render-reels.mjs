// node scripts/social-v2/render-reels.mjs --all | --only=01,06  [--stills]   Needs: clips (capture.mjs --clips) and the narration (voice.py).
import { OUT as ROOT_OUT, ROOT, SOON } from "./env.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { icon, ICONS } from "./icons.mjs";
import { reels, siteReel } from "./reels.mjs";
const { OUT, launch } = await import("../reels-factory/lib.mjs"), { stamp, timeline } = await import("../reels-factory/timeline.mjs");
const args = process.argv.slice(2), only = args.find((a) => a.startsWith("--only="))?.slice(7).split(","), list = reels.filter((r) => !only || only.includes(r.n)), stills = args.includes("--stills"), site = args.includes("--site"); // --site: for the About us screen (site-videos.mjs)
const FPS = 30, PY = process.env.REELS_PYTHON || "python3", OLD = path.join(ROOT, "scripts/reels-factory"), HERE = path.join(ROOT, "scripts/social-v2");
const b64 = (f) => fs.readFileSync(f).toString("base64"), fd = path.join(ROOT, "node_modules/@fontsource-variable/rubik/files");
export const fonts = [["hebrew", "U+0590-05FF,U+20AA,U+FB1D-FB4F"], ["latin", "U+0000-00FF,U+2000-206F,U+20AC,U+2190-2193,U+2212"]].map(([s, u]) => `@font-face{font-family:R;font-weight:300 900;unicode-range:${u};src:url(data:font/woff2;base64,${b64(path.join(fd, fs.readdirSync(fd).find((f) => f.startsWith(`rubik-${s}-wght`) && f.endsWith("normal.woff2"))))}) format("woff2")}`).join("");
const logo = `data:image/png;base64,${b64(path.join(ROOT, "public/icon-512.png"))}`;
const duo = `data:image/webp;base64,${b64(path.join(ROOT, "public/assets/havruta-mascot-3d.webp"))}`;
const sky = `<div id="sky"><svg viewBox="0 0 2400 1920" preserveAspectRatio="none"><path id="a1" fill="#2B6CB0" opacity=".55"/><path id="a2" fill="#6D4BC3" opacity=".42"/><path id="a3" fill="#1FA08A" opacity=".34"/><path id="a4" fill="#F5C431" opacity=".2"/></svg></div>`;
const skyJs = `window.sky=(t)=>{const f=(y,h,s,p)=>{let u="",d="";for(let x=0;x<=2400;x+=120){const w=Math.sin(x/420+t*s+p)*150+Math.sin(x/190-t*s*.7+p*2)*46;u+=(x?"L":"M")+x+" "+(y+w);d="L"+x+" "+(y+w+h+Math.sin(x/300+p)*70)+d}return u+d+"Z"};[[230,260,.35,0],[1420,240,.28,2],[520,150,.4,4],[1330,70,.33,1]].forEach((a,i)=>document.getElementById("a"+(i+1)).setAttribute("d",f(...a)))};`;
const shared = `${skyJs}window.ICONS=${JSON.stringify(ICONS)};const ICONS=window.ICONS;window.icon=${icon.toString()};${fs.readFileSync(path.join(OLD, "stage.js"), "utf8")}\n${fs.readFileSync(path.join(HERE, "scenes.js"), "utf8")}\n;window.scenes=scenes;const _u=window.setup;window.setup=async(T)=>{await _u(T);const d=new Image();d.src=window.DUO;await d.decode();for(const v of V)if(v.clip&&v.meta.w>v.meta.h){v.el.classList.add("wide");const h=Math.round(940*v.meta.h/v.meta.w),w=v.el.firstChild;w.style.height=h+"px";w.style.top=(900-h)/2+"px";v.zoom??=[1,1.12,50,45]}};const _s=window.seek;window.seek=(t)=>{window.sky(t);_s(t)};`;
const css = fonts + fs.readFileSync(path.join(OLD, "stage.css"), "utf8") + fs.readFileSync(path.join(HERE, "stage.css"), "utf8");
const page = (body, extra = "") => `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>${css}${extra}</style><body>${sky}<div id="brand"><img src="${logo}">חברותא</div>${body}<script>window.LOGO=${JSON.stringify(logo)};window.DUO=${JSON.stringify(duo)};${shared}</script></body></html>`;
const rich = (s) => s.replace(/[A-Za-z0-9](?:[A-Za-z0-9+.#/:%-]*[A-Za-z0-9+#%])?/g, "<bdi>$&</bdi>");
const browser = await launch();
async function open(html, name) { const f = path.join(OUT, `_${name}.html`); fs.writeFileSync(f, html); const p = await (await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 })).newPage(); p.on("pageerror", (e) => { console.error(name, e.message); process.exitCode = 1; }); await p.goto(`file://${f}`); await p.evaluate(() => document.fonts.ready); return p; }
async function cover(r, dir) {
  const p = await open(page(`<div id="ct">${rich(r.cover[0])}<br><b>${rich(r.cover[1])}</b></div><div id="cv"></div>`, `#brand{top:440px}#ct{position:absolute;left:60px;width:960px;top:530px;text-align:center;font-weight:900;font-size:150px;line-height:1.03;letter-spacing:-4px;white-space:nowrap}#ct b{color:#F5C431;font-weight:900}#cv{position:absolute;left:150px;top:870px;width:780px;height:940px;transform:scale(.66);transform-origin:50% 0}`), `cover${r.n}`);
  await p.evaluate(({ k }) => { window.sky(3); const t = document.getElementById("ct"); let s = 150; const w = () => { const g = document.createRange(); g.selectNodeContents(t); return g.getBoundingClientRect().width; }; while (w() > 940 && s > 60) t.style.fontSize = `${(s -= 4)}px`; document.getElementById("cv").innerHTML = window.scenes[k](k === "clicks" ? 2 : 3); }, { k: r.coverKind });
  await p.waitForTimeout(150); await p.screenshot({ path: path.join(dir, "cover.png") }); await p.context().close();
}
/** A last word never stands alone on screen: it joins the phrase before it. */
function tidy(T) { const out = []; for (const c of T.captions) { const p = out.at(-1); if (p && c.words.length === 1 && c.t0 - p.t1 < 0.05) { p.words.push(...c.words); p.t1 = c.t1; } else out.push(c); } T.captions = out; if (SOON && !site) for (const v of T.visuals) if (v.clip || v.still) v.note = SOON; return T; }
async function one(r) {
  const T = tidy(site ? timeline(siteReel(r), { min: 0 }) : timeline(r, { draft: stills })), dir = path.join(OUT, site ? "_site" : `${r.n}-${r.slug}`), base = path.join(dir, `reel-${r.n}-${r.slug}`); fs.mkdirSync(dir, { recursive: true });
  if (!site) await cover(r, dir);
  const p = await open(page(`<div id="track"><div id="bar"></div></div><div id="stage"></div><div id="cap"></div>`), r.n); await p.evaluate((T) => window.setup(T), T);
  if (stills) { const c = path.join(OUT, "_check"); fs.mkdirSync(c, { recursive: true }); for (const [i, v] of T.visuals.entries()) { await p.evaluate((t) => window.seek(t), v.t0 + (v.t1 - v.t0) * 0.8); await p.screenshot({ path: path.join(c, `${r.n}-${i}.jpg`), type: "jpeg", quality: 80 }); } await p.context().close(); console.log(r.n, T.dur.toFixed(1), "s (draft)"); return; }
  const tj = path.join(dir, site ? `${r.n}.json` : "timeline.json"), silent = path.join(OUT, `_${r.n}.mp4`), wv = path.join(OUT, `_${r.n}v.wav`), wc = path.join(OUT, `_${r.n}c.wav`); fs.writeFileSync(tj, JSON.stringify(T));
  execFileSync(PY, [path.join(OLD, "audio.py"), tj, wv, wc]);
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-r", String(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-threads", "2", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", silent], { stdio: ["pipe", "inherit", "inherit"] }), done = new Promise((ok, no) => ff.on("close", (c) => (c ? no(new Error(`ffmpeg ${c}`)) : ok())));
  const cdp = await p.context().newCDPSession(p);
  for (let f = 0; f < Math.round(T.dur * FPS); f++) { await p.evaluate((t) => window.seek(t), f / FPS); const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 93, optimizeForSpeed: true }); if (!ff.stdin.write(Buffer.from(data, "base64"))) await new Promise((ok) => ff.stdin.once("drain", ok)); }
  ff.stdin.end(); await done; await p.context().close();
  const e = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "${wv}" -af loudnorm=I=-14:TP=-1.5:LRA=7:print_format=json -f null - 2>&1`]).toString(), m = JSON.parse(e.slice(e.lastIndexOf("{"), e.lastIndexOf("}") + 1));
  const norm = `loudnorm=I=-14:TP=-2:LRA=7:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset},alimiter=limit=0.72:attack=2:release=60:level=disabled`;
  const mux = (w, af, out) => execFileSync("ffmpeg", ["-v", "error", "-y", "-i", silent, "-i", w, "-c:v", "copy", "-af", af, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", out]);
  if (site) {
    // Small enough for a phone's connection: 720 wide, one sound channel.
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", silent, "-i", wv, "-vf", "scale=720:-2", "-af", `${norm},afade=t=out:st=${T.dur - 0.3}:d=0.3`, "-c:v", "libx264", "-preset", "slow", "-crf", "30", "-threads", "2", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "72k", "-ac", "1", "-ar", "48000", "-map_metadata", "-1", "-movflags", "+faststart", path.join(dir, `${r.n}.mp4`)]);
    for (const f of [silent, wv, wc]) fs.rmSync(f); console.log(r.n, "site", T.dur, "s"); return;
  }
  mux(wv, norm, `${base}-voiced.mp4`); mux(wc, "anull", `${base}-clean.mp4`);
  fs.writeFileSync(path.join(dir, "subtitles.srt"), T.captions.map((c, i) => `${i + 1}\n${stamp(Math.max(0, c.t0), 1)} --> ${stamp(c.t1, 1)}\n\u200F${c.words.map((w) => w.w).join(" ")}\n`).join("\n"));
  fs.writeFileSync(path.join(dir, "voiceover-script.txt"), T.said.map((s) => `[${stamp(s.t)}–${stamp(s.t1)}] ${s.text}`).join("\n"));
  for (const f of [silent, wv, wc]) fs.rmSync(f); console.log(r.n, r.slug, T.dur, "s");
}
const jobs = [...list]; await Promise.all(Array.from({ length: Number(process.env.JOBS || 2) }, async () => { for (let r; (r = jobs.shift()); ) await one(r).catch((e) => { console.error(r.n, e.message.slice(0, 300)); process.exitCode = 1; }); }));
for (const f of fs.readdirSync(OUT)) if (/^_(cover)?\d\d\.html$/.test(f)) fs.rmSync(path.join(OUT, f));
await browser.close(); void ROOT_OUT;
