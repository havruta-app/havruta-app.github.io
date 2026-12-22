// The slide designs. Everything is HTML at 1080×1350; the screens inside are the real captures.
import fs from "node:fs";
import path from "node:path";
import { ROOT, SHOTS } from "./lib.mjs";
const b64 = (f) => fs.readFileSync(f).toString("base64");
const fontDir = path.join(ROOT, "node_modules/@fontsource-variable/rubik/files");
const fonts = ["hebrew", "latin"].map((s) => `@font-face{font-family:R;font-weight:300 900;src:url(data:font/woff2;base64,${b64(path.join(fontDir, `rubik-${s}-wght-normal.woff2`))}) format("woff2")}`).join("");
const logo = `data:image/png;base64,${b64(path.join(ROOT, "public/icon-512.png"))}`;
const shot = (n) => { const f = path.join(SHOTS, `${n}.png`); if (!fs.existsSync(f)) throw new Error(`missing screen: ${n}`); return `data:image/png;base64,${b64(f)}`; };

const css = `${fonts}*{margin:0;box-sizing:border-box}
body{width:1080px;height:1350px;overflow:hidden;font-family:R,"Noto Color Emoji",sans-serif;color:#fff;direction:rtl;
 background:radial-gradient(720px 620px at 8% 12%,rgba(246,200,76,.16),transparent 70%),radial-gradient(700px 700px at 100% 100%,rgba(124,196,250,.12),transparent 70%),linear-gradient(165deg,#11223A,#1E3C62)}
.top{position:absolute;inset:60px 70px auto;display:flex;justify-content:space-between;align-items:center;height:60px}
.brand{display:flex;gap:16px;align-items:center;font-size:36px;font-weight:800}.brand img{width:58px;height:58px;border-radius:15px;box-shadow:0 0 0 1px rgba(255,255,255,.18)}
.n{direction:ltr;border:2px solid rgba(255,255,255,.6);border-radius:99px;padding:5px 22px;font-size:27px;font-weight:500}
.body{position:absolute;inset:156px 70px 64px;display:flex;flex-direction:column;gap:30px}
h1{font-size:102px;line-height:1.08;font-weight:900;letter-spacing:-1.5px;text-wrap:balance}h2{font-size:66px;line-height:1.14;font-weight:900;letter-spacing:-.8px;text-wrap:balance}
.g{background:linear-gradient(90deg,#B79CED,#7CC4FA 34%,#8CE0B0 67%,#F6C84C);-webkit-background-clip:text;color:transparent;padding-bottom:.06em}
.s{font-size:36px;line-height:1.38;color:#D3DFEE;font-weight:500;text-wrap:pretty}
bdi{unicode-bidi:isolate}
.badge{align-self:flex-start;background:rgba(246,200,76,.14);border:2px solid rgba(246,200,76,.55);color:#FCE3A0;border-radius:99px;padding:10px 28px;font-size:31px;font-weight:700}
.pill{background:#F5C431;color:#11223A;font-weight:800;border-radius:99px;padding:20px 44px;font-size:38px}
.glass{background:rgba(255,255,255,.08);border:1.5px solid rgba(255,255,255,.14);border-radius:34px}
.media{flex:1;min-height:0;display:flex;justify-content:center;align-items:center}
.win{padding:16px;max-height:100%;display:flex;flex-direction:column;box-shadow:0 40px 80px rgba(3,10,22,.45)}
.win .bar{display:flex;gap:10px;direction:ltr;padding:2px 8px 14px}.win .bar i{width:15px;height:15px;border-radius:50%;background:rgba(255,255,255,.28)}
.win .in{overflow:hidden;border-radius:22px;background:#f5f7fa;min-height:0}.win img{display:block;width:100%}
.phone{background:#0B1628;padding:15px 15px 0;border-radius:64px 64px 0 0;box-shadow:0 0 0 2px rgba(255,255,255,.22),0 40px 90px rgba(3,10,22,.55);overflow:hidden}
.phone img{display:block;width:100%;border-radius:50px 50px 0 0}
.call{position:absolute;background:#fff;color:#16304F;font-weight:700;font-size:31px;line-height:1.25;padding:16px 22px;border-radius:24px;text-align:center;text-wrap:balance;box-shadow:0 18px 44px rgba(3,10,22,.45);max-width:262px}
.call.y{background:#F5C431}
.row{display:flex;gap:26px;align-items:center;padding:26px 30px}.num{flex:none;width:76px;height:76px;border-radius:50%;background:#F5C431;color:#11223A;font-weight:900;font-size:42px;display:grid;place-items:center}
.row b{display:block;font-size:41px;font-weight:800;line-height:1.2}.row span{font-size:31px;color:#D3DFEE;line-height:1.35}
.e{flex:none;font-size:58px;width:76px;text-align:center}
.vs{display:grid;gap:22px}.vs .glass{padding:28px 34px}.vs h3{font-size:34px;font-weight:800;margin-bottom:12px}.vs li{list-style:none;font-size:35px;line-height:1.5;font-weight:500}.vs .no{background:rgba(255,140,120,.10);border-color:rgba(255,160,140,.3)}.vs .no h3{color:#FFB9A8}.vs .yes h3{color:#8CE0B0}
`;
/** *word* is the gradient punchline; Latin runs are isolated so they never flip the Hebrew around them. */
export const plain = (s) => s.replace(/\*/g, "");
const rich = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/[A-Za-z0-9][A-Za-z0-9+.#/:%-]*(?: [A-Za-z][A-Za-z0-9+.-]*)*/g, "<bdi>$&</bdi>").replace(/\*(.+?)\*/g, '<span class="g">$1</span>').replace(/\n/g, "<br>");
/** crop: [top, bottom] as fractions of the screen's height, to zoom on the part that matters. */
const inner = (img, crop) => { if (!crop) return `<img src="${shot(img)}">`; const f = fs.readFileSync(path.join(SHOTS, `${img}.png`)), W = f.readUInt32BE(16), H = f.readUInt32BE(20); return `<div style="aspect-ratio:${W}/${Math.round(H * (crop[1] - crop[0]))};overflow:hidden"><img src="${shot(img)}" style="transform:translateY(${-crop[0] * 100}%)"></div>`; };
const win = (img, w = 900, bar = true, crop) => `<div class="glass win" style="width:${w}px">${bar ? '<div class="bar"><i></i><i></i><i></i></div>' : ""}<div class="in">${inner(img, crop)}</div></div>`;
const head = (s) => `<h2>${rich(s.t)}</h2>${s.s ? `<div class="s">${rich(s.s)}</div>` : ""}`;

const kinds = {
  cover: (s) => `<div class="badge">${rich(s.badge)}</div><h1 style="font-size:${s.fs ?? 102}px">${rich(s.t)}</h1><div class="s" style="font-size:41px">${rich(s.s)}</div>
    <div style="position:absolute;left:-30px;top:${s.top ?? 500}px;width:${s.w ?? 800}px;transform:rotate(-4deg)"><div class="glass win" style="max-height:860px"><div class="in">${inner(s.img, s.crop)}</div></div></div>
    <div class="pill" style="position:absolute;right:0;bottom:0;box-shadow:0 18px 44px rgba(3,10,22,.5)">החליקו ←</div>`,
  phone: (s) => `${head(s)}<div style="flex:1;min-height:0;position:relative;margin-bottom:-64px;display:flex;justify-content:${s.side ? "flex-end" : "center"}"><div class="phone" style="width:${Math.min(s.w ?? 600, 600)}px;height:100%"><img src="${shot(s.img)}"></div>${(s.call ?? []).map(([txt, y, side], i) => `<div class="call ${i % 2 ? "" : "y"}" style="top:${y}%;${side === "l" ? "left:-38px" : "right:-38px"}">${rich(txt)}</div>`).join("")}</div>`,
  card: (s) => `${head(s)}<div class="media">${win(s.img, s.w ?? 900, true, s.crop)}</div>${s.foot ? `<div class="glass row" style="padding:22px 30px"><span style="font-size:34px;color:#fff;font-weight:600">${rich(s.foot)}</span></div>` : ""}`,
  duo: (s) => `${head(s)}<div style="flex:1;min-height:0;position:relative"><div style="position:absolute;right:0;top:0;transform:rotate(1.5deg)">${win(s.img, s.w ?? 640, false)}</div><div style="position:absolute;left:0;bottom:0;transform:rotate(-2deg)">${win(s.img2, s.w2 ?? 600, false)}</div></div>`,
  split: (s) => `<h2>${rich(s.t)}</h2><div class="vs"><div class="glass no"><h3>😮‍💨 ${rich(s.no[0])}</h3><ul>${s.no.slice(1).map((x) => `<li>✕ ${rich(x)}</li>`).join("")}</ul></div><div class="glass yes"><h3>✨ ${rich(s.yes[0])}</h3><ul>${s.yes.slice(1).map((x) => `<li>✓ ${rich(x)}</li>`).join("")}</ul></div></div><div class="media" style="align-items:flex-start">${win(s.img, s.w ?? 820, false, s.crop)}</div>`,
  steps: (s) => `${head(s)}<div style="display:grid;gap:${s.img ? 20 : 34}px;${s.img ? "" : "flex:1;align-content:center;zoom:1.12"}">${s.steps.map(([b, x], i) => `<div class="glass row"><div class="num">${i + 1}</div><div><b>${rich(b)}</b><span>${rich(x)}</span></div></div>`).join("")}</div>${s.img ? `<div class="media">${win(s.img, s.w ?? 820, false)}</div>` : ""}`,
  perks: (s) => `<h2>${rich(s.t)}</h2><div class="media">${win(s.img, s.w ?? 860, false)}</div><div style="display:grid;gap:16px">${s.perks.map(([e, b, x]) => `<div class="glass row" style="padding:20px 28px"><div class="e">${e}</div><div><b style="font-size:38px">${rich(b)}</b><span>${rich(x)}</span></div></div>`).join("")}</div>`,
  end: (s) => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:42px;padding-bottom:60px"><div style="font-size:150px;line-height:1">${s.e}</div><h1 style="font-size:92px">${rich(s.t)}</h1><div class="s" style="font-size:40px;max-width:820px">${rich(s.s)}</div><div class="glass" style="padding:24px 38px;font-size:36px;font-weight:600">שמרו את הפוסט ושתפו עם חבר מהקורס 😉</div><div class="pill" style="font-size:46px;padding:26px 60px">הקישור בביו 🔗</div></div>`,
};
export const slideHtml = (s, i, n) => `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>${css}</style><body><div class="top"><div class="brand"><img src="${logo}">חברותא</div><div class="n">${i}/${n}</div></div><div class="body">${kinds[s.k](s)}</div></body></html>`;
/** Layout checks inside the page: nothing cut, nothing outside the slide, screens large enough to read. */
export const audit = () => {
  const out = [], body = document.querySelector(".body"), B = body.getBoundingClientRect();
  for (const e of document.querySelectorAll("h1,h2,.s,.badge,.pill,.call,.row,.vs li,.vs h3")) { const r = e.getBoundingClientRect(); if (r.left < 30 || r.right > 1050 || r.bottom > 1330) out.push(`outside: ${e.textContent.slice(0, 30)}`); if (e.scrollWidth > e.clientWidth + 2) out.push(`cut: ${e.textContent.slice(0, 30)}`); }
  for (const e of document.querySelectorAll(".media .in")) if (e.getBoundingClientRect().height < 230 && e.firstElementChild.getBoundingClientRect().height > 240) out.push(`screen too short: ${Math.round(e.getBoundingClientRect().height)}px`);
  if (body.scrollHeight > B.height + 70 && !document.querySelector(".phone,.badge")) out.push("content taller than the slide");
  return out;
};
