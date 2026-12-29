// Still screens for the v2 carousels, taken from the live version of the app in demo mode (HavrutaDemoDB, made-up data).
import { strToU8, zipSync } from "fflate";
import { btn, card, course, go, open, phone, sleep, step } from "../carousels/lib.mjs";

export const NOTION_FILE = { name: "Export.zip", mimeType: "application/zip" };
/** The archive Notion really gives: a zip inside a zip, with ids in the names. */
export const notionZip = () => { const A = "0123456789abcdef0123456789abcdef", B = "fedcba9876543210fedcba9876543210";
  return Buffer.from(zipSync({ "ExportBlock-1-Part-1.zip": zipSync({
    [`סיכום הרצאות ${A}.md`]: strToU8("# סיכום הרצאות\n\n## ערמות\n\nבניית ערמה עולה $O(n)$, והוצאת מינימום עולה $O(\\log n)$.\n\n## מיון\n\n- מיון מהיר: $O(n\\log n)$ בממוצע\n- מיון מנייה: $O(n+k)$\n"),
    [`סיכום הרצאות ${A}/עצי חיפוש ${B}.md`]: strToU8("# עצי חיפוש\n\nבעץ מאוזן הגובה הוא $h = O(\\log n)$.\n\n$$\nT(n) = 2T(n/2) + n\n$$\n\n<details>\n<summary>מה הגובה של עץ AVL?</summary>\n\n$O(\\log n)$\n\n</details>\n\n**עלה**: צומת בלי ילדים\n\n**גורם איזון**: הפרש הגבהים בין שני תתי-העצים\n"),
  }) })); };
export const openChat = async (p) => { await go(p, course(1, "?tab=ai"), 2200); return p.locator("[data-chat]").last(); };
export const ask = async (p, c, text = "הסבר עצי AVL") => { await c.locator("textarea").fill(text); await c.locator("textarea").press("Enter"); await p.locator("[data-answer]").first().waitFor({ timeout: 15000 }); await sleep(900); };
export const group = async (p) => { await go(p, "#/groups"); await btn(p, /קבוצה חדשה/).click(); await p.locator("form input").first().fill("חברותא למבחן במבני נתונים"); await sleep(300); await btn(p, /יצירת קבוצה/).click(); await sleep(1400); await hideDemoNote(p); };
/** A real group does not show this notice; it exists only because demo mode sends nothing out. */
export const hideDemoNote = (p) => p.evaluate(() => { for (const e of document.querySelectorAll("main *")) if (e.children.length <= 1 && /^מצב הדגמה/.test(e.textContent)) e.setAttribute("data-hide", "1"); });

