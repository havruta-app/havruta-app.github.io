// Screen recordings for the v2 reels: the live version of the app, in demo mode. Older recipes that still fit are reused.
import { btn, course, go } from "../carousels/lib.mjs";
import { families as old } from "../reels-factory/clips.mjs";
import { page, record, scrollTo, sleep, tap, write } from "../reels-factory/lib.mjs";
import { ask, hideDemoNote, NOTION_FILE, notionZip } from "./shots.mjs";

const park = (p, x = 330, y = 420) => p.evaluate(([x, y]) => { const c = document.getElementById("reel-cursor"); if (c) { c.style.left = `${x}px`; c.style.top = `${y}px`; } }, [x, y]);
const at = async (p, t, off = 30) => { await scrollTo(p, t, off, 1); await sleep(250); };
const dlg = (p) => p.getByRole("dialog").last();

export const families = {
  home: old.home, grades: old.grades, share: old.share,
  async more(b) {
    const p = await page(b); await go(p, course(1, "?tab=grades")); await p.getByRole("button", { name: "85", exact: true }).click(); await at(p, p.getByLabel(/מבחן מגן/), 120); await park(p);
    await record(p, "magen", async () => { await sleep(300); await tap(p, p.getByLabel(/מבחן מגן/), { pause: 700 }); await write(p, p.locator("main input[placeholder='–'], main input[placeholder='-']").first(), "55", 120).catch(() => {}); await scrollTo(p, "כדי להגיע ל", 160, 800); await sleep(900); });
    await go(p, "#/calendar?view=agenda"); await at(p, "שבוע עמוס", 40); await park(p);
    await record(p, "agenda", async () => { await sleep(700); await scrollTo(p, p.locator("main h3").nth(2), 60, 1800); await sleep(900); });
    await go(p, "#/groups/demo-group-ds"); await hideDemoNote(p); await park(p);
    await record(p, "group", async () => { await sleep(700); await scrollTo(p, "נפגשים ביום חמישי", 200, 1200); await sleep(1200); });
    await go(p, "#/settings"); await p.getByText("מכשירים, ענן וגיבוי").first().click(); await sleep(700); await at(p, "בחרו איפה חברותא", 70); await park(p);
    await record(p, "cloud", async () => { await sleep(400); const { moveTo } = await import("../reels/lib.mjs"); for (const n of ["Google Drive", "OneDrive", "Dropbox"]) { const x = await p.locator("main").getByText(n, { exact: false }).first().boundingBox(); if (x) await moveTo(p, 200, x.y + 16, 450); await sleep(350); } await sleep(500); });
  },
  async files(b) {
    const p = await page(b); await go(p, course(1), 1500); const open = p.getByRole("button", { name: "הורד קבצי קורס (ZIP)" }); await at(p, open, 130); await park(p);
    await record(p, "bulk-open", async () => { await sleep(500); await tap(p, open, { pause: 1300 }); });
    await record(p, "bulk-pick", async () => { await sleep(300); await tap(p, dlg(p).getByRole("button", { name: /DOCX/ }), { pause: 500, scroll: false }); await tap(p, dlg(p).getByRole("checkbox").nth(1), { pause: 700, scroll: false }); await tap(p, dlg(p).getByRole("checkbox").nth(1), { pause: 500, scroll: false }); await tap(p, dlg(p).getByRole("button", { name: /DOCX/ }), { pause: 700, scroll: false }); });
    await record(p, "bulk-go", async () => { await sleep(200); await tap(p, dlg(p).getByRole("button", { name: "הורדה", exact: true }), { pause: 3200, scroll: false }); });
  },
  async campus(b) {
    const p = await page(b); await go(p, "#/campus", 2200); await park(p);
    const tab = (n) => p.getByRole("link", { name: n, exact: true });
    await record(p, "campus", async () => { await sleep(600); await scrollTo(p, tab("מפה"), 60, 900); await tap(p, tab("מפה"), { pause: 1100, scroll: false }); });
    const box = p.getByLabel("חיפוש בניין"); await at(p, box, 24); await park(p);
    await record(p, "map-search", async () => { await write(p, box, "טאוב", 170); await sleep(300); await tap(p, p.getByRole("list", { name: "בניינים שנמצאו" }).getByRole("button"), { pause: 400, scroll: false }); await scrollTo(p, p.locator("[data-map]"), 20, 600); await sleep(1600); });
    await record(p, "map-zoom", async () => { await sleep(300); const m = await p.locator("[data-map]").boundingBox(), cx = m.x + m.width / 2, cy = m.y + m.height / 2; for (let i = 0; i < 2; i++) { await p.mouse.move(cx, cy); await p.mouse.wheel(0, 160); await sleep(650); } await p.mouse.move(cx, cy); await p.mouse.down(); for (let i = 1; i <= 30; i++) { await p.mouse.move(cx + i * 3, cy + i * 2); await sleep(18); } await p.mouse.up(); await sleep(900); });
    await go(p, "#/campus?x=1"); await go(p, "#/campus", 1200); await p.getByLabel("שם או מספר קורס").fill("234218"); await p.getByRole("button", { name: /02340218/ }).first().click(); await sleep(1300); await at(p, p.locator("[data-histogram]"), 30); await park(p);
    await record(p, "histogram", async () => { await sleep(500); const s = p.locator("[data-histogram] select").first(); await tap(p, s, { pause: 150, scroll: false }); await p.keyboard.press("Escape"); await s.selectOption({ index: 1 }).catch(() => {}); await sleep(1700); });
    await at(p, p.locator("[data-cf-reviews]"), 24);
    await record(p, "reviews", async () => { await sleep(600); await scrollTo(p, p.locator("[data-cf-reviews] li").nth(1), 40, 1400); await sleep(900); });
  },
  async portal(b) {
    const p = await page(b); await go(p, "#/campus", 2200); await p.getByRole("link", { name: "מועדי הגשה", exact: true }).click(); await sleep(900);
    const w = p.locator('[data-portal="webwork"]'); await at(p, "חבר מערכות פנימיות", 30); await park(p);
    await record(p, "portal-on", async () => { await sleep(400); await tap(p, w.getByRole("switch"), { pause: 700 }); await tap(p, w.getByRole("button", { name: "קריאת המועדים" }), { pause: 1500 }); });
    await at(p, w, 60);
    await record(p, "portal-add", async () => { await sleep(400); await tap(p, w.getByRole("checkbox").nth(1), { pause: 500, scroll: false }).catch(() => {}); await tap(p, w.getByRole("checkbox").nth(1), { pause: 400, scroll: false }).catch(() => {}); await tap(p, w.getByRole("button", { name: /הוספת/ }), { pause: 1600, scroll: false }); });
    await go(p, "#/calendar?view=agenda"); await park(p); await at(p, "שבוע עמוס", 40);
    await record(p, "portal-cal", async () => { await sleep(300); await scrollTo(p, p.getByText(/WebWork 6/).first(), 200, 1500); await sleep(1500); });
  },
  async notion(b) {
    const p = await page(b); await go(p, course(1, "?tab=notes"), 1500); const imp = p.getByRole("button", { name: "ייבוא מ-Notion" }); await at(p, imp, 200); await park(p);
    await record(p, "notion-drop", async () => { await sleep(300); await tap(p, imp, { pause: 900 }); await p.getByTestId("notion-file").setInputFiles({ ...NOTION_FILE, buffer: notionZip() }); await sleep(1600); });
    await record(p, "notion-pick", async () => { await sleep(400); await tap(p, dlg(p).getByRole("checkbox").nth(1), { pause: 450, scroll: false }); await tap(p, dlg(p).getByRole("checkbox").nth(1), { pause: 450, scroll: false }); await tap(p, dlg(p).getByRole("button", { name: /ייבוא 2 דפים/ }), { pause: 1500, scroll: false }); });
    const done = p.getByTestId("notion-done"); await tap(p, done.getByRole("button", { name: "חילוץ כרטיסיות מהסיכום" }), { pause: 1000 });
    await record(p, "notion-cards", async () => { await sleep(500); await dlg(p).getByText("גורם איזון").first().scrollIntoViewIfNeeded(); await sleep(900); const add = dlg(p).getByRole("button", { name: /^הוספת/ }); await add.scrollIntoViewIfNeeded(); await sleep(300); await tap(p, add, { pause: 1100, scroll: false }); });
    await done.getByRole("button", { name: /3 עמודות/ }).click(); await sleep(1400); await at(p, p.locator("#cheat-sheet"), 20); await park(p);
await p.setViewportSize({ width: 940, height: 640 }); await sleep(900); await at(p, p.locator("#cheat-sheet"), 14);
    await record(p, "notion-sheet", async () => { await sleep(3200); });
    await p.setViewportSize({ width: 390, height: 470 }); await sleep(700);
    await btn(p, "חזרה לפתקים").click().catch(() => {}); await sleep(600); await p.getByRole("complementary").getByRole("button", { name: /עצי חיפוש/ }).last().click(); await sleep(500); await at(p, btn(p, /^תצוגה מקדימה$/), 120); await park(p);
    await record(p, "notion-note", async () => { await sleep(300); await tap(p, btn(p, /^תצוגה מקדימה$/), { pause: 700 }); await scrollTo(p, p.locator("details.md-toggle summary").first(), 260, 800); await tap(p, p.locator("details.md-toggle summary"), { pause: 1100, scroll: false }); });
  },
  async chat(b) {
    const p = await page(b); await go(p, course(1, "?tab=ai"), 2200); const c = p.locator("[data-chat]").last(), a = p.locator("[data-answer]").first(); await at(p, c.locator("textarea"), 330); await park(p);
    await record(p, "chat-ask", async () => { await write(p, c.locator("textarea"), "הסבר עצי AVL", 95); await sleep(400); await p.keyboard.press("Enter"); await sleep(900); });
    await go(p, "#/"); await go(p, course(1, "?tab=ai"), 1500); await btn(p, "שיחה חדשה").click().catch(() => {}); await sleep(400);
    await c.locator("textarea").fill("הסבר עצי AVL"); await at(p, c, 20);
    await record(p, "chat-answer", async () => { await c.locator("textarea").press("Enter"); await sleep(500); for (let i = 0; i < 16; i++) { await p.evaluate(() => { const e = document.querySelector("[data-answer]"); if (!e) return; let s = e.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; if (s) { const y = e.getBoundingClientRect().top - s.getBoundingClientRect().top; s.scrollTop += y - 10; } }); await sleep(200); } });
    await sleep(2500); const cite = a.locator("button bdi").first(); await at(p, cite, 200);
    await record(p, "chat-cite", async () => { await sleep(500); await tap(p, cite, { pause: 1900, scroll: false }); });
    await p.keyboard.press("Escape"); await sleep(500); const note = a.getByRole("button", { name: "למחברת", exact: true }); await at(p, c, 20); await note.scrollIntoViewIfNeeded(); await sleep(300);
    await record(p, "chat-note", async () => { await sleep(500); await tap(p, note, { pause: 1700, scroll: false }); });
    const cards = a.getByRole("button", { name: "כרטיסיות", exact: true }); await cards.scrollIntoViewIfNeeded(); await sleep(300);
    await record(p, "chat-cards", async () => { await sleep(300); await tap(p, cards, { pause: 2600, scroll: false }); });
  },
  // The computer: tabs and split view (new version only).
  async desktop(b) {
    const p = await page(b, { view: { width: 1100, height: 860 }, dsf: 1.5, wide: true }), nav = (h) => p.locator(`nav a[href="${h}"], aside a[href="${h}"]`).first(), side = (s) => p.locator(`[data-side="${s}"]`);
    const alt = async (h, key) => { const { moveTo } = await import("../reels/lib.mjs"), x = await nav(h).boundingBox(); await moveTo(p, x.x + x.width / 2, x.y + x.height / 2, 500); await nav(h).click({ modifiers: [key] }); };
    await p.addStyleTag({ content: "[data-reel] aside.h-dvh{display:flex!important}header.sticky.top-0{display:block!important}" }); await go(p, course(1, "?tab=ai"), 2000); await park(p, 500, 500);
    await record(p, "split-open", async () => { await sleep(400); await alt("#/notes", "Alt"); await sleep(1900); });
    await record(p, "split-notes", async () => { await sleep(300); const c = p.locator("[data-chat] textarea").last(); await write(p, c, "הסבר עצי AVL", 60); await p.keyboard.press("Enter"); await sleep(2300); });
    await record(p, "split-drag", async () => { await sleep(300); const { moveTo } = await import("../reels/lib.mjs"), x = await p.getByRole("separator").boundingBox(), X = x.x + x.width / 2; await moveTo(p, X, 430, 450); await p.mouse.down(); for (const to of [-190, 150, 0]) await moveTo(p, X + to, 430, 800); await p.mouse.up(); await sleep(500); });
    await go(p, "#/", 900); await p.evaluate(() => 0); await side("primary").click({ position: { x: 200, y: 12 } }).catch(() => {}); await go(p, "#/", 900);
    await record(p, "split-sync", async () => { await sleep(500); await tap(p, side("primary").locator('input[type="checkbox"]').first(), { pause: 1000, scroll: false }); await tap(p, side("primary").locator('input[type="checkbox"]').nth(1), { pause: 1100, scroll: false }); });
    await p.keyboard.press("Alt+\\"); await sleep(900);
    await record(p, "split-tabs", async () => { await sleep(300); for (const h of ["#/grades", "#/calendar", "#/courses"]) { await alt(h, "Control"); await sleep(450); } await tap(p, p.locator("[data-tabs] li").nth(1), { pause: 1100, scroll: false }); });
  },
  async notify(b) {
    const p = await page(b); await go(p, "#/settings#set-reminders", 1800); await p.getByText("במצב הדגמה לא נשלחות").evaluate((e) => { e.style.display = "none"; }).catch(() => {}); await at(p, "מה מתריע, ואיפה", 40); await park(p);
    await record(p, "notify", async () => { await sleep(700); await scrollTo(p, p.locator('[data-notify="watch"]'), 60, 1700); await sleep(600); await scrollTo(p, p.locator('[data-notify="phone"]'), 200, 900); await sleep(900); });
  },
  async landing(b) {
    const p = await page(b, { preset: null, view: { width: 390, height: 470 } }); await p.goto(process.env.CAROUSELS_URL); await sleep(3500); await park(p, 300, 380); await p.addStyleTag({ content: "header{display:none!important}" });
    await record(p, "land-hero", async () => { await sleep(1500); await p.evaluate(() => new Promise((r) => { const t0 = performance.now(), f = (n) => { const k = Math.min(1, (n - t0) / 1300); scrollTo(0, 120 * k * k * (3 - 2 * k)); k < 1 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); })); await sleep(1200); });
    await record(p, "land-spin", async () => { await sleep(300); const drag = async (x0, x1) => { await p.mouse.move(x0, 120); await p.mouse.down(); for (let i = 1; i <= 34; i++) { await p.mouse.move(x0 + ((x1 - x0) * i) / 34, 120 + Math.sin(i / 6) * 14); await sleep(20); } await p.mouse.up(); await sleep(350); }; await drag(300, 90); await drag(100, 320); await sleep(500); });
    for (let y = 300; y < 4000 && !(await p.locator("[data-country]").count()); y += 400) { await p.evaluate((y) => scrollTo(0, y), y); await sleep(500); }
    const m = p.locator("[data-country]").first(), show = () => m.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 10)); await show(); await sleep(1000); await show(); await sleep(1500);
    await record(p, "land-map", async () => { await sleep(300); await write(p, m.locator("input"), "חיפה", 150); await sleep(700); await scrollTo(p, m.locator("canvas"), 10, 700); await sleep(1300); });
    await m.locator("input").fill(""); await sleep(800); await scrollTo(p, m.locator("canvas"), 6, 1); await sleep(1200);
    await record(p, "land-pins", async () => { const x = await m.locator("canvas").boundingBox(), y = x.y + x.height * 0.45; await sleep(300); await p.mouse.move(110, y); await p.mouse.down(); for (let i = 1; i <= 60; i++) { await p.mouse.move(110 + i * 3.200, y); await sleep(20); } await p.mouse.up(); await sleep(1200); });
  },
  async night(b) { const p = await page(b); await p.addInitScript(() => localStorage.setItem("havruta.theme", "dark")); await p.reload(); await sleep(2500); await go(p, "#/"); await park(p); await record(p, "dash-dark", async () => { await sleep(500); await scrollTo(p, "הגשות ומשימות קרובות", 40, 1500).catch(() => {}); await sleep(1300); }); },
};
void ask;
