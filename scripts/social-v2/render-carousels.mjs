// node scripts/social-v2/render-carousels.mjs [--only=01,06] [--site]  (--site: for the About us screen, see site.mjs)   Slides at 1080×1350, from the captured screens and the drawn scenes.
import { ROOT, SOON as LABEL } from "./env.mjs";
import fs from "node:fs";
import path from "node:path";
import { icon, ICONS } from "./icons.mjs";
import { carousels, siteSlides } from "./content.mjs";
const { OUT: BASE, SHOTS, launch } = await import("../carousels/lib.mjs");
const site = process.argv.includes("--site"), OUT = site ? path.join(BASE, "_site") : BASE, SOON = site ? "" : LABEL;
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(","), list = carousels.filter((c) => !only || only.includes(c.id)).map((c) => (site ? { ...c, slides: siteSlides(c) } : c));
const b64 = (f) => fs.readFileSync(f).toString("base64"), fd = path.join(ROOT, "node_modules/@fontsource-variable/rubik/files");
const fonts = [["hebrew", "U+0590-05FF,U+20AA,U+FB1D-FB4F"], ["latin", "U+0000-00FF,U+2000-206F,U+20AC,U+2190-2193,U+2212"]].map(([s, u]) => `@font-face{font-family:R;font-weight:300 900;unicode-range:${u};src:url(data:font/woff2;base64,${b64(path.join(fd, `rubik-${s}-wght-normal.woff2`))}) format("woff2")}`).join("");
const logo = `data:image/png;base64,${b64(path.join(ROOT, "public/icon-512.png"))}`, duo = `data:image/webp;base64,${b64(path.join(ROOT, "public/assets/havruta-mascot-3d.webp"))}`;
const rich = (s) => s.replace(/&/g, "&amp;").replace(/[A-Za-z0-9](?:[A-Za-z0-9+.#/:%-]*[A-Za-z0-9+#%])?(?: [A-Za-z](?:[A-Za-z0-9+.-]*[A-Za-z0-9+])?)*/g, "<bdi>$&</bdi>").replace(/\*(.+?)\*/g, "<b>$1</b>");
/** One ribbon runs through the whole carousel: every slide shows its own part of it. */
function ribbon(i, n, light) {
  const W = 1080 * n, f = (y, h, p, a) => { let u = "", d = ""; for (let x = 0; x <= W; x += 60) { const w = Math.sin(x / 520 + p) * a + Math.sin(x / 230 + p * 2) * a * 0.3; u += `${x ? "L" : "M"}${x} ${y + w}`; d = `L${x} ${y + w + h + Math.sin(x / 400 + p) * h * 0.35}${d}`; } return `${u}${d}Z`; };
  const o = light ? [0.2, 0.17, 0.16, 0.28] : [0.6, 0.45, 0.36, 0.26];
  return `<div style="position:absolute;inset:0;overflow:hidden"><svg viewBox="${i * 1080} 0 1080 1350" style="position:absolute;inset:0;width:1080px;height:1350px;filter:blur(38px);transform:scale(1.12)">${[[f(180, 230, 0.4, 170), "#2B6CB0"], [f(930, 230, 2.2, 150), "#6D4BC3"], [f(420, 130, 4.1, 190), "#1FA08A"], [f(860, 60, 1.1, 170), "#F5C431"]].map(([d, c], k) => `<path d="${d}" fill="${c}" opacity="${o[k]}"/>`).join("")}</svg></div>`;
}
const css = `${fonts}html{overflow:hidden}*{margin:0;box-sizing:border-box}bdi{unicode-bidi:isolate}body{width:1080px;height:1350px;overflow:hidden;position:relative;font-family:R,sans-serif;direction:rtl;color:#fff;background:#0A1728}
body.l{background:#F2F5FA;color:#10233C}b{font-weight:900;color:#F5C431}.l b{color:#2456C9}
.brand{position:absolute;top:52px;right:64px;display:flex;gap:14px;align-items:center;font-size:32px;font-weight:800;opacity:.92}.brand img{width:50px;height:50px;border-radius:14px}
.dots{position:absolute;top:70px;left:64px;display:flex;gap:9px;direction:rtl}.dots i{width:12px;height:12px;border-radius:9px;background:currentColor;opacity:.28}.dots i.on{width:38px;opacity:1;background:#F5C431}.l .dots i.on{background:#2456C9}
h1{position:absolute;right:64px;left:64px;top:136px;font-weight:900;letter-spacing:-3px;line-height:1.02;text-wrap:balance}h1.big{font-size:150px}h1.mid{font-size:104px;letter-spacing:-2px}
.s{font-size:42px;font-weight:600;line-height:1.3;color:#C9D6E6;text-wrap:balance}.l .s{color:#465A73}
.scr{position:absolute;overflow:hidden;background:#f4f7fb;border-radius:52px;box-shadow:0 0 0 11px rgba(255,255,255,.14),0 50px 110px rgba(2,8,18,.6)}.l .scr{box-shadow:0 0 0 10px #fff,0 40px 90px rgba(24,48,90,.28)}.scr img{display:block;width:100%}
.soon{position:absolute;left:50%;bottom:34px;transform:translateX(-50%);background:#10233C;color:#fff;font-size:27px;font-weight:700;border-radius:99px;padding:11px 28px;white-space:nowrap;box-shadow:0 0 0 3px rgba(255,255,255,.35),0 12px 30px rgba(2,8,18,.35)}
.go{position:absolute;left:64px;bottom:56px;display:flex;gap:16px;align-items:center;background:#F5C431;color:#0A1728;border-radius:99px;padding:20px 38px;font-size:40px;font-weight:900;box-shadow:0 18px 50px rgba(2,8,18,.5)}
.rows{position:absolute;right:64px;left:64px;display:grid;gap:28px}.r{display:flex;gap:34px;align-items:center;border-radius:40px;padding:36px 38px;background:rgba(255,255,255,.075);border:2.5px solid rgba(255,255,255,.17)}.l .r{background:#fff;border-color:#DCE5F0;box-shadow:0 20px 50px rgba(24,48,90,.1)}
.r .ic{width:120px;height:120px;border-radius:36px;display:grid;place-items:center;flex:none}.r p{font-size:52px;font-weight:900;line-height:1.12}.r span{display:block;font-size:37px;font-weight:600;color:#A9BBD0;margin-top:6px;line-height:1.25}.l .r span{color:#5A6E88}
#sc{position:absolute;left:150px;width:780px;height:940px;transform-origin:50% 0;color:#fff}
.pt{background:linear-gradient(90deg,#B79CED,#7CC4FA)}`;
const COL = ["#F5C431", "#7CC4FA", "#8CE0B0", "#FF8F70"], COLL = ["#B37A00", "#2456C9", "#13875a", "#C2410C"];
const size = (img) => { const f = fs.readFileSync(path.join(SHOTS, `${img}.png`)); return [f.readUInt32BE(16), f.readUInt32BE(20)]; };
function html(c, s, i) {
  const n = c.slides.length, light = !!s.light, big = s.k === "cover" || s.k === "end", soon = SOON ? `<div class="soon">${SOON}</div>` : "";
  let b = s.t && !s.noT ? `<h1 id="t" class="${big ? "big" : "mid"}">${rich(s.t)}${s.s && s.k !== "end" ? `<div class="s" style="margin-top:22px;letter-spacing:0">${rich(s.s)}</div>` : ""}</h1>` : "";
  if (s.img) b += `<div class="scr" id="scr" data-box="${s.box ?? ""}" data-r="${size(s.img)[1] / size(s.img)[0] * (s.box ? (s.box[3] - s.box[1]) / (s.box[2] - s.box[0]) : 1)}" data-crop="${s.crop ?? 0}" data-wide="${s.wide ?? ""}"><img src="data:image/png;base64,${b64(path.join(SHOTS, `${s.img}.png`))}"></div>${soon}`;
  if (s.art) b += `<div id="sc" data-art="${s.art}"></div>`;
  if (s.rows) b += `<div class="rows" id="rows">${s.rows.map(([ic, a, x], k) => { const col = (light ? COLL : COL)[k % 4]; return `<div class="r"><div class="ic" style="background:${col}22;border:3px solid ${col}66">${icon(ic, 68, col, 2)}</div><p>${rich(a)}<span>${rich(x)}</span></p></div>`; }).join("")}</div>`;
  if (s.k === "cover" && !site) b += `<div class="go">החליקו<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#0A1728" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4M11 5l-7 7 7 7"/></svg></div>`;
  if (s.k === "end") b += `<img src="${duo}" style="position:absolute;left:240px;top:430px;width:600px;filter:drop-shadow(0 40px 60px rgba(2,8,18,.6))"><div style="position:absolute;inset:auto 60px 60px;text-align:center"><div class="s" style="margin-bottom:28px;color:#fff;text-shadow:0 4px 24px #0A1728">${rich(s.s)}</div><div style="display:inline-flex;gap:20px;align-items:center;background:#F5C431;color:#0A1728;font-weight:900;font-size:58px;border-radius:99px;padding:26px 60px;box-shadow:0 18px 60px rgba(2,8,18,.55)">${icon("link", 62, "#0A1728", 2.6)}הקישור בביו</div></div>`;
  return `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>${css}</style><body class="${light ? "l" : ""}">${ribbon(i, n, light)}<div class="brand"><img src="${logo}">חברותא</div>${site ? "" : `<div class="dots">${c.slides.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</div>`}${b}<script>window.LOGO=${JSON.stringify(logo)};window.DUO=${JSON.stringify(duo)};window.ICONS=${JSON.stringify(ICONS)};{const ICONS=window.ICONS;window.icon=${icon.toString()};${fs.readFileSync(path.join(ROOT, "scripts/reels-factory/stage.js"), "utf8")}\n${fs.readFileSync(path.join(ROOT, "scripts/social-v2/scenes.js"), "utf8")};window.scenes=scenes;}</script></body></html>`;
}
/** Fits the title and puts the screen or the rows in the space that is left. Returns what looks wrong. */
const fit = ({ k }) => {
  const bad = [], h = document.getElementById("t"), H = () => (h ? h.offsetTop + h.offsetHeight : 120), max = k === "cover" || k === "end" ? 330 : 300;
  if (h) { let f = parseFloat(getComputedStyle(h).fontSize); while ((h.offsetHeight > max || h.scrollWidth > h.clientWidth) && f > 62) h.style.fontSize = `${(f -= 3)}px`; if (k === "end") h.style.textAlign = "center"; }
  const y = H() + (k === "cover" ? 56 : 52), s = document.getElementById("scr"), a = document.getElementById("sc"), r = document.getElementById("rows");
  if (s) { const R = +s.dataset.r, crop = +s.dataset.crop, room = 1350 - y; let w = s.dataset.wide ? 1010 : 860, full = w * R * (1 - crop); if (!s.dataset.wide && full < room - 130) { w = Math.min(960, w * ((room - 130) / full)); full = w * R * (1 - crop); }
    const fits = full <= room - 110, hh = fits ? full : room + 60; Object.assign(s.style, { width: `${w}px`, left: `${(1080 - w) / 2}px`, height: `${hh}px`, top: `${y + (fits ? (room - 100 - full) / 2 : 0)}px` }); if (s.dataset.box) { const [l, t, rr, bb] = s.dataset.box.split(",").map(Number), k = 1 / (rr - l), i = s.firstChild; i.style.width = `${w * k}px`; i.style.maxWidth = "none"; i.style.position = "absolute"; i.style.left = `${-w * k * l}px`; i.style.top = `${-w * R * (t / (bb - t))}px`; } else s.firstChild.style.marginTop = `${-w * R * crop}px`; if (k === "cover") { s.style.transform = "rotate(-2.5deg)"; } }
  if (a) { a.innerHTML = window.scenes[a.dataset.art](a.dataset.art === "clicks" ? 9 : 3); const z = Math.min(1.12, (1350 - y - (k === "cover" ? 130 : 70)) / 940); a.style.top = `${y + Math.max(0, (1350 - y - 60 - 940 * z) / 2) * (h ? 0.4 : 1)}px`; a.style.transform = `scale(${z})`; }
  if (r) { const free = 1350 - y - 70 - r.offsetHeight; if (free < 0) bad.push(`rows too tall by ${-free}`); r.style.top = `${y + Math.max(0, free) * 0.42}px`; }
  if (scrollX || document.scrollingElement.scrollLeft) bad.push("shifted"); for (const e of document.querySelectorAll("h1,.r p,.s,.soon,.go")) { const q = e.getBoundingClientRect(); if (q.left < 30 || q.right > 1050 || q.bottom > 1340 || e.scrollWidth > e.clientWidth + 2) bad.push(`out: ${e.textContent.slice(0, 24)}`); }
  return bad;
};
const b = await launch(), jobs = list.flatMap((c) => c.slides.map((s, i) => [c, s, i])); let bad = 0;
for (const c of list) { const d = path.join(OUT, `${c.id}-${c.slug}`); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
await Promise.all([0, 1, 2].map(async () => { const p = await (await b.newContext({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 })).newPage(); p.on("pageerror", (e) => console.log("ERR", e.message));
  for (let j; (j = jobs.shift()); ) { const [c, s, i] = j; await p.setContent(html(c, s, i)); await p.evaluate(() => Promise.all([document.fonts.load("900 40px R", "ש"), document.fonts.load("900 40px R", "A"), document.fonts.load("600 40px R", "שA")]).then(() => document.fonts.ready)); await p.evaluate(() => Promise.all([...document.images].map((x) => x.decode()))); const e = await p.evaluate(fit, { k: s.k }); if (e.length) { bad++; console.log(c.id, i + 1, e.join("; ")); }
    await p.screenshot({ path: path.join(OUT, `${c.id}-${c.slug}`, `slide-${String(i + 1).padStart(2, "0")}.png`) }); } }));
await b.close(); console.log(`${list.length} carousels, ${bad} layout warnings`);