export const families = {
  async grades(b) { const p = await open(b); await go(p, course(1, "?tab=grades"));
    await step("need", async () => { await p.getByRole("button", { name: "85", exact: true }).click(); await p.getByLabel(/מבחן מגן/).check(); await sleep(400); await card(p, "need", "איזה פריט הוא המבחן", { min: 0.8, maxH: 330 }); await card(p, "need-n", "כדי להגיע ל", { min: 0.6 }); await phone(p, "need-phone", "כמה צריך במבחן?", 90); });
    await step("table", async () => { const q = await open(b, { w: 412 }); await go(q, course(1, "?tab=grades")); await q.getByRole("button", { name: "85", exact: true }).click(); await q.getByLabel(/מבחן מגן/).check(); await q.getByText("טבלת רגישות").first().click(); await sleep(500); const d = q.locator("details").filter({ hasText: "טבלת רגישות" }).last(); await d.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 90)); await sleep(300); await d.screenshot({ path: `${(await import("../carousels/lib.mjs")).SHOTS}/need-table.png` }); });
    await step("whatif", async () => { await go(p, "#/grades"); await p.getByText("מה אם").first().click().catch(() => {}); await sleep(500); await p.locator("input[type=number]").last().fill("95"); await sleep(600); await card(p, "whatif", "אחרי", { min: 0.85, maxH: 560 }); });
    await step("gpa", () => card(p, "gpa", "ממוצע משוקלל", { min: 0.8, maxH: 330 })); },
  async campus(b) { const p = await open(b); await go(p, "#/campus", 2200);
    await step("course", async () => { await p.getByLabel("שם או מספר קורס").fill("234218"); await p.getByRole("button", { name: /02340218/ }).first().click(); await sleep(1300); await card(p, "histogram", "css:[data-histogram]"); await card(p, "reviews", "css:[data-cf-reviews]", { maxH: 480 }); });
    await step("map", async () => { await p.getByRole("link", { name: "מפה", exact: true }).click(); await sleep(1200); await p.getByLabel("חיפוש בניין").fill("טאוב"); await sleep(400); await p.getByRole("list", { name: "בניינים שנמצאו" }).getByRole("button").first().click(); await sleep(1200); await card(p, "map", "css:[data-map]", { up: 1, maxH: 470 }); await card(p, "map-only", "css:[data-map]"); await phone(p, "map-phone", "קריית הטכניון", 90); });
    await step("portal", async () => { await p.getByRole("link", { name: "מועדי הגשה", exact: true }).click(); await sleep(800); await card(p, "portal-off", "חבר מערכות פנימיות", { min: 0.8, maxH: 420 }); const w = p.locator('[data-portal="webwork"]'); await w.getByRole("switch").check(); await w.getByRole("button", { name: "קריאת המועדים" }).click(); await sleep(1200); await card(p, "portal", 'css:[data-portal="webwork"]'); await w.getByRole("button", { name: /הוספת/ }).click(); await sleep(900); await card(p, "portal-done", 'css:[data-portal="webwork"]'); });
    await step("portal in calendar", async () => { await go(p, "#/calendar?view=agenda"); await sleep(400); await phone(p, "portal-cal", "WebWork", 330); }); },
  async mapwide(b) { const p = await open(b, { w: 1240, h: 900, dsf: 2 }); await go(p, "#/campus", 2000); await p.getByRole("link", { name: "מפה", exact: true }).click(); await sleep(1500); await p.locator("[data-map]").first().screenshot({ path: `${(await import("../carousels/lib.mjs")).SHOTS}/map-wide.png` }); },
  async schedule(b) { const p = await open(b); await go(p, "#/schedule", 2600);
    await step("list", () => card(p, "sched-courses", "הקורסים שלי", { min: 0.85, maxH: 560 }));
    await step("exams", () => card(p, "sched-exams", "הוספת המועדים ליומן", { min: 0.85, maxH: 420 }));
    await step("insight", async () => { const a = p.locator("[data-about]"); await card(p, "sched-hist", "css:[data-about] [data-histogram]"); await card(p, "sched-reviews", "css:[data-about] [data-cf-reviews]", { maxH: 460 }); void a; });
    const d = await open(b, { w: 1240, h: 900, dsf: 2 }); await go(d, "#/schedule", 2600); await step("grid", () => card(d, "sched-grid", "לחיצה על שיעור נועלת", { min: 0.4 })); },
  async files(b) { const p = await open(b); await go(p, course(1), 1500);
    await step("button", async () => { await phone(p, "files-phone", "הורד קבצי קורס", 170); });
    await step("dialog", async () => { await p.getByRole("button", { name: "הורד קבצי קורס (ZIP)" }).click(); await sleep(900); await card(p, "bulk", "css:[role=dialog] > div, [role=dialog]", { maxH: 640 }); await p.getByRole("dialog").getByRole("button", { name: "הורדה", exact: true }).click(); await sleep(2600); await card(p, "bulk-done", "css:[role=dialog] > div, [role=dialog]"); }); },
  async notion(b) { const p = await open(b); await go(p, course(1, "?tab=notes"), 1500);
    await step("import", async () => { await p.getByRole("button", { name: "ייבוא מ-Notion" }).click(); await sleep(700); await card(p, "notion-drop", "css:[role=dialog] > div, [role=dialog]"); await p.getByTestId("notion-file").setInputFiles({ ...NOTION_FILE, buffer: notionZip() }); await sleep(900); await card(p, "notion-pick", "css:[role=dialog] > div, [role=dialog]", { maxH: 640 }); await p.getByRole("dialog").getByRole("button", { name: /ייבוא 2 דפים/ }).click(); await sleep(900); await card(p, "notion-done", "css:[data-testid=notion-done]"); });
    await step("cards", async () => { await p.getByTestId("notion-done").getByRole("button", { name: "חילוץ כרטיסיות מהסיכום" }).click(); await sleep(900); await card(p, "notion-cards", "css:[role=dialog] > div, [role=dialog]", { maxH: 640 }); await p.getByRole("dialog").getByRole("button", { name: /^הוספת/ }).click(); await sleep(900); await p.getByTestId("notion-done").getByRole("button", { name: /3 עמודות/ }).click(); await sleep(1400); await card(p, "notion-sheet", "css:#cheat-sheet", { maxH: 620 }); await btn(p, "חזרה לפתקים").click(); await sleep(500); });
    await step("note", async () => { await p.getByRole("complementary").locator("[data-note]", { hasText: "עצי חיפוש" }).last().click(); await sleep(400); await btn(p, /^קריאה$/).click(); await sleep(900); await phone(p, "notion-note", "בעץ מאוזן", 130); });
    await step("export", async () => { await go(p, "#/"); await go(p, "#/grades"); await p.getByRole("button", { name: "ייצוא ל-Notion (CSV)" }).click(); await sleep(800); await card(p, "notion-export", "css:[role=dialog] > div, [role=dialog]", { maxH: 640 }); }); },
  async chat(b) { const p = await open(b);
    await step("chat", async () => { const c = await openChat(p); await ask(p, c); await p.evaluate(() => { const e = document.querySelector("[data-answer]"); let s = e.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; if (s) s.scrollTop = 0; }); await phone(p, "chat-phone", "הסבר עצי AVL", 90); await c.locator("[data-answer] button bdi").first().click(); await sleep(1200); await p.screenshot({ path: `${(await import("../carousels/lib.mjs")).SHOTS}/chat-cite.png` }); await p.keyboard.press("Escape"); await sleep(400);
      await p.locator("[data-answer]").getByRole("button", { name: "כרטיסיות", exact: true }).click(); await sleep(2500); await card(p, "chat-cards", "css:[role=dialog] > div, [role=dialog]", { maxH: 620 }); }); },
  async rooms(b) { const p = await open(b), tab = (n) => p.getByRole("tab", { name: n });
    await go(p, "#/groups/demo-group-ds", 1500); await hideDemoNote(p); await step("group", () => phone(p, "group-phone"));
    await step("tasks", async () => { await tab("משימות").click(); await sleep(500); await p.locator("[data-col=todo]").getByRole("button", { name: "העברה אל בכתיבה" }).first().click(); await sleep(500); await hideDemoNote(p); await phone(p, "group-tasks", "בכתיבה", 130); });
    await step("room", async () => { await tab("חדר חי").click(); await sleep(1500); await hideDemoNote(p); await phone(p, "room-phone"); });
    const d = await open(b, { w: 900, h: 900, dsf: 2 });
    await step("board", async () => { await d.addInitScript(() => { window.cancelAnimationFrame = () => {}; }); await d.reload(); await sleep(2500); await go(d, "#/groups/demo-group-ds", 1500); await d.getByRole("tab", { name: "לוח משותף" }).click(); await d.getByRole("button", { name: "פתיחת הלוח" }).click(); await sleep(1300);
      const c = d.locator("[data-board] canvas").first(), m = await c.boundingBox(), X = (x) => m.x + m.width * x, Y = (y) => m.y + m.height * y; await d.getByRole("button", { name: "עט", exact: true }).first().click().catch(() => {});
      const line = async (pts) => { await d.mouse.move(X(pts[0][0]), Y(pts[0][1])); await d.mouse.down(); for (const [x, y] of pts.slice(1)) await d.mouse.move(X(x), Y(y), { steps: 5 }); await d.mouse.up(); await sleep(120); };
      const ring = (x, y, r) => line(Array.from({ length: 20 }, (_, i) => [x + r * Math.cos(i / 3), y + r * (m.width / m.height) * Math.sin(i / 3)]));
      for (const [x, y] of [[0.5, 0.3], [0.32, 0.52], [0.68, 0.52], [0.22, 0.74], [0.42, 0.74]]) await ring(x, y, 0.05);
      for (const l of [[[0.46, 0.34], [0.36, 0.47]], [[0.54, 0.34], [0.64, 0.47]], [[0.3, 0.57], [0.24, 0.68]], [[0.35, 0.57], [0.4, 0.68]]]) await line(l);
      await sleep(500); await d.screenshot({ path: `${(await import("../carousels/lib.mjs")).SHOTS}/board.png` }); }); },
  async miluim(b) { const p = await open(b); await go(p, "#/miluim");
    await step("top", () => card(p, "mil-dates", "תקופות שירות", { min: 0.85, maxH: 420 }));
    await step("lessons", () => card(p, "mil-lessons", "שיעורים שפספסת", { min: 0.85, maxH: 520 }));
    await step("tasks", () => card(p, "mil-tasks", "מטלות שהושפעו", { min: 0.85, maxH: 520 }));
    await step("mail", () => card(p, "mil-mail", "פנייה לסגל", { min: 0.85, maxH: 560 }));
    await step("planner", async () => { await go(p, "#/calendar?view=planner"); await btn(p, /הצעת תכנית/).click(); await sleep(900); await card(p, "plan-days", "ימים בלי לימוד", { min: 0.85, from: "ימים בלי לימוד", maxH: 170 }); await card(p, "plan", "תצוגה מקדימה", { min: 0.7, maxH: 560 }); });
    await step("agenda", async () => { await go(p, "#/calendar?view=agenda"); await phone(p, "agenda-phone", "שבוע עמוס", 90); }); },
  async news(b) { const S = (await import("../carousels/lib.mjs")).SHOTS, side = (p, s) => p.locator(`[data-side="${s}"]`);
    const p = await open(b, { w: 1100, h: 900, dsf: 2 }), alt = (h) => p.locator(`nav a[href="${h}"], aside a[href="${h}"]`).first().click({ modifiers: ["Alt"] });
    await step("split", async () => { const c = await openChat(p); await ask(p, c); await alt("#/notes"); await sleep(1800); await p.screenshot({ path: `${S}/split.png` }); });
    await step("split sync", async () => { await go(p, "#/", 1000); await side(p, "primary").click({ position: { x: 200, y: 12 } }); await go(p, "#/", 1200); await side(p, "primary").locator('input[type="checkbox"]').first().click(); await sleep(900); await p.screenshot({ path: `${S}/split-sync.png` }); });
    const m = await open(b); await step("notify", async () => { await go(m, "#/settings#set-reminders", 1800); await m.getByText("במצב הדגמה לא נשלחות").evaluate((e) => { e.style.display = "none"; }); await phone(m, "notify-phone", "מה מתריע, ואיפה", 90); }); },
  async cloud(b) { const p = await open(b); await go(p, "#/settings"); await step("cloud", async () => { await p.getByText("מכשירים, ענן וגיבוי").first().click(); await sleep(700); await card(p, "cloud", "Google Drive", { up: 1, maxH: 560 }); await phone(p, "cloud-phone", "בחרו איפה חברותא", 110); });
    const v = await open(b, { preset: null }); await v.goto(process.env.CAROUSELS_URL); await sleep(2200); await step("vault", async () => { await btn(v, /מתחילים בחינם|חברו את ה-Moodle/).click(); await sleep(900); const i = v.locator("input[type=password]"); await i.nth(0).fill("Demo-2026-pass"); await i.nth(1).fill("Demo-2026-pass"); await sleep(500); await phone(v, "vault-phone", "בוחרים קוד אישי", 110); }); },
};
