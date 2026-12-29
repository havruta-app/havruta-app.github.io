// What to record. Each family runs in its own demo page; every clip is one beat of a reel.
import { btn, course, go } from "../carousels/lib.mjs";
import { day, guestLink, seed } from "../carousels/shots.mjs";
import { BASE, page, record, scrollTo, sleep, tap, visit, write } from "./lib.mjs";

const top = (p) => p.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
/** Park the drawn cursor out of the way. */
const park = (p, x = 330, y = 420) => p.evaluate(([x, y]) => { const c = document.getElementById("reel-cursor"); if (c) { c.style.left = `${x}px`; c.style.top = `${y}px`; } }, [x, y]);
const at = async (p, text, off = 30) => { await scrollTo(p, text, off, 1); await sleep(250); };
const hideNote = (p) => p.evaluate(() => { for (const e of document.querySelectorAll("main *")) if (e.children.length <= 1 && /^מצב הדגמה|^מצב הדגמה: /.test(e.textContent)) e.style.display = "none"; });

export const families = {
  async home(b) {
    const p = await page(b); await park(p);
    await record(p, "dash", async () => { await sleep(700); await scrollTo(p, "הגשות ומשימות קרובות", 20, 1500); await sleep(700); });
    await top(p); await btn(p, /^עוד \d+ שינויים/).click(); await at(p, "מה השתנה מאז", 24);
    await record(p, "diff", async () => { await sleep(900); await scrollTo(p, p.getByText("התפרסם ציון").first(), 260, 1300); await sleep(900); });
    await go(p, "#/connect"); await p.locator("main select").first().selectOption({ label: "הטכניון" }); await sleep(500); await at(p, "התחברות בלי תוסף", 30);
    await record(p, "connect", async () => { await sleep(500); await scrollTo(p, p.locator("main ol, main li").first(), 60, 1500).catch(() => scrollTo(p, "מדביקים", 150, 1500)); await sleep(1200); });
  },
  async miluim(b) {
    const p = await page(b); await go(p, "#/miluim"); await park(p);
    await p.getByRole("button", { name: "מחיקת התקופה" }).first().click(); await sleep(400); await at(p, p.locator("main input[type=date]").first(), 130);
    await record(p, "mil-add", async () => { const d = p.locator("main input[type=date]"); await sleep(200); await tap(p, d.nth(0), { pause: 150 }); await d.nth(0).fill(day(-9)); await sleep(350); await tap(p, d.nth(1), { pause: 150 }); await d.nth(1).fill(day(-3)); await sleep(350); await tap(p, btn(p, /הוספת תקופה/), { pause: 1300 }); });
    await top(p);
    await record(p, "mil-top", async () => { await sleep(700); await scrollTo(p, "שיעורים שפספסת", 330, 1500); await sleep(500); });
    await at(p, "שיעורים שפספסת", 24);
    await record(p, "mil-lessons", async () => { await sleep(700); await scrollTo(p, p.getByText("להשלמה").nth(3), 300, 1700); await tap(p, p.getByRole("button", { name: /להשלמה/ }).nth(2)); await sleep(500); });
    await at(p, "מטלות שהושפעו", 24);
    await record(p, "mil-bulk", async () => { await sleep(500); await tap(p, btn(p, "דחיית כל המועדים אצלי"), { pause: 900 }); await scrollTo(p, "מטלות שהושפעו", 40, 700); await sleep(1300); });
    await at(p, "סמנו קורס כדי לראות", 110);
    await record(p, "mil-binary", async () => { await sleep(400); await tap(p, p.locator("main div:has(> [data-binary]) label input, main [class*=rounded]:has(> [data-binary]) label input"), { pause: 1700 }); });
    await p.getByLabel("תוכן המייל").evaluate((e) => { e.style.height = "330px"; }); await at(p, p.getByLabel("תוכן המייל"), 90);
    await record(p, "mil-mail", async () => { await sleep(600); await p.getByLabel("תוכן המייל").evaluate((e) => new Promise((r) => { const t0 = performance.now(); const f = (n) => { const k = Math.min(1, (n - t0) / 2200); e.scrollTop = (e.scrollHeight - e.clientHeight) * k; k < 1 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); })); await sleep(700); });
  },
  async grades(b) {
    const p = await page(b); await go(p, course(1, "?tab=grades")); await at(p, "כמה צריך במבחן?", 24); await park(p);
    await record(p, "need", async () => { await sleep(300); await tap(p, p.getByRole("button", { name: "85", exact: true }), { pause: 700 }); await tap(p, p.getByLabel(/מבחן מגן/), { pause: 500 }); await scrollTo(p, "כדי להגיע ל", 150, 900); await sleep(1100); });
    await at(p, "אם אקבל במבחן", 250).catch(() => {});
    await record(p, "need-slide", async () => { const s = p.getByRole("slider").first(); const r = await s.boundingBox(); await tap(p, s, { pause: 200 }); await p.mouse.move(r.x + r.width * 0.5, r.y + r.height / 2); await p.mouse.down(); for (let i = 0; i <= 40; i++) { const x = r.x + r.width * (0.5 - 0.38 * Math.sin(i / 40 * Math.PI / 2 * 1.0)); await p.mouse.move(x, r.y + r.height / 2); await p.evaluate(([x, y]) => { const c = document.getElementById("reel-cursor"); c.style.left = `${x}px`; c.style.top = `${y}px`; }, [x, r.y + r.height / 2]); await sleep(45); } await p.mouse.up(); await sleep(700); });
    await go(p, course(4, "?tab=grades")); await at(p, "חובת הגשה והשמטת ציונים", 30); await park(p);
    await record(p, "quota", async () => { await sleep(300); await tap(p, btn(p, /חובת הגשה והשמטת ציונים/), { pause: 1100 }); await scrollTo(p, p.getByText("הושמט").first(), 230, 1200); await sleep(1100); });
    await go(p, "#/grades"); await park(p);
    await record(p, "gpa", async () => { await sleep(600); await scrollTo(p, "ממוצע משוקלל", 60, 1200); await sleep(900); });
    await p.getByText("מה אם").first().scrollIntoViewIfNeeded(); await p.getByText("מה אם").first().click().catch(() => {}); await sleep(600);
    const last = p.locator("input[type=number]").last(); await at(p, last, 260);
    await record(p, "whatif", async () => { await sleep(300); await write(p, last, "95", 260); await sleep(300); await scrollTo(p, p.getByText("אחרי").last(), 280, 700); await sleep(1500); });
    await top(p); await sleep(300);
    await record(p, "hide-grades", async () => { await sleep(500); await tap(p, btn(p, /הסתרת ציונים/), { pause: 700 }); await scrollTo(p, "ממוצע משוקלל", 90, 900); await sleep(900); });
  },
  async planner(b) {
    const p = await page(b); await go(p, "#/calendar?view=planner"); await at(p, "ימים בלי לימוד", 90); await park(p);
    await record(p, "plan-make", async () => { await sleep(300); await tap(p, btn(p, /הצעת תכנית/), { pause: 700 }); await scrollTo(p, "תצוגה מקדימה", 24, 900); await sleep(1400); });
    await record(p, "plan-move", async () => { await sleep(300); await tap(p, p.getByRole("button", { name: /יום קדימה|מאוחר|אחר כך|לדחות/ }).nth(1), { pause: 1100 }).catch(() => tap(p, p.getByText("+1", { exact: true }).nth(1), { pause: 1100 })); await sleep(500); });
    await at(p, "ימים בלי לימוד", 60);
    await record(p, "plan-days", async () => { const g = p.getByText("ימים בלי לימוד").locator("xpath=..").getByRole("button"); await sleep(400); const n = await g.count(); if (n) { await tap(p, g.nth(Math.max(0, n - 3)), { pause: 700 }); await tap(p, g.nth(Math.max(0, n - 3)), { pause: 900 }); } });
    await go(p, "#/calendar?view=agenda"); await at(p, "שבוע עמוס", 60); await park(p);
    await record(p, "agenda", async () => { await sleep(1300); await scrollTo(p, p.locator("main h3").nth(1), 200, 1200); await sleep(800); });
    const w = await page(b, { wide: true, view: { width: 780, height: 940 }, dsf: 2, sharp: true }); await go(w, "#/calendar"); await w.getByRole("tab", { name: "חודש" }).click(); await sleep(700);
    const chip = w.locator("main [draggable=true]", { hasText: "פרויקט במערכות" }).first(); await scrollTo(w, chip, 330, 1); await sleep(300);
    await record(w, "drag", async () => { const { moveTo } = await import("../reels/lib.mjs"); const f = await chip.boundingBox(), cell = await chip.evaluate((e) => { const c = e.closest(".min-h-24").getBoundingClientRect(); return c.width; });
      const x0 = f.x + f.width / 2, y0 = f.y + f.height / 2, x1 = x0 + (x0 > 390 ? -2 : 2) * (cell + 4); await moveTo(w, x0, y0, 500); await w.mouse.down();
      await w.evaluate((t) => { const g = document.createElement("div"); g.id = "reel-ghost"; g.textContent = t; g.style.cssText = "position:fixed;z-index:2147483000;background:#fff;border:1.5px solid #3e63ad;border-radius:8px;padding:4px 10px;font-size:14px;font-weight:600;box-shadow:0 10px 24px rgba(10,20,40,.28);pointer-events:none;transform:translate(-50%,-130%)"; document.body.append(g); }, "🧾 פרויקט במערכות");
      for (let i = 0; i <= 45; i++) { const k = i / 45, q = k * k * (3 - 2 * k), x = x0 + (x1 - x0) * q, y = y0 - Math.sin(k * Math.PI) * 26; await w.mouse.move(x, y); await w.evaluate(([x, y]) => { for (const id of ["reel-cursor", "reel-ghost"]) { const e = document.getElementById(id); e.style.left = `${x}px`; e.style.top = `${y}px`; } }, [x, y]); await sleep(16); }
      await sleep(250); await w.mouse.up(); await w.evaluate(() => document.getElementById("reel-ghost").remove()); await sleep(1500); });
    await go(p, "#/focus"); await park(p); await sleep(400);
    await record(p, "focus", async () => { await sleep(300); await tap(p, btn(p, /התחלה/), { pause: 300 }); await scrollTo(p, p.locator("main svg circle").first(), 40, 700); await sleep(2600); });
    await go(p, "#/calendar"); await tap(p, btn(p, /בטלפון וב-Google/)); await sleep(500); await park(p);
    await record(p, "gcal", async () => { await sleep(1000); await scrollTo(p, p.getByRole("dialog").getByText(/ics|לוח שנה|קישור/).first(), 80, 1200).catch(() => {}); await sleep(1200); });
  },
  async notes(b) {
    const p = await page(b); await seed(p); await go(p, course(1, "?tab=notes&view=syllabus&scan=1")); await sleep(1000);
    if (!(await p.getByText("או הדביקו את הטקסט של הסילבוס").count())) await btn(p, /סרוק סילבוס/).click(); await sleep(400); await park(p);
    const box = p.getByRole("textbox", { name: "או הדביקו את הטקסט של הסילבוס" });
    await record(p, "syl-paste", async () => { await sleep(300); await tap(p, p.getByText("או הדביקו את הטקסט של הסילבוס"), { pause: 500 }); await tap(p, box, { pause: 200 }); await box.fill("מבחן סופי 70%\nתרגילי בית 30% (מגן)\nיש להגיש 9 מתוך 11 תרגילים\nמועד א׳: 12.2.2027\nשבוע 1: ערימות בינומיות\nשבוע 2: עצי AVL\nשבוע 3: טבלאות ערבול"); await sleep(900); await tap(p, btn(p, "סריקת הטקסט"), { pause: 900 }); });
    await record(p, "syl-found", async () => { await sleep(500); await scrollTo(p, p.getByRole("dialog").getByText("מבחנים").last(), 190, 2000).catch(() => {}); await sleep(900); });
    await record(p, "syl-approve", async () => { await scrollTo(p, p.getByRole("dialog").getByText(/נושאים/).last(), 60, 900).catch(() => {}); await tap(p, p.getByRole("dialog").getByRole("button", { name: /שמירה|אישור|הוספה/ }).last(), { pause: 1200 }); });
    await go(p, "#/"); await go(p, course(1, "?tab=notes")); await p.locator("[data-note]", { hasText: "עצי AVL" }).first().click(); await sleep(400); await at(p, p.locator("main [data-rich]").last(), 80); await park(p);
    await record(p, "note", async () => { const t = p.locator("main [data-rich]").last(); await tap(p, t, { pause: 100 }); await p.keyboard.press("Control+End"); await p.keyboard.type("\n\nסיבוב כפול: $O(1)$", { delay: 60 }); await sleep(300); await tap(p, btn(p, /^קריאה$/), { pause: 700 }); await sleep(1300); });
    await go(p, "#/"); await go(p, course(1, "?tab=study")); await sleep(400); await p.getByRole("tab", { name: "כרטיסיות" }).click(); await sleep(400); await at(p, "המבחן מחר", 120); await park(p);
    await record(p, "cram-start", async () => { await sleep(400); await tap(p, btn(p, /^התחלה/), { pause: 250 }); await scrollTo(p, "נשארו", 40, 500); await sleep(900); });
    await at(p, "נשארו", 40);
    await record(p, "cram", async () => { for (const [i, x] of [/ידעתי/, /עוד פעם/, /ידעתי/].entries()) { await tap(p, btn(p, /לחיצה להצגת התשובה|הפיכת הכרטיסייה/), { pause: i ? 750 : 950, ms: 350, scroll: false }); await tap(p, btn(p, x), { pause: 450, ms: 350, scroll: false }); } }, { tail: 700 });
    await record(p, "cram-end", async () => { for (let i = 0; i < 9 && await p.getByText(/^נשארו/).count(); i++) { await tap(p, btn(p, /לחיצה להצגת התשובה|הפיכת הכרטיסייה/), { pause: 260, ms: 180, scroll: false }); await tap(p, btn(p, /ידעתי/), { pause: 260, ms: 180, scroll: false }); } await sleep(1200); });
    await go(p, course(1, "?tab=examhub")); await park(p); await at(p, "כמה זמן נשאר", 40).catch(() => {});
    await record(p, "examhub", async () => { await sleep(900); await p.evaluate(() => new Promise((r) => { const y = scrollY, t0 = performance.now(); const f = (n) => { const k = Math.min(1, (n - t0) / 2600); window.scrollTo(0, y + 520 * k * k * (3 - 2 * k)); k < 1 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); })); await sleep(700); });
  },
  async sheet(b) {
    const p = await page(b, { wide: true, view: { width: 820, height: 988 }, dsf: 1.5 }); await seed(p); await go(p, course(1, "?tab=notes")); await park(p, 600, 900);
    await record(p, "sheet-open", async () => { await sleep(300); await tap(p, btn(p, /דף נוסחאות/), { pause: 900 }); await sleep(900); });
    await at(p, p.locator("main button[aria-pressed]", { hasText: /^3$/ }), 60);
    await record(p, "sheet-cols", async () => { await sleep(300); for (const n of ["2", "3", "4"]) await tap(p, p.locator("main button[aria-pressed]", { hasText: new RegExp(`^${n}$`) }), { pause: 950 }); });
  },
  async share(b) {
    const p = await page(b); await seed(p); await go(p, course(1, "?tab=study")); await sleep(400); await p.getByRole("tab", { name: "כרטיסיות" }).click(); await sleep(400); await at(p, p.getByRole("button", { name: /שיתוף/ }), 240); await park(p);
    await record(p, "share", async () => { await sleep(300); await tap(p, btn(p, /שיתוף/), { pause: 1500 }); });
    await record(p, "share-msg", async () => { const d = p.getByRole("dialog"); await sleep(500); await tap(p, d.getByRole("button", { name: /העתקת הקישור/ }), { pause: 1100 }).catch(() => sleep(1200)); });
    await guestLink(p);
    const link = await p.evaluate(async () => { const { encodeItem } = await import("/src/share/codec.ts");
      const qs = [{ q: "מה הסיבוכיות של בניית ערמה מ-n איברים?", options: ["O(log n)", "O(n)", "O(n log n)", "O(n²)"], answer: 1, explain: "בנייה מלמטה למעלה עולה O(n) בלבד" }, { q: "איזה מיון לא מבוסס על השוואות?", options: ["מיון מהיר", "מיון מיזוג", "מיון מנייה", "מיון ערמה"], answer: 2, explain: "מיון מנייה סופר מופעים" }];
      return "#/s/u/" + await encodeItem({ v: 1, t: "quiz", title: "קוויז: מבני נתונים", course: "מבני נתונים 1", qs }); });
    // A brand-new, empty browser: no account, no vault, no Moodle.
    const g = await page(b, { preset: null }); await visit(g, `${BASE}/${link}`); await park(g);
    await record(g, "guest-open", async () => { await sleep(500); await tap(g, g.getByText("O(n)", { exact: true }), { pause: 1500 }); });
    await record(g, "guest-done", async () => { await tap(g, btn(g, /הבאה/), { pause: 200 }); await scrollTo(g, g.getByText("איזה מיון לא"), 90, 350); await sleep(250); await tap(g, g.getByText("מיון מנייה"), { pause: 700 }); await tap(g, btn(g, /סיום/), { pause: 200 }); await g.evaluate(() => scrollTo({ top: 0, behavior: "smooth" })); await sleep(1500); });
    await record(g, "guest-challenge", async () => { const a = g.getByText(/אתגרו חברים/).first(); await scrollTo(g, a, 260, 600); const x = await a.boundingBox().catch(() => null); if (x) { const { moveTo } = await import("../reels/lib.mjs"); await moveTo(g, x.x + x.width / 2, x.y + x.height / 2, 700); } await sleep(1300); });
  },
  async ai(b) {
    const p = await page(b); await seed(p);
    const text = "כשהבן השמאלי **כבד מימין** (או להפך), סיבוב אחד לא מאזן את העץ [1].\n\nלכן מסובבים פעמיים:\n1. סיבוב שמאלה על הבן\n2. סיבוב ימינה על הצומת [1]\n\n**דוגמה:** הכנסת 10, 30, 20 לעץ ריק [2].";
    // The provider is mocked inside the page, piece by piece, so the answer streams. No request leaves this machine.
    await p.evaluate(async (text) => {
      const real = window.fetch; window.fetch = async (u, o) => { const url = String(u?.url ?? u); if (!url.startsWith("https://api.anthropic.com")) return real(u, o);
        if (url.includes("count_tokens")) return Response.json({ input_tokens: 1450 });
        const body = JSON.parse(o?.body ?? await u.text()), usage = { input_tokens: 1450, output_tokens: 160, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, e = new TextEncoder(), ev = (type, d) => e.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
        return new Response(new ReadableStream({ async start(c) { c.enqueue(ev("message_start", { message: { id: "msg_demo", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } })); c.enqueue(ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }));
          for (const x of text.match(/[\s\S]{1,7}/g)) { c.enqueue(ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: x } })); await new Promise((r) => setTimeout(r, 75)); }
          c.enqueue(ev("content_block_stop", { index: 0 })); c.enqueue(ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage })); c.enqueue(ev("message_stop", {})); c.close(); } }), { headers: { "content-type": "text/event-stream" } }); };
      const { vault } = await import("/src/crypto/vault.ts"); await vault.set("llm:anthropic", "sk-demo-not-real");
    }, text);
    await go(p, course(1, "?tab=study")); await sleep(500); await p.getByRole("tab", { name: "שאלה על החומר" }).click().catch(() => {}); await at(p, p.getByPlaceholder(/מה תרצו לדעת/), 110); await park(p);
    await record(p, "ai-ask", async () => { await write(p, p.getByPlaceholder(/מה תרצו לדעת/), "מתי עושים סיבוב כפול ב-AVL?", 60); await tap(p, btn(p, /חיפוש בחומר/), { pause: 900 }); });
    await record(p, "ai-hits", async () => { await scrollTo(p, "קטעים רלוונטיים", 60, 600).catch(() => {}); await sleep(1100); const x = await btn(p, /תשובה מה-AI/).boundingBox(); const { moveTo } = await import("../reels/lib.mjs"); await moveTo(p, x.x + x.width / 2, x.y + x.height / 2, 700); await sleep(900); });
    await record(p, "ai-answer", async () => { await tap(p, btn(p, /תשובה מה-AI/), { pause: 700 }); await scrollTo(p, "כשהבן השמאלי", 60, 600).catch(() => {}); await sleep(2600); });
    await record(p, "ai-cite", async () => { await sleep(300); await tap(p, p.locator("main").getByRole("button", { name: /מקור|עמ׳|\[1\]/ }), { pause: 1700 }); });
    await p.keyboard.press("Escape"); await go(p, course(1, "?tab=materials")); await btn(p, "מבחנים ופתרונות").click(); await btn(p, /^מצב לימוד מפוצל/).click(); await p.locator(".pdfText span").nth(1).waitFor({ state: "attached" }); await sleep(900); await park(p, 300, 400);
    await record(p, "split", async () => { await sleep(500); await p.evaluate(() => { const el = document.querySelectorAll(".pdfText span")[1], r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }); await sleep(900); await tap(p, btn(p, /הפוך לכרטיסייה/), { pause: 1800, scroll: false }); });
  },
  async recordings(b) {
    const p = await page(b); await go(p, "#/recordings"); await park(p);
    await record(p, "recs", async () => { await sleep(600); await scrollTo(p, p.getByText("הקלטות ההרצאות").first(), 170, 1300); await sleep(900); });
    await go(p, course(1, "?tab=recordings")); await btn(p, /^פרקים וזמנים:/).click(); await sleep(400); await at(p, p.getByLabel("זמן בהקלטה"), 300); await park(p);
    await record(p, "chapter", async () => { await write(p, p.getByLabel("זמן בהקלטה"), "0:48:10", 45); await write(p, p.getByLabel("שם הפרק"), "סיבוב כפול ב-AVL", 45); await tap(p, btn(p, /^\s*הוספה$/), { pause: 700 }); await scrollTo(p, "סיבוב כפול ב-AVL", 200, 500); await sleep(900); });
    await p.keyboard.press("Escape"); await go(p, "#/"); await park(p);
    await record(p, "palette", async () => { await p.keyboard.press("Control+k"); await sleep(600); await p.getByRole("dialog").locator("input").first().focus(); await p.keyboard.type("מבני", { delay: 230 }); await sleep(1500); });
    await record(p, "theme", async () => { await p.keyboard.press("Control+a"); await p.keyboard.type("כהה", { delay: 170 }); await sleep(700); await tap(p, p.getByRole("dialog").getByRole("option").first(), { pause: 1600 }); });
  },
  async rooms(b) {
    const mk = async (p) => { await go(p, "#/groups"); await btn(p, /קבוצה חדשה/).click(); await p.locator("form input").first().fill("חברותא למבחן במבני נתונים"); await p.locator("form select").selectOption({ label: "מבני נתונים 1" }); await btn(p, /יצירת קבוצה/).click(); await sleep(1300); await hideNote(p); };
    const p = await page(b); await mk(p); await park(p);
    await record(p, "group", async () => { await sleep(900); await scrollTo(p, "חדר לימוד חי", 160, 900); await sleep(700); });
    await record(p, "room-enter", async () => { await sleep(200); await tap(p, btn(p, /^כניסה לחדר$/), { pause: 1400 }); await sleep(700); });
    await at(p, btn(p, /^\s*התחלה/), 260);
    await record(p, "room-timer", async () => { await sleep(300); await tap(p, btn(p, /^\s*התחלה/), { pause: 300 }); await sleep(2700); });
    await tap(p, p.getByRole("tab", { name: /לוח/ })); await at(p, "לוח הכנה למבחן", 70).catch(() => {}); await park(p);
    for (const x of ["לפתור את מבחן 2025", "לסכם ערמות"]) { await p.getByPlaceholder(/שחזור 2025|למשל/).first().fill(x); await btn(p, /^\s*הוספה$/).click(); await sleep(300); }
    await record(p, "tasks", async () => { await write(p, p.getByPlaceholder(/שחזור 2025|למשל/), "לכתוב דף נוסחאות", 45); await tap(p, btn(p, /^\s*הוספה$/), { pause: 500 }); await tap(p, p.getByRole("button", { name: /בכתיבה/ }), { pause: 900 }); await tap(p, p.getByRole("button", { name: /^לבדיקה/ }), { pause: 700 }); await tap(p, p.getByRole("button", { name: /^מוכן/ }), { pause: 1100 }); });
    const w = await page(b, { wide: true, view: { width: 780, height: 940 }, dsf: 1.5 }); await mk(w); await btn(w, /^כניסה לחדר$/).click(); await sleep(1300); await w.locator("summary", { hasText: "לוח משותף" }).click(); await sleep(1300);
    const c = w.locator("canvas").first(); await scrollTo(w, c, 170, 1); await sleep(400); await w.getByRole("button", { name: "עט", exact: true }).first().click(); await sleep(300);
    const { moveTo } = await import("../reels/lib.mjs"); const m = await c.boundingBox(), X = (x) => m.x + m.width * x, Y = (y) => m.y + m.height * y, cur = (x, y) => w.evaluate(([x, y]) => { const c = document.getElementById("reel-cursor"); c.style.left = `${x}px`; c.style.top = `${y}px`; }, [x, y]);
    const line = async (pts) => { await w.mouse.move(X(pts[0][0]), Y(pts[0][1])); await w.mouse.down(); for (const [x, y] of pts.slice(1)) { await w.mouse.move(X(x), Y(y), { steps: 3 }); await cur(X(x), Y(y)); } await w.mouse.up(); };
    const ring = (x, y, r) => line(Array.from({ length: 20 }, (_, i) => [x + r * Math.cos(i / 3), y + r * (m.width / m.height) * Math.sin(i / 3)]));
    await record(w, "board", async () => { await moveTo(w, X(0.56), Y(0.2), 300); await ring(0.5, 0.2, 0.065); await line([[0.45, 0.26], [0.34, 0.41]]); await ring(0.3, 0.48, 0.065); await line([[0.55, 0.26], [0.66, 0.41]]); await ring(0.7, 0.48, 0.065); await line([[0.26, 0.55], [0.2, 0.68]]); await ring(0.18, 0.76, 0.065); await line([[0.34, 0.55], [0.39, 0.68]]); await ring(0.42, 0.76, 0.065); });
  },
  async staff(b) {
    const p = await page(b, { preset: "staff" }), tool = async (t) => { await go(p, course(5, `?tab=staff&tool=${t}`)); await park(p); };
    await tool("factor"); await at(p, "סימולטור פקטור", 24);
    await record(p, "factor-kinds", async () => { const sel = p.locator("main select").filter({ has: p.locator("option", { hasText: /√|שורש/ }) }).first(); const v = await sel.locator("option", { hasText: /√|שורש/ }).first().getAttribute("value"), v0 = await sel.inputValue(); await sleep(200); await tap(p, sel, { pause: 200 }); await sel.selectOption(v); await sleep(900); await sel.selectOption(v0); await sleep(300); const i = p.locator("main input[type=range]").first(), q = await i.boundingBox(); await tap(p, i, { pause: 700 }); await sleep(q ? 500 : 0); });
    await at(p, "לפני", 20);
    await record(p, "factor", async () => { const i = p.locator("main input[type=range], main input[type=number]").first(); const v = +(await i.inputValue()) || 0; for (let k = 1; k <= 7; k++) { await i.evaluate((e, x) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, String(x)); e.dispatchEvent(new Event("input", { bubbles: true })); }, v + k); await sleep(330); } await sleep(900); });
    await tool("snippets"); await at(p, "בנק הערות לבודקים", 24);
    await record(p, "snippets", async () => { await sleep(500); await p.keyboard.press("1"); await sleep(800); await p.keyboard.press("3"); await sleep(700); await scrollTo(p, btn(p, /העתקה ל-Moodle/), 300, 900); await sleep(1100); });
    await tool("queue"); await p.getByLabel(/^חדר או קישור/).fill("טאוב 301"); await btn(p, /פתיחת התור/).click(); await sleep(1000); await hideNote(p); await at(p, "ממתינים", 60);
    await record(p, "queue", async () => { await sleep(700); await tap(p, btn(p, /קריאה לבא בתור/), { pause: 1300 }); });
    await tool("pulse"); await btn(p, /פתיחת מד דופק/).click(); await sleep(700); await hideNote(p); await at(p, p.getByText(/קצב מושלם/).first(), 250).catch(() => {});
    await record(p, "pulse", async () => { await sleep(5200); });
    await tool("preflight"); await at(p, "בדיקה לפני פתיחת הסמסטר", 24);
    await record(p, "preflight", async () => { await sleep(200); await tap(p, p.getByRole("button", { name: /בדיקת הקורס/ }).last(), { pause: 900 }); await scrollTo(p, "תאריך הגשה מסמסטר קודם", 110, 1000).catch(() => {}); await sleep(1200); });
  },
  async privacy(b) {
    const p = await page(b, { preset: null }); await visit(p, BASE); await park(p);
    await record(p, "welcome", async () => { await sleep(900); await scrollTo(p, btn(p, /חברו את ה-Moodle/), 200, 1100); await sleep(1100); });
    await btn(p, /חברו את ה-Moodle/).click(); await sleep(900); await at(p, "בוחרים קוד אישי", 40);
    await record(p, "vault", async () => { const i = p.locator("input[type=password]"); await write(p, i.nth(0), "Demo-2026-pass", 70); await sleep(700); await scrollTo(p, i.nth(1), 220, 500); await write(p, i.nth(1), "Demo-2026-pass", 35); await sleep(500); });
    const q = await page(b); await go(q, "#/settings"); await q.getByText("מכשירים, ענן וגיבוי").first().click(); await sleep(700); await at(q, "בחרו איפה חברותא", 90); await park(q);
    await record(q, "cloud", async () => { await sleep(500); const { moveTo } = await import("../reels/lib.mjs"); for (const n of ["Google Drive", "OneDrive", "Dropbox"]) { const x = await q.locator("main").getByText(n, { exact: false }).first().boundingBox(); if (x) await moveTo(q, 200, x.y + 16, 450); await sleep(350); } await sleep(500); });
  },
};
