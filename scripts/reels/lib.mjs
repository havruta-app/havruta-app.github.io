// Recording helpers for the Instagram reels: a demo-mode page, an animated cursor, and frame capture
// through the Chrome DevTools screencast (crisp device-pixel frames, unlike Playwright's built-in video).
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const BASE = process.env.REELS_URL || "http://localhost:5173/";
// The app window inside the 1080×1920 canvas: 840×1000 px, i.e. a 400×476 CSS viewport at 2.1x.
export const VIEW = { width: 400, height: 476 }, DSF = 2.1, WIN = { w: 840, h: 1000 };

const HIDE = `div[role=status].bg-violet-50, nav.fixed.bottom-0, header.sticky.top-0, [data-feedback-bubble], .feedback-bubble { display: none !important; }
  * { scrollbar-width: none !important; } *::-webkit-scrollbar { display: none !important; }
  #reel-cursor { position: fixed; z-index: 2147483647; width: 26px; height: 26px; pointer-events: none; left: 0; top: 0;
    transform: translate(-3px, -2px); filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
  .reel-ripple { position: fixed; z-index: 2147483646; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 999px;
    border: 3px solid #7CC4FA; pointer-events: none; animation: reelrip .5s ease-out forwards; }
  @keyframes reelrip { to { transform: scale(3.6); opacity: 0; } }`;

const CURSOR = `<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7.5 19 2.6-7.6L21 10.8z" fill="#fff" stroke="#11223A" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

export async function launch() { return chromium.launch(); }

/** A fresh context in Hebrew, with the demo opened and the chrome hidden. */
export async function demoPage(browser, { demo = true, lang = "he" } = {}) {
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: DSF, locale: "he-IL", isMobile: true, hasTouch: false });
  const page = await ctx.newPage();
  await page.addInitScript(([lang, css, cur]) => {
    localStorage.setItem("havruta.lang", lang); sessionStorage.setItem("havruta.tour.seen", "1"); localStorage.setItem("havruta.feedback.hidden", "1");
    addEventListener("DOMContentLoaded", () => {
      const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
      const c = document.createElement("div"); c.id = "reel-cursor"; c.innerHTML = cur; c.style.left = "330px"; c.style.top = "380px"; document.body.appendChild(c);
    });
  }, [lang, HIDE, CURSOR]);
  await page.goto(BASE);
  if (demo) {
    await page.getByRole("button", { name: /נסו במצב הדגמה/ }).first().click();
    await page.waitForTimeout(2500);
  }
  return { ctx, page };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Move the drawn cursor smoothly (ease in-out) to a point, then the real mouse. */
export async function moveTo(page, x, y, ms = 450) {
  await page.evaluate(([x, y, ms]) => new Promise((done) => {
    const c = document.getElementById("reel-cursor"); if (!c) return done();
    const x0 = parseFloat(c.style.left) || 0, y0 = parseFloat(c.style.top) || 0, t0 = performance.now();
    const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
    const step = (now) => { const p = Math.min(1, (now - t0) / ms), e = ease(p);
      c.style.left = `${x0 + (x - x0) * e}px`; c.style.top = `${y0 + (y - y0) * e}px`;
      if (p < 1) requestAnimationFrame(step); else done(); };
    requestAnimationFrame(step);
  }), [x, y, ms]);
  await page.mouse.move(x, y);
}

async function ripple(page, x, y) {
  await page.evaluate(([x, y]) => { const r = document.createElement("div"); r.className = "reel-ripple"; r.style.left = `${x}px`; r.style.top = `${y}px`; document.body.appendChild(r); setTimeout(() => r.remove(), 600); }, [x, y]);
}

/** Scroll a locator into the upper part of the window, glide the cursor to it, and click. */
export async function click(page, loc, { pause = 250, scroll = true } = {}) {
  const el = loc.first();
  await el.waitFor({ state: "visible", timeout: 6000 });
  if (scroll) await el.evaluate((n) => { const r = n.getBoundingClientRect(); if (r.top < 40 || r.bottom > innerHeight - 40) n.scrollIntoView({ block: "center", behavior: "smooth" }); });
  await sleep(600);
  const b = await el.boundingBox();
  const x = b.x + Math.min(b.width / 2, 60), y = b.y + b.height / 2;
  await moveTo(page, x, y);
  await ripple(page, x, y);
  await page.mouse.click(x, y);
  await sleep(pause);
}

export async function type(page, text, delay = 85) { await page.keyboard.type(text, { delay }); }

export async function smoothScroll(page, dy, ms = 900) {
  await page.evaluate(([dy, ms]) => new Promise((done) => {
    const y0 = scrollY, t0 = performance.now();
    const step = (now) => { const p = Math.min(1, (now - t0) / ms); scrollTo(0, y0 + dy * (1 - Math.pow(1 - p, 3))); p < 1 ? requestAnimationFrame(step) : done(); };
    requestAnimationFrame(step);
  }), [dy, ms]);
}

/** Records the page through the DevTools screencast into JPEG frames with timestamps. */
export async function recorder(page, dir) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async (f) => {
    const file = path.join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push({ file, t: f.metadata.timestamp });
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  // A 1px nudge every 100ms keeps frames coming on still screens, so timing stays exact.
  await page.evaluate(() => { if (window.__reelTick) return; const d = document.createElement("div"); d.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:.01;pointer-events:none;z-index:2147483647"; document.documentElement.appendChild(d); let k = 0; window.__reelTick = setInterval(() => { d.style.background = (k++ % 2) ? "#000" : "#fff"; }, 100); });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: WIN.w, maxHeight: WIN.h, everyNthFrame: 1 });
  return {
    async stop(out) {
      await cdp.send("Page.stopScreencast"); await sleep(200);
      const end = Date.now() / 1000;
      const lines = [];
      frames.forEach((f, i) => { const next = i + 1 < frames.length ? frames[i + 1].t : end; lines.push(`file '${f.file}'`, `duration ${Math.max(0.001, next - f.t).toFixed(4)}`); });
      lines.push(`file '${frames[frames.length - 1].file}'`);
      fs.writeFileSync(path.join(dir, "list.txt"), lines.join("\n"));
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"),
        "-vf", `scale=${WIN.w}:${WIN.h}:force_original_aspect_ratio=decrease,pad=${WIN.w}:${WIN.h}:(ow-iw)/2:0:white,fps=30,format=yuv420p`,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", out]);
      return frames.length ? frames[frames.length - 1].t - frames[0].t : 0;
    },
  };
}
