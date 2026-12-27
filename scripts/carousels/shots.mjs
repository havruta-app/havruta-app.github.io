// Recipes: how to reach every screen the carousels show. Each family runs in its own fresh demo tab.
import { SHOTS, btn, card, course, go, open, phone, sleep, step } from "./lib.mjs";

export const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
export const guestLink = async (page) => decodeURIComponent(await page.getByRole("link", { name: /שליחה בוואטסאפ|WhatsApp/ }).last().getAttribute("href")).match(/#\/s\/\S+/)[0];
/** More sample content, in the demo database only. */
export const seed = (page) => page.evaluate(async () => {
  const { db } = await import("/src/db/db.ts"); const { newCard } = await import("/src/study/srs.ts");
  const cid = "demo-technion:1:1", now = Date.now();
  const pages = {
    17: "סיבוב כפול בעץ AVL: כאשר הבן השמאלי כבד מימין מבצעים קודם סיבוב שמאלה על הבן ואחר כך סיבוב ימינה על הצומת. סיבוב כפול שומר על תכונת עץ החיפוש ועולה O(1).",
    18: "דוגמה: הכנסת 10, 30, 20 לעץ AVL ריק יוצרת חוסר איזון מסוג ימין-שמאל, ולכן מבצעים סיבוב כפול. הגובה חוזר להיות 1.",
  };
  await db.studyDocs.put({ id: "car-doc", courseId: cid, title: "הרצאה 4 – עצים מאוזנים", kind: "pdf", pages: 32, emptyPages: 0, chars: 52000, visualHebrew: false, fixedHebrew: false, source: "moodle", addedAt: now });
  await db.studyChunks.bulkPut(Object.entries(pages).map(([p, text], i) => ({ id: `car-doc:${p}`, docId: "car-doc", courseId: cid, docTitle: "הרצאה 4 – עצים מאוזנים", page: +p, index: i, text })));
  await db.flashcards.clear();
  const c = (front, back, difficulty = "medium") => newCard({ courseId: cid, front, back, difficulty });
  await db.flashcards.bulkPut([
    c("חיפוש בעץ AVL עם $n$ צמתים עולה **[…]**, כי העץ תמיד מאוזן", "חיפוש בעץ AVL עם $n$ צמתים עולה **$O(\\log n)$**, כי העץ תמיד מאוזן"),
    c("מה הגובה המקסימלי של עץ AVL עם n צמתים?", "$\\approx 1.44\\log_2 n$"), c("סיבוכיות בניית ערמה מ-n איברים", "$O(n)$", "easy"),
    c("מתי מבצעים סיבוב כפול?", "כשהבן כבד בכיוון ההפוך מהצומת", "hard"), c("מה הזמן הממוצע לחיפוש בטבלת ערבול?", "$O(1+\\alpha)$"),
  ].map((x, i) => ({ ...x, due: now - 1e6 + i * 1000, createdAt: now + i })));
  const tpl = (await db.notes.toArray()).find((n) => n.courseId === cid);
  if (tpl) await db.notes.bulkPut([
    ["ערמות", "ערמה", "| פעולה | זמן |\n|---|---|\n| הכנסה | $O(\\log n)$ |\n| מינימום | $O(1)$ |\n| בנייה | $O(n)$ |"],
    ["עצי AVL", "עצים", "גובה: $h \\le 1.44\\log_2 n$\n\nגורם איזון: $|h_L - h_R| \\le 1$\n\n```c\nNode* rotateRight(Node* y) {\n  Node* x = y->left;\n  y->left = x->right;\n  x->right = y;\n  return x;\n}\n```"],
    ["טבלאות ערבול", "ערבול", "פקטור עומס: $\\alpha = \\frac{n}{m}$\n\nחיפוש כושל בשרשור: $\\Theta(1+\\alpha)$"],
    ["מיונים", "מיון", "חסם תחתון למיון השוואות: $\\Omega(n\\log n)$\n\nמיון מנייה: $O(n+k)$"],
    ["נוסחת המאסטר", "רקורסיה", "$T(n)=aT(n/b)+f(n)$\n\n- $f=O(n^{c})$, $c<\\log_b a$: $\\Theta(n^{\\log_b a})$\n- $f=\\Theta(n^{c})$, $c=\\log_b a$: $\\Theta(n^{c}\\log n)$"],
    ["סריקת גרפים", "גרפים", "| | BFS | DFS |\n|---|---|---|\n| זמן | $O(V+E)$ | $O(V+E)$ |\n| מבנה | תור | מחסנית |\n\nקרוסקל: $O(E\\log E)$\n\nפרים: $O((V+E)\\log V)$"],
    ["Union-Find", "קבוצות זרות", "איחוד לפי דרגה וכיווץ מסלולים:\n\n$m$ פעולות עולות $O(m\\,\\alpha(n))$"],
    ["עצי B", "עצים", "גובה: $h \\le \\log_t \\frac{n+1}{2}$\n\nמפתחות בצומת: $t-1$ עד $2t-1$"],
  ].map(([title, unit, body], i) => ({ ...tpl, id: `car-note-${i}`, title, unit, body, updatedAt: now })));
});
export const staffPost = (page) => page.evaluate(async () => {
  const { db, setKV } = await import("/src/db/db.ts"); const q = (await db.posts.toArray()).find((p) => p.title?.includes("בשאלה 3 בתרגיל 2")); if (!q) throw new Error("no question");
  const ta = "7a".repeat(32), name = "יואב בר";
  await setKV(`roster.${q.courseHash}`, [name]); await setKV(`roster.keys.${q.courseHash}`, { [ta]: name });
  await db.posts.update(q.id, { tags: ["תרגיל בית 2 – עצי AVL"] });
  await db.posts.put({ ...q, id: "car-answer", kind: "answer", parentId: q.id, author: ta, authorName: name, staffClaim: name, title: undefined, tags: [], upvotes: 0, voters: [], createdAt: q.createdAt + 1200, body: "כן, הוכחנו בהרצאה שהגובה הוא $O(\\log n)$. מספיק להפנות למשפט 4.2." });
});

export const families = {
  async dash(b) {
    const p = await open(b);
    await step("diff", () => card(p, "diff", "מה השתנה מאז הסנכרון האחרון", { maxH: 420 }));
    await step("dash-phone", () => phone(p, "dash-phone"));
    await step("deadlines", () => card(p, "deadlines", "הגשות ומשימות קרובות", { maxH: 470 }));
    await step("hours", () => card(p, "hours-widget", "css:[data-testid=hours-widget]"));
    await step("connect", async () => { await go(p, "#/connect"); await p.locator("main select").first().selectOption({ label: "הטכניון" }); await sleep(500); await card(p, "connect-link", "התחברות בלי תוסף", { maxH: 520 }); await phone(p, "connect-phone", "מוסד", 60); });
    await step("ext", async () => { await p.getByText(/רוצים בלחיצה אחת/).first().click(); await sleep(500); await card(p, "connect-ext", "רוצים בלחיצה אחת", { min: 0.5, maxH: 460 }); });
    await step("pair", async () => { await p.evaluate(async () => { const { db } = await import("/src/db/db.ts"); const { vault } = await import("/src/crypto/vault.ts"); for (const a of await db.accounts.toArray()) await vault.set(a.tokenRef, "demo-token-not-real"); });
      await go(p, "#/settings"); await p.getByText("מכשירים, ענן וגיבוי").first().click(); await sleep(600); for (const c of await p.locator("main label:has-text('העדפות:') input, main label:has-text('קבוצות הלימוד וזהות') input, main label:has-text('מפתחות AI ושרת') input").all()) await c.uncheck(); await btn(p, /הצגת QR/).click(); await sleep(1300); await card(p, "pair", "מקלידים בטלפון את קוד החיבור", { maxH: 640 }); });
    await step("cloud", () => card(p, "cloud", "בחרו איפה חברותא", { maxH: 640, min: 0.8 }));
    await step("cloud-phone", () => phone(p, "cloud-phone", "גיבוי וסנכרון בענן", 90));
  },
  async miluim(b) {
    const p = await open(b);
    await step("ext tag", async () => { await btn(p, "דחייה אישית / מילואים").click(); await p.getByRole("radio", { name: "מילואים" }).click(); await sleep(300); await card(p, "extend-form", "הגשות ומשימות קרובות", { maxH: 520 }); await btn(p, "שמירה").click(); await sleep(700); await card(p, "extend-done", "הגשות ומשימות קרובות", { maxH: 420 }); });
    await go(p, "#/miluim");
    await step("top", () => phone(p, "miluim-phone"));
    await step("lessons", () => card(p, "miluim-lessons", "שיעורים שפספסת", { maxH: 430 }));
    await step("bulk", async () => { await btn(p, "דחיית כל המועדים אצלי").click(); await sleep(6000); await card(p, "miluim-tasks", "מטלות שהושפעו"); });
    await step("exams", () => card(p, "miluim-exams", "מבחנים שהושפעו"));
    await step("binary", () => card(p, "miluim-binary", "סמנו קורס כדי לראות"));
    await step("mail", async () => { await card(p, "miluim-mail", "3010", { maxH: 600 }); });
    await step("mail2", async () => { const t = p.getByLabel("תוכן המייל"); await t.evaluate((e) => { e.closest("[class*=rounded-2xl],[class*=rounded-xl]:not(textarea)")?.setAttribute("id", "car-mail"); }); await card(p, "miluim-mail2", "css:#car-mail", { maxH: 620 }); });
  },
  async grades(b) {
    const p = await open(b); await go(p, "#/grades");
    await step("gpa", () => card(p, "gpa", "ממוצע משוקלל"));
    await step("grades-phone", () => phone(p, "grades-phone"));
    await step("moadim", () => card(p, "moadim", "מועדים (2)", { min: 0.85 }));
    const q = await open(b, { w: 460 }); await go(q, "#/grades");
    await step("whatif", async () => { const p = q; await p.getByText("מה אם").first().scrollIntoViewIfNeeded(); await p.getByText("מה אם").first().click().catch(() => {}); await sleep(700); const i = p.locator("input[type=number]").last(); await i.fill("95"); await sleep(700); await card(p, "whatif", "מה אם", { maxH: 640 }); });
    await go(p, course(1, "?tab=grades"));
    await step("need", async () => { await p.getByLabel(/מבחן מגן/).check(); await p.getByRole("button", { name: "85", exact: true }).click(); await sleep(500); await card(p, "need", "כמה צריך במבחן?", { maxH: 640 }); await card(p, "need-top", "כדי להגיע ל-85 צריך במבחן לפחות"); });
    await step("sens", async () => { await p.getByText("טבלת רגישות").first().click(); await sleep(500); await card(p, "sens", "טבלת רגישות", { min: 0.7, maxH: 620 }); });
    await step("quota", async () => { await go(p, course(4, "?tab=grades")); await btn(p, /חובת הגשה והשמטת ציונים/).click(); await sleep(500); await card(p, "quota", "חובת הגשה והשמטת ציונים", { maxH: 520 }); await card(p, "dropped", "הושמט", { min: 0.85, maxH: 420 }); });
    await step("appeal", async () => { await go(p, course(1, "?tab=examhub")); await card(p, "after-exam", "אחרי המבחן"); await btn(p, "כתיבת ערעור").click(); await p.getByLabel("שאלה/סעיף", { exact: true }).fill("3ב"); await p.getByLabel("קיבלתי", { exact: true }).fill("4"); await p.getByLabel("נימוק עובדתי").fill("הפתרון נכון לפי הגדרה 2 בהרצאה 4"); await sleep(500); await card(p, "appeal", "הנוסח (אפשר לערוך)", { maxH: 640 }); });
    await step("countdown", async () => { await go(p, "#/"); await go(p, course(1, "?tab=examhub")); await card(p, "countdown", "כמה זמן נשאר"); });
  },
  async planner(b) {
    const p = await open(b); await go(p, "#/calendar");
    await step("week", () => phone(p, "week-phone"));
    await step("cal-dialog", async () => { await btn(p, /בטלפון וב-Google/).click(); await sleep(700); await card(p, "phonecal", "סנכרון ל-Google Calendar", { maxH: 640 }); await p.keyboard.press("Escape"); });
    await go(p, "#/calendar?view=planner");
    await step("ext-task", () => card(p, "ext-task", "פרויקט במערכות", { min: 0.8 }));
    const wide = await open(b, { w: 520 }); await go(wide, "#/calendar?view=planner");
    await step("plan", async () => { const p = wide; await btn(p, /הצעת תכנית/).click(); await sleep(1200); await card(p, "plan", "תכנית לימוד אוטומטית", { maxH: 1200, min: 0.85 }); await card(p, "plan-days", "ימים בלי לימוד", { min: 0.85, from: "ימים בלי לימוד", maxH: 560 }); });
    await step("month", async () => { await go(wide, "#/calendar"); await wide.getByRole("tab", { name: "חודש" }).click(); await sleep(700); await card(wide, "month", "css:main .grid.grid-cols-7", { up: 1, maxH: 560 }); });
    await step("agenda", async () => { await go(p, "#/calendar?view=agenda"); await phone(p, "agenda-phone"); });
    await step("focus", async () => { await go(p, "#/focus"); await btn(p, /התחלה/).click(); await sleep(2300); await phone(p, "focus-phone"); await card(p, "focus", "css:main [class*=rounded]:has(svg circle)", { maxH: 460 }); });
    await step("hours", async () => { await go(p, "#/hours"); await card(p, "hours", "css:[data-testid=hours-progress]"); });
  },
  async schedule(b) {
    const p = await open(b, { w: 760, h: 900, dsf: 2 }); await go(p, "#/schedule", 2200);
    await step("grid", () => card(p, "schedule-grid", "מערכת 1 מתוך", { maxH: 760, min: 0.6 }));
    const m = await open(b); await go(m, "#/schedule", 2200);
    await step("schedule-phone", () => phone(m, "schedule-phone", "מערכת 1 מתוך", 80));
    await step("prefs", async () => { await m.getByRole("slider").fill("3"); await sleep(500); await card(m, "prefs", "העדפות", { maxH: 640 }); });
    await step("exams", () => card(m, "schedule-exams", "הוספת המועדים ליומן", { min: 0.85, maxH: 460 }));
    await step("sources", async () => { const list = await m.locator("select").first().locator("option").allTextContents(); console.log("sources:", list.join(" | ")); });
    await step("tree", async () => { await p.setViewportSize({ width: 1000, height: 900 }); await btn(p, "עץ תואר וקדמים").click(); await sleep(1200); await p.locator('[data-node="02340218"]').click(); await p.getByLabel("מה אם אדחה או אכשל בקורס הזה?").check(); await sleep(600); await card(p, "tree", "עץ תואר", { maxH: 900, min: 0.8 }); });
    await step("free", async () => {
      await go(m, "#/free"); await m.getByLabel("השם שיופיע לחברים").fill("דנה"); await btn(m, "יצירת קישור והעתקה").click(); await sleep(500);
      const link = await guestLink(m); await card(m, "free-link", "הקישור שלי", { maxH: 420 });
      const ctx = await b.newContext({ viewport: { width: 360, height: 720 }, deviceScaleFactor: 3, locale: "he-IL", isMobile: true });
      const g = await open(b, { preset: null, context: ctx }); await g.goto(`${process.env.CAROUSELS_URL || "http://localhost:5173"}/${link}`); await sleep(2500);
      for (const [d, s] of [[0, 0], [0, 1], [0, 2], [2, 5], [2, 6], [2, 7], [3, 9], [3, 10]]) await g.locator(`[data-day="${d}"][data-slot="${s}"]`).click().catch(() => {});
      await phone(g, "free-guest", "השעות הפנויות של דנה", 90);
    });
  },
  async sheet(b) {
    const d = await open(b, { w: 1800, h: 1100, dsf: 2 }); await seed(d); await go(d, course(1, "?tab=notes"));
    for (const n of ["3"]) await step(`sheet${n}`, async () => { if (n === "3") { await btn(d, /דף נוסחאות/).click(); await sleep(900); } await d.getByRole("button", { name: n, exact: true }).first().click(); await sleep(700); await d.evaluate(() => { for (const n of document.querySelectorAll("[data-shot]")) n.removeAttribute("data-shot"); const t = [...document.querySelectorAll("main *")].filter((e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 380 && r.height > 260 && c.backgroundColor === "rgb(255, 255, 255)" && e.querySelector("table"); })[0]; t?.setAttribute("id", "car-sheet"); }); await card(d, `sheet-${n}`, "css:#car-sheet", { maxH: 640, cutLeft: 30 }); });
  },
  async notes(b) {
    const p = await open(b); await seed(p);
    await go(p, course(1, "?tab=notes"));
    await step("editor", async () => { await p.locator("[data-note]", { hasText: "עצי AVL" }).first().click(); await sleep(400); await phone(p, "note-edit", "יחידה", 120); });
    await step("preview", async () => { await btn(p, /^קריאה$/).click(); await sleep(700); await phone(p, "note-phone", "יחידה", 120); });
    await step("scan", async () => {
      await go(p, "#/"); await go(p, course(1, "?tab=notes&view=syllabus&scan=1")); await sleep(1200); if (!(await p.getByText("או הדביקו את הטקסט של הסילבוס").count())) await btn(p, /סרוק סילבוס/).click(); await sleep(400); await p.getByText("או הדביקו את הטקסט של הסילבוס").click();
      await p.getByRole("textbox", { name: "או הדביקו את הטקסט של הסילבוס" }).fill("מבחן סופי 70%\nתרגילי בית 30% (מגן)\nיש להגיש 9 מתוך 11 תרגילים\nמועד א׳: 12.2.2027\nשבוע 1: ערימות בינומיות\nשבוע 2: עצי AVL\nשבוע 3: טבלאות ערבול");
      await btn(p, "סריקת הטקסט").click(); await sleep(800); await phone(p, "scan-phone", "סה״כ 100%", 240); await card(p, "scan", "סה״כ 100%", { min: 0.8, maxH: 640 });
    });
    await step("map", async () => { await go(p, course(1, "?tab=notes&view=map")); await phone(p, "map-phone", "מפה", 80); });
  },
  async cards(b) {
    const p = await open(b); await seed(p); await go(p, course(1, "?tab=study")); await sleep(600); const deck = async () => { await go(p, course(1, "?tab=study")); await sleep(500); await p.getByRole("tab", { name: "כרטיסיות" }).click(); await sleep(400); }; await deck();
    await step("panel", () => card(p, "cards-panel", "ייצוא ל-Anki", { min: 0.85, maxH: 640 }));
    await step("cram-box", () => card(p, "cram-box", "המבחן מחר", { min: 0.75 }));
    await step("review", async () => { await btn(p, /חזרה על \d+ כרטיסיות/).click(); await sleep(700); await phone(p, "review-front", "1 מתוך", 110); await btn(p, /לחיצה להצגת התשובה|הפיכת הכרטיסייה/).click(); await sleep(700); await phone(p, "review-back", "1 מתוך", 110); await card(p, "review-card", "1 מתוך", { min: 0.8, maxH: 560 }); await btn(p, /הפסקה/).click(); });
    await step("cram", async () => { await btn(p, /^התחלה/).click(); await sleep(700); await btn(p, /לחיצה להצגת התשובה|הפיכת הכרטיסייה/).click(); await sleep(500); await phone(p, "cram-phone", "נשארו", 110); await btn(p, /הפסקה/).click().catch(() => {}); });
    await step("own", async () => { await p.getByText("כרטיסייה משלי").first().click(); await p.getByPlaceholder(/שאלה, או משפט עם השמטה/).fill("זמן חיפוש בעץ AVL הוא {{c1::O(log n)}}"); await sleep(400); await card(p, "cloze-edit", "כרטיסייה משלי", { min: 0.75 }); });
  },
  async sharing(b) {
    const p = await open(b); await seed(p); const deck = async () => { await go(p, course(1, "?tab=study")); await sleep(500); await p.getByRole("tab", { name: "כרטיסיות" }).click(); await sleep(400); };
    const share = async (name, openFn, extra) => step(`share ${name}`, async () => {
      await openFn(); await sleep(900); await card(p, `share-${name}`, "ההודעה (אפשר לערוך)", { min: 0.8, maxH: 640 }).catch(() => phone(p, `share-${name}`));
      const link = await guestLink(p); await p.keyboard.press("Escape");
      const ctx = await b.newContext({ viewport: { width: 360, height: 720 }, deviceScaleFactor: 3, locale: "he-IL", isMobile: true, hasTouch: true });
      const g = await open(b, { preset: null, context: ctx }); await g.goto(`${process.env.CAROUSELS_URL || "http://localhost:5173"}/${link}`); await sleep(2500);
      await phone(g, `guest-${name}`); if (extra) await extra(g); await ctx.close();
    });
    await share("deck", async () => { await deck(); await btn(p, /שיתוף/).click(); }, async (g) => { await btn(g, /הצגת התשובה|לחיצה/).click().catch(() => {}); await sleep(600); await phone(g, "guest-deck-back"); });
    await share("sheet", async () => { await go(p, course(1, "?tab=notes")); await btn(p, /דף נוסחאות/).click(); await sleep(700); await p.locator("main").getByRole("button", { name: "שיתוף", exact: true }).click(); });
    await share("starter", async () => { await p.keyboard.press("Escape"); await go(p, course(1)); await btn(p, /חבילת פתיחה/).click(); await sleep(600); await btn(p, /המשך לשיתוף/).click(); });
    // a practice quiz, through the app's own share encoder
    await step("quiz", async () => {
      const link = await p.evaluate(async () => { const { encodeItem } = await import("/src/share/codec.ts");
        const qs = [{ q: "מה הסיבוכיות של בניית ערמה מ-n איברים?", options: ["O(log n)", "O(n)", "O(n log n)", "O(n²)"], answer: 1, explain: "בנייה מלמטה למעלה" }, { q: "איזה מיון לא מבוסס על השוואות?", options: ["מיון מהיר", "מיון מיזוג", "מיון מנייה", "מיון ערמה"], answer: 2, explain: "מיון מנייה סופר מופעים" }];
        return "#/s/u/" + await encodeItem({ v: 1, t: "quiz", title: "קוויז — מבני נתונים 1", course: "מבני נתונים 1", qs }); });
      const ctx = await b.newContext({ viewport: { width: 360, height: 720 }, deviceScaleFactor: 3, locale: "he-IL", isMobile: true, hasTouch: true });
      const g = await open(b, { preset: null, context: ctx }); await g.goto(`${process.env.CAROUSELS_URL || "http://localhost:5173"}/${link}`); await sleep(2200);
      await g.getByText("O(n)", { exact: true }).first().click(); await sleep(500); await phone(g, "guest-quiz");
      await btn(g, /הבאה/).click(); await sleep(300); await g.getByText("מיון מנייה").first().click(); await btn(g, /סיום/).click(); await sleep(700); await phone(g, "guest-quiz-done"); await ctx.close();
    });
  },

  async ai(b) {
    const p = await open(b); await seed(p);
    const text = "כשהבן השמאלי **כבד מימין** (או להפך), סיבוב אחד לא מאזן את העץ [1].\n\nלכן מסובבים פעמיים:\n1. סיבוב שמאלה על הבן\n2. סיבוב ימינה על הצומת [1]\n\n**דוגמה:** הכנסת 10, 30, 20 לעץ ריק [2].";
    const ev = (type, d) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`;
    const usage = { input_tokens: 1450, output_tokens: 160, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    // The provider is mocked here: no request leaves this machine.
    await p.route("https://api.anthropic.com/**", (r) => { const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 200, headers });
      if (r.request().url().includes("count_tokens")) return r.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({ input_tokens: 1450 }) });
      const model = JSON.parse(r.request().postData()).model;
      return r.fulfill({ status: 200, headers, contentType: "text/event-stream", body: ev("message_start", { message: { id: "msg_demo", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage } }) + ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) + text.match(/[\s\S]{1,25}/g).map((t) => ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: t } })).join("") + ev("content_block_stop", { index: 0 }) + ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage }) + ev("message_stop", {}) }); });
    await p.evaluate(async () => { const { vault } = await import("/src/crypto/vault.ts"); await vault.set("llm:anthropic", "sk-demo-not-real"); });
    await go(p, course(1, "?tab=study")); await sleep(600);
    await step("find", async () => { await p.getByRole("tab", { name: "שאלה על החומר" }).click().catch(() => {}); await p.getByPlaceholder(/מה תרצו לדעת/).first().fill("מתי עושים סיבוב כפול ב-AVL?"); await btn(p, /חיפוש בחומר/).click(); await sleep(900); await phone(p, "ai-hits", "שאלה על החומר", 100); });
    await step("answer", async () => { await btn(p, /תשובה מה-AI/).click(); await sleep(1600); await phone(p, "ai-answer", "כשהבן השמאלי", 180); await card(p, "ai-answer-card", "כשהבן השמאלי", { min: 0.7, maxH: 420 }); });
    await step("cite", async () => { await p.locator("main").getByRole("button", { name: /מקור|עמ׳|\[1\]/ }).first().click(); await sleep(800); await p.screenshot({ path: `${SHOTS}/ai-cite.png` }); await p.keyboard.press("Escape"); });
    await step("byok", async () => { await go(p, "#/settings"); await p.getByText("מפתח אישי, ספק ותקציב חודשי").first().click(); await sleep(700); await phone(p, "ai-settings", "מפתח אישי, ספק", 100); });
    await step("split", async () => { await go(p, course(1, "?tab=materials")); await btn(p, "מבחנים ופתרונות").click(); await btn(p, /^מצב לימוד מפוצל/).click(); await p.locator(".pdfText span").nth(1).waitFor({ state: "attached" }); await sleep(900);
      await p.evaluate(() => { const el = document.querySelectorAll(".pdfText span")[1], r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }); await sleep(500); await p.screenshot({ path: `${SHOTS}/split-phone.png` }); });
    const d = await open(b, { w: 1100, h: 760, dsf: 2 });
    await step("split wide", async () => { await go(d, course(1, "?tab=materials")); await btn(d, "מבחנים ופתרונות").click(); await btn(d, /^מצב לימוד מפוצל/).click(); await d.locator(".pdfText span").nth(1).waitFor({ state: "attached" }); await sleep(900);
      await d.evaluate(() => { const el = document.querySelectorAll(".pdfText span")[1], r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }); await sleep(500); await btn(d, "צטט למחברת").click(); await sleep(1500); await d.screenshot({ path: `${SHOTS}/split-wide.png` }); });
  },
  async recordings(b) {
    const p = await open(b);
    await p.evaluate(async () => { const { db } = await import("/src/db/db.ts"); console.log(Object.keys(db)); });
    await go(p, "#/recordings"); await step("recs", () => phone(p, "recs-phone"));
    await step("chapters", async () => { await go(p, course(1, "?tab=recordings")); await btn(p, /^פרקים וזמנים:/).click(); for (const [t, n] of [["0:48:10", "סיבוב כפול ב-AVL"], ["1:02:03", "הוכחת הסיבוכיות"]]) { await p.getByLabel("זמן בהקלטה").fill(t); await p.getByLabel("שם הפרק").fill(n); await btn(p, /^\s*הוספה$/).click(); await sleep(300); }
      await card(p, "chapters", "הוכחת הסיבוכיות", { min: 0.85, maxH: 640 }); await btn(p, /^מצב הצפייה/).click(); await sleep(400); await card(p, "watched", "הרצאות נצפו", { min: 0.85, maxH: 300 }); });
    await step("chapters guest", async () => { await btn(p, "שיתוף הפרקים").click(); await sleep(600); const link = await guestLink(p); const ctx = await b.newContext({ viewport: { width: 360, height: 720 }, deviceScaleFactor: 3, locale: "he-IL", isMobile: true }); const g = await open(b, { preset: null, context: ctx }); await g.goto(`${process.env.CAROUSELS_URL || "http://localhost:5173"}/${link}`); await sleep(2200); await g.evaluate(() => { for (const e of document.querySelectorAll("main *")) if (!e.children.length && e.textContent.trim() === "www.youtube.com") e.dataset.hide = ""; /* the demo stand-in host */ }); await phone(g, "guest-chapters"); });
    const d = await open(b, { w: 760, h: 700, dsf: 2 });
    await step("palette", async () => { await d.keyboard.press("Control+k"); await sleep(500); const i = d.getByRole("dialog").locator("input"); await i.fill("מבני"); await sleep(900); await card(d, "palette", "css:[role=dialog] .rounded-2xl, [role=dialog][class*=rounded]", { maxH: 620 }).catch(() => d.screenshot({ path: `${SHOTS}/palette.png` })); });
    await step("palette phone", async () => { await p.keyboard.press("Escape"); await go(p, "#/"); await p.getByRole("button", { name: /חיפוש/ }).first().click(); await sleep(400); await p.getByRole("dialog").locator("input").fill("AVL"); await sleep(900); await p.screenshot({ path: `${SHOTS}/palette-phone.png` }); });
  },
  async feed(b) {
    const p = await open(b); await staffPost(p); await go(p, course(1, "?tab=feed")); await sleep(500);
    await step("code", () => card(p, "feed-code", "סיכום: סיבוכיות של דייקסטרה", { min: 0.85, maxH: 520 }));
    await step("qa", async () => { const e = p.getByRole("button", { name: /תשובה אחת|1 תשוב/ }).first(); if (await e.count()) await e.click(); await sleep(500); await card(p, "feed-qa", "בשאלה 3 בתרגיל 2", { min: 0.85, maxH: 640 }); });
    await step("exams", async () => { await go(p, course(1, "?tab=exams")); await card(p, "exams", "מבחני עבר מחומרי הקורס", { min: 0.85, maxH: 620 }); });
    await step("shared exam", () => card(p, "exam-shared", "מבחן 2025 חורף מועד א׳ – שחזור", { min: 0.85, maxH: 420 }));
    await step("reviews", async () => { await go(p, course(1, "?tab=reviews")); await card(p, "reviews", "דירוג הקורס וטיפים", { min: 0.85, maxH: 520 }); await card(p, "tips", "טיפ אחד למי שמתחיל", { min: 0.85, maxH: 460 }); });
  },
  async groups(b) {
    const p = await open(b); await go(p, "#/groups");
    await step("create", async () => { await btn(p, /קבוצה חדשה/).click(); await p.locator("form input").first().fill("חברותא למבחן במבני נתונים"); await p.locator("form select").selectOption({ label: "מבני נתונים 1" }); await btn(p, /יצירת קבוצה/).click(); await sleep(1200); });
    await step("seed", () => p.evaluate(async () => { const { db } = await import("/src/db/db.ts"); const g = (await db.groups.toArray())[0]; const t = Math.floor(Date.now() / 1000), a = (n) => String(n).repeat(64);
      await db.posts.bulkPut([
        { id: "car-poll", courseHash: g.courseHash, courseKey: g.courseKey ?? "", groupId: g.id, kind: "discussion", author: a(3), authorName: "יונתן", title: "מתי נפגשים ללמוד למבחן?", body: "", tags: [], createdAt: t - 600, upvotes: 2, voters: [], poll: { options: ["יום ד׳ בערב", "יום ה׳ בצהריים", "מוצ״ש"], multi: false, closesAt: t + 86400 }, pollVotes: { [a(3)]: { at: t - 500, c: [0], id: "x" }, [a(4)]: { at: t - 400, c: [0], id: "x" }, [a(5)]: { at: t - 300, c: [1], id: "x" }, [a(6)]: { at: t - 200, c: [0], id: "x" } } },
        { id: "car-g1", courseHash: g.courseHash, courseKey: g.courseKey ?? "", groupId: g.id, kind: "summary", author: a(4), authorName: "מאיה", title: "סיכום ערמות לקראת המבחן", body: "הכנסה $O(\\log n)$, מינימום $O(1)$", tags: [], createdAt: t - 4000, upvotes: 4, voters: [] },
      ]); }));
    await sleep(500);
    // The demo-only notice does not exist in a real group.
    await p.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => e.textContent.startsWith("מצב הדגמה") && e.children.length <= 1).forEach((e) => e.setAttribute("data-hide", "1")));
    await step("group", () => phone(p, "group-phone", "חברותא למבחן במבני נתונים", 90));
    await step("poll", () => card(p, "poll", "מתי נפגשים ללמוד למבחן", { min: 0.85, maxH: 520 }));
    await step("tasks", async () => { await p.getByRole("tab", { name: /לוח/ }).click(); await sleep(500); for (const x of ["לפתור את מבחן 2025 מועד א׳", "לסכם ערמות בינומיות", "לכתוב דף נוסחאות"]) { await p.getByPlaceholder(/שחזור 2025|למשל/).first().fill(x); await btn(p, /^\s*הוספה$/).click(); await sleep(300); } await phone(p, "group-board", "לוח הכנה למבחן", 90); });
    const enter = async (q) => { await btn(q, /^כניסה לחדר$/).click(); await sleep(1500); };
    await step("room", async () => { await enter(p); await btn(p, /^\s*התחלה/).click(); await sleep(1300); await phone(p, "room-phone", "חדר לימוד חי", 90); await card(p, "room-tools", "האזנה לחדר", { min: 0.7, maxH: 262 }); await card(p, "room-timer", "הטיימר משותף", { min: 0.7, maxH: 420 }); });
    // In the dev server StrictMode cancels the board's first frame and it never repaints; the live build is fine.
    await step("board", async () => { const p = await open(b, { w: 760, h: 900, dsf: 2 }); await p.addInitScript(() => { window.cancelAnimationFrame = () => {}; }); await p.reload(); await sleep(2500); await go(p, "#/groups"); await btn(p, /קבוצה חדשה/).click(); await p.locator("form input").first().fill("חברותא"); await p.locator("form select").selectOption({ label: "מבני נתונים 1" }); await btn(p, /יצירת קבוצה/).click(); await sleep(1200); await enter(p); await p.locator("summary", { hasText: "לוח משותף" }).click(); await sleep(1500); const c = p.locator("canvas").first(); await c.scrollIntoViewIfNeeded(); await sleep(300); await p.getByRole("button", { name: "עט", exact: true }).first().click(); await sleep(200); const m = await c.boundingBox(); const X = (x) => m.x + m.width * x, Y = (y) => m.y + m.height * y;
      const line = async (pts) => { await p.mouse.move(X(pts[0][0]), Y(pts[0][1])); await p.mouse.down(); for (const [x, y] of pts.slice(1)) await p.mouse.move(X(x), Y(y), { steps: 6 }); await p.mouse.up(); await sleep(150); };
      const ring = (x, y, r) => line(Array.from({ length: 20 }, (_, i) => [x + r * Math.cos(i / 3), y + r * (m.width / m.height) * Math.sin(i / 3)]));
      for (const [x, y] of [[0.5, 0.2], [0.3, 0.48], [0.7, 0.48], [0.18, 0.76], [0.42, 0.76]]) await ring(x, y, 0.065);
      for (const l of [[[0.45, 0.26], [0.34, 0.41]], [[0.55, 0.26], [0.66, 0.41]], [[0.26, 0.55], [0.2, 0.68]], [[0.34, 0.55], [0.39, 0.68]]]) await line(l);
      await p.evaluate(() => document.documentElement.classList.add("cardshot")); await sleep(500); await c.screenshot({ path: `${SHOTS}/whiteboard.png` }); });
    await step("partner", async () => { const q = await open(b); await go(q, course(1, "?tab=assignments")); await q.getByRole("button", { name: /עבודה בזוגות/ }).nth(1).click(); await sleep(400); await btn(q, /יצירת קישור לשותף/).click(); await sleep(900); await q.getByPlaceholder("למשל: שאלה 1").fill("שאלה 3 – סיבובים"); await btn(q, "הוספת משימה").click().catch(() => {}); await sleep(500); await card(q, "partner", "css:[data-testid=partner]", { maxH: 640 }); });
  },
  async privacy(b) {
    const ctx = await b.newContext({ viewport: { width: 360, height: 720 }, deviceScaleFactor: 3, locale: "he-IL", isMobile: true });
    const p = await open(b, { preset: null, context: ctx }); await p.goto(process.env.CAROUSELS_URL || "http://localhost:5173"); await sleep(2500);
    await step("welcome", () => phone(p, "welcome-phone"));
    await step("vault", async () => { await btn(p, /חברו את ה-Moodle/).click(); await sleep(900); const i = p.locator("input[type=password]"); await i.nth(0).fill("Demo-2026-pass"); await i.nth(1).fill("Demo-2026-pass"); await sleep(500); await phone(p, "vault-phone"); });
    const q = await open(b);
    await step("local", async () => { await q.evaluate(() => sessionStorage.getItem("havruta.demo")); await go(q, "#/courses"); await q.getByText("קורס אישי חדש").first().click(); await sleep(700); await q.getByPlaceholder(/למשל: חדו״א/).fill("אנגלית למבחן פטור"); await phone(q, "local-phone"); await card(q, "local-course", "css:form", { up: 0, maxH: 420 }); });
    await step("grades-lock", async () => { await go(q, "#/grades"); await btn(q, /הסתרת ציונים/).click(); await sleep(500); await phone(q, "grades-hidden"); });
    await step("about", async () => { await go(q, "#/about"); await phone(q, "about-privacy", "פרטיות זה לא סעיף", 110); });
  },
  async staff(b) {
    const p = await open(b, { preset: "staff" }); const tool = (t) => go(p, course(5, `?tab=staff&tool=${t}`));
    await step("factor", async () => { await tool("factor"); await card(p, "factor", "סימולטור פקטור", { min: 0.85, maxH: 300 }); await card(p, "factor-chart", "סימולטור פקטור", { min: 0.85, from: "לפני", maxH: 560 }); });
    await step("snippets", async () => { await tool("snippets"); await p.keyboard.press("1"); await p.keyboard.press("3"); await sleep(500); await card(p, "snippets", "בנק הערות לבודקים", { min: 0.85, maxH: 560 }); await card(p, "snippets-score", "העתקה ל-Moodle", { min: 0.7 }); });
    await step("queue", async () => { await tool("queue"); await p.getByLabel(/^חדר או קישור/).fill("טאוב 301"); await sleep(300); await btn(p, /פתיחת התור/).click(); await sleep(1200); await card(p, "queue", "ממתינים", { min: 0.85, maxH: 640 });
      const link = await p.getByRole("link", { name: "פתיחת מסך הסטודנט" }).getAttribute("href"); const g = await open(b, { preset: null, context: p.context() }); await g.goto(new URL(link, p.url()).href); await sleep(1500); await g.getByLabel("איך לקרוא לך?").fill("נגה"); await btn(g, "הצטרפות לתור").click(); await sleep(1000); await phone(g, "queue-guest"); });
    await step("pulse", async () => { await tool("pulse"); await btn(p, /פתיחת מד דופק/).click(); await sleep(900); const link = await p.getByRole("link", { name: "פתיחת מסך הסטודנט" }).getAttribute("href"); const g = await open(b, { preset: null, context: p.context() }); await g.goto(new URL(link, p.url()).href); await sleep(1500); await phone(g, "pulse-guest"); await btn(g, /איטי מדי/).click(); await g.getByLabel(/הכי פחות ברור/).fill("סיבוב כפול ב-AVL"); await btn(g, "שליחה").click(); await sleep(900); await phone(p, "pulse", "הכי פחות", 300); });
    await step("preflight", async () => { await tool("preflight"); await p.getByRole("button", { name: /בדיקת הקורס/ }).last().click(); await sleep(900); await card(p, "preflight", "בדיקה לפני פתיחת הסמסטר", { min: 0.85, maxH: 760 }); });
    await step("clarify", async () => { await go(p, course(5, "?tab=feed")); await btn(p, /הפקת הודעת הבהרות/).click(); await sleep(700); await card(p, "clarify", "css:textarea", { up: 1, maxH: 620 }).catch(() => 0); await phone(p, "clarify-phone"); });
    await step("office", async () => { await go(p, course(5, "?tab=staff&tool=office")); await btn(p, /שעות קבלה/).last().click().catch(() => {}); await phone(p, "office-phone", "שעות קבלה", 130); });
  },
};
