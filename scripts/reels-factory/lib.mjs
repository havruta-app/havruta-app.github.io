// Recording for the explained Hebrew reels: real app screens in demo mode, with a drawn cursor, as timestamped frames.
import fs from "node:fs";
import path from "node:path";
import { ROOT, BASE, chromium, open as openShot, sleep } from "../carousels/lib.mjs";
import { moveTo } from "../reels/lib.mjs";
export { ROOT, BASE, sleep };
export const OUT = process.env.REELS_OUT || path.join(ROOT, "reels-output");
export const CLIPS = path.join(OUT, "_clips"), STILLS = path.join(OUT, "_stills");
/** The window inside the video: 780×940 px, a 390×470 CSS viewport at 2x. */
export const VIEW = { width: 390, height: 470 };
export const failures = [];

const CSS = `div[role=region].bg-violet-50,[data-feedback-bubble],.feedback-bubble,[data-tour-bubble],[data-ask-fab],nav.fixed.bottom-0,header.sticky.top-0,[data-reel] aside.h-dvh{display:none!important}
*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}
#reel-cursor{position:fixed;z-index:2147483647;width:30px;height:30px;pointer-events:none;transform:translate(-3px,-2px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.4))}
.reel-ripple{position:fixed;z-index:2147483646;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:99px;border:3px solid #3e63ad;pointer-events:none;animation:reelrip .5s ease-out forwards}
@keyframes reelrip{to{transform:scale(3.8);opacity:0}}`;
const CURSOR = `<svg viewBox="0 0 24 24" width="30" height="30"><path d="M3 2l7.5 19 2.6-7.6L21 10.8z" fill="#fff" stroke="#11223A" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

export const launch = () => chromium.launch({ args: ["--lang=he-IL"], env: { ...process.env, LANGUAGE: "he", LANG: "he_IL.UTF-8" } });

/** A demo page (preset: student | staff | null for a visitor who never opened Havruta) with real motion. */
export async function page(browser, { preset = "student", view = VIEW, dsf = 2, wide = false, sharp = false } = {}) {
  const context = await browser.newContext({ viewport: view, deviceScaleFactor: dsf, locale: "he-IL", timezoneId: "Asia/Jerusalem", isMobile: !wide || sharp, hasTouch: false, permissions: ["clipboard-read", "clipboard-write"] });
  await context.addInitScript(([css, cur, view]) => {
    // In the dev server StrictMode cancels the whiteboard's first frame and it never repaints; the live build is fine.
    window.cancelAnimationFrame = () => {};
    addEventListener("DOMContentLoaded", () => {
      document.documentElement.dataset.reel = "1";
      const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
      const c = document.createElement("div"); c.id = "reel-cursor"; c.innerHTML = cur; c.style.left = `${view.width * 0.75}px`; c.style.top = `${view.height * 0.85}px`; document.body.appendChild(c);
    });
  }, [CSS, CURSOR, view]);
  const p = await openShot(browser, { preset, context });
  // The still-screens helper turns motion off; the reels want it.
  p.setDefaultTimeout(15000); p.setDefaultNavigationTimeout(45000);
  await motion(p); return p;
}
const motion = (p) => p.evaluate(() => { for (const s of document.head.querySelectorAll("style")) if (s.textContent.includes("animation-duration:.001s")) s.textContent = s.textContent.replace(/\*,\*::before,\*::after\{[^}]*\}/, "").replace(".pointer-events-none.fixed,", ""); });
export async function visit(p, url) { await p.goto(url); await p.waitForSelector("main", { timeout: 20000 }); await sleep(1800); await motion(p); }

/** Smooth scroll until a text or locator sits `off` px from the top. */
export async function scrollTo(p, target, off = 40, ms = 900) {
  const loc = typeof target === "string" ? p.locator("main").getByText(target).first() : target.first();
  await loc.evaluate((e, [off, ms]) => new Promise((done) => {
    let box = e.parentElement; while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    const root = !box || box === document.body || box === document.documentElement; if (root) box = document.scrollingElement;
    const y0 = box.scrollTop, dy = e.getBoundingClientRect().top - (root ? 0 : box.getBoundingClientRect().top) - off, t0 = performance.now();
    const f = (n) => { const k = Math.min(1, (n - t0) / ms), q = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; box.scrollTop = y0 + dy * q; k < 1 ? requestAnimationFrame(f) : done(); };
    requestAnimationFrame(f);
  }), [off, ms]);
}
/** Glide to an element and click it, with a ripple. */
export async function tap(p, loc, { pause = 500, ms = 450, scroll = true } = {}) {
  const el = typeof loc === "string" ? p.getByRole("button", { name: loc }).first() : loc.first();
  await el.waitFor({ state: "visible", timeout: 12000 });
  if (scroll) { const b = await el.boundingBox(), h = p.viewportSize().height; if (b.y < 30 || b.y + b.height > h - 80) await scrollTo(p, el, h * 0.4, 600); }
  const b = await el.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await moveTo(p, x, y, ms);
  await p.evaluate(([x, y]) => { const r = document.createElement("div"); r.className = "reel-ripple"; r.style.left = `${x}px`; r.style.top = `${y}px`; document.body.appendChild(r); setTimeout(() => r.remove(), 600); }, [x, y]);
  p.__clicks?.push(Date.now() / 1000);
  await p.mouse.click(x, y); await sleep(pause);
}
export async function write(p, loc, text, delay = 55) { await tap(p, loc, { pause: 120 }); await p.keyboard.type(text, { delay }); await sleep(250); }

/** Records what `fn` does on the page. Saves JPEG frames, their times, and when clicks happened. */
export async function record(p, name, fn, { tail = 500 } = {}) {
  const dir = path.join(CLIPS, name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const cdp = await p.context().newCDPSession(p), frames = []; p.__clicks = [];
  cdp.on("Page.screencastFrame", (f) => { const file = `${String(frames.length).padStart(4, "0")}.jpg`; fs.writeFileSync(path.join(dir, file), Buffer.from(f.data, "base64")); frames.push(f.metadata.timestamp); cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); });
  const v = p.viewportSize(), k = await p.evaluate(() => devicePixelRatio);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 93, maxWidth: v.width * k, maxHeight: v.height * k, everyNthFrame: 1 });
  await sleep(150);
  try { await fn(); await sleep(tail); }
  catch (e) { failures.push(`${name}: ${String(e.message).split("\n").slice(0, 3).join(" ")}`); }
  const end = Date.now() / 1000; await cdp.send("Page.stopScreencast"); await cdp.detach();
  if (!frames.length) return failures.push(`${name}: no frames`);
  const t0 = frames[0];
  fs.writeFileSync(path.join(dir, "clip.json"), JSON.stringify({ w: v.width * k, h: v.height * k, dur: +(end - t0).toFixed(3), t: frames.map((t) => +(t - t0).toFixed(3)), clicks: p.__clicks.map((t) => +(t - t0).toFixed(3)) }));
}
