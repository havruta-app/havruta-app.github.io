// The storyboard of the three reels: what to click in the real app (demo mode) for each scene.
import { BASE, click, type, sleep, smoothScroll, moveTo } from "./lib.mjs";

const C = (n, q = "") => `${BASE}#/course/demo-technion%3A1%3A${n}${q}`;
const go = async (page, url, wait = 1600) => { await page.goto(url); await page.waitForTimeout(wait); await page.evaluate(() => scrollTo(0, 0)); };
export const log = [];
/** One guarded step: a failure is logged and the scene goes on. */
export async function step(name, fn) {
  try { await fn(); } catch (e) { log.push(`${name}: ${String(e.message).split("\n")[0]}`); }
}
const txt = (page, s) => page.getByText(s, { exact: false });
const btn = (page, re) => page.getByRole("button", { name: re });

/** Extra demo content for the reels, written into the demo database only (HavrutaDemoDB). */
export async function seedExtras(page) {
  await page.evaluate(async () => {
    const { db } = await import("/src/db/db.ts");
    const cid = "demo-technion:1:1";
    await db.studyDocs.put({ id: "reel-doc-4", courseId: cid, title: "הרצאה 4 – עצים מאוזנים", kind: "pdf", pages: 32, emptyPages: 0, chars: 52000, visualHebrew: false, fixedHebrew: false, source: "moodle", addedAt: Date.now() });
    const pages = {
      17: "סיבוב כפול בעץ AVL: כאשר הבן השמאלי כבד מימין מבצעים קודם סיבוב שמאלה על הבן ואחר כך סיבוב ימינה על הצומת. סיבוב כפול שומר על תכונת עץ החיפוש ועולה O(1).",
      18: "דוגמה: הכנסת 10, 30, 20 לעץ AVL ריק יוצרת חוסר איזון מסוג ימין-שמאל, ולכן מבצעים סיבוב כפול. הגובה חוזר להיות 1.",
      21: "גובה עץ AVL עם n צמתים הוא לכל היותר 1.44 log n, ולכן חיפוש, הכנסה ומחיקה עולים O(log n).",
    };
    await db.studyChunks.bulkPut(Object.entries(pages).map(([p, text], i) => ({ id: `reel-doc-4:${p}`, docId: "reel-doc-4", courseId: cid, docTitle: "הרצאה 4 – עצים מאוזנים", page: Number(p), index: i, text })));
  });
}

export const reels = {
  "reel-1-moodle-2009": [
    { dur: 3, caption: ["מוודל תקוע ב-2009.", "אז הפכנו אותו למה שהוא היה צריך להיות."], hl: "2009", async run(page) {
      await step("dash", async () => { await sleep(500); await smoothScroll(page, 260, 1200); await sleep(400); await smoothScroll(page, -260, 700); });
    }, async setup(page) { await go(page, BASE + "#/"); } },
    { dur: 5.5, caption: ["מילואים או מחלה?", "דחייה אישית מחליפה את התאריך של מוודל בכל האפליקציה, והסיבה נשארת רק אצלכם."], hl: "מילואים", async setup(page) { await go(page, BASE + "#/"); },
      async run(page) {
                await step("miluim", async () => { const tag = page.getByText("דחיית מילואים").first(); await tag.evaluate((n) => n.scrollIntoView({ block: "center", behavior: "smooth" })); await sleep(900); await click(page, tag, { pause: 300, scroll: false }); await sleep(1400); });

      } },
    { dur: 7, caption: ["המתכנן בונה לכם לו״ז אחורה מההגשות", "כולל WebCourse ו-Git, ובלי לגעת בשבת."], hl: "לו״ז", async setup(page) { await go(page, BASE + "#/calendar?view=planner"); },
      async run(page) {
        await step("crunch", async () => { await sleep(300); });
        await step("add task", async () => { const i = page.locator("main input[type=text], main input:not([type])").first(); await click(page, i); await type(page, "הגשה ב-WebCourse", 55); await click(page, btn(page, /^\s*הוספה( משימה)?$/)); });
        await step("shabbat", () => click(page, btn(page, /^שבת$/)));
        await step("plan", () => click(page, btn(page, /הצעת תכנית/), { pause: 1200 }));
        await step("show", () => smoothScroll(page, 320, 1000));
      } },
    { dur: 8.5, caption: ["מגן, מועד ב׳, ציון מעבר:", "רואים כמה צריך במבחן, ומה שיפור ציון עושה לממוצע."], hl: "כמה צריך", async setup(page) { await go(page, BASE + "#/grades"); },
      async run(page) {
        await step("moadim", () => click(page, page.getByText(/מועדים \(2\)/), { pause: 1100 }));
        await step("whatif", async () => { const w = txt(page, "מה אם").first(); await w.scrollIntoViewIfNeeded(); await click(page, w); const i = page.locator("input[type=number]").last(); await click(page, i); await i.fill(""); await type(page, "95", 160); await sleep(900); });
        await step("calc", async () => { await page.goto(C(1, "?tab=grades")); await sleep(1200); const c = txt(page, "כמה צריך במבחן").first(); await c.scrollIntoViewIfNeeded(); await click(page, c); await sleep(800); });
      } },
    { dur: 3, caption: ["Ctrl+K", "קופצים לכל קורס, הקלטה או מטלה בשנייה."], hl: "Ctrl+K", async setup(page) { await go(page, BASE + "#/"); },
      async run(page) {
        await step("palette", async () => { await page.keyboard.press("Control+k"); await sleep(300); await type(page, "הקלט", 120); await sleep(500); await page.keyboard.press("Enter"); await sleep(1100); });
      } },
    { dur: 3.2, outro: ["חברותא · חינם בדפדפן · בלי להוריד כלום", "נסו במצב הדגמה בלחיצה · קישור בביו 👆"] },
  ],

  "reel-2-whatsapp-share": [
    { dur: 3, caption: ["תקופת מבחנים + 200 עמודי מצגות?", "תראו טריק שאין בשום אפליקציה אחרת."], hl: "200 עמודי מצגות", async setup(page) { await seedExtras(page); await go(page, C(1, "?tab=study")); },
      async run(page) { await step("scroll", async () => { await sleep(400); await smoothScroll(page, 200, 1000); await sleep(600); }); } },
    { dur: 7.5, caption: ["AI שעובד על קבצי הקורס שלכם", "עם קישור ישיר לעמוד המדויק במצגת."], hl: "AI", async setup(page) {},
      async run(page) {
        await step("ask", async () => { const box = page.getByPlaceholder(/מה תרצו לדעת/).first(); await click(page, box); await type(page, "מתי עושים סיבוב כפול ב-AVL?", 55); await click(page, btn(page, /חיפוש בחומר/), { pause: 1200 }); });
        await step("cite", async () => { const c = page.locator("main").getByRole("button", { name: /עמ׳|עמוד|הרצאה 4/ }); await click(page, c.first(), { pause: 1600 }); });
      } },
    { dur: 7, caption: ["מסיכומים עם נוסחאות וקוד,", "לדף נוסחאות להדפסה וכרטיסיות ״המבחן מחר״."], hl: "דף נוסחאות", async setup(page) { await go(page, C(1, "?tab=notes")); },
      async run(page) {
        await step("note", () => click(page, btn(page, /תצוגה מקדימה/), { pause: 700 }));
        await step("sheet", () => click(page, btn(page, /דף נוסחאות/), { pause: 900 }));
        await step("cols", () => click(page, btn(page, /^3$/), { pause: 700 }));
        await step("font", async () => { const r = page.locator("input[type=range]").first(); const b = await r.boundingBox(); await moveTo(page, b.x + b.width * 0.5, b.y + b.height / 2); await page.mouse.down(); for (let k = 1; k <= 10; k++) { await page.mouse.move(b.x + b.width * (0.5 - k * 0.025), b.y + b.height / 2); await sleep(30); } await page.mouse.up(); await sleep(500); });
        
      } },
    { dur: 9, caption: ["החלק המטורף:", "קישור אחד לקבוצת הקורס, והחברים מתרגלים ומדפיסים בלי להירשם ובלי מוודל."], hl: "בלי להירשם", share: true },
    { dur: 3.2, outro: ["הכול דחוס בתוך הקישור. אפס שרתים.", "רוצים לשלוח אחד לקבוצה? קישור בביו 🔗"] },
  ],

  "reel-3-zero-server-rooms": [
    { dur: 3, caption: ["איך אפליקציית לימודים שלמה רצה בחינם,", "בלי אף שרת שרואה את הציונים שלכם?"], hl: "בלי אף שרת", async setup(page) { await go(page, BASE + "#/about"); },
      async run(page) { await step("about", async () => { await sleep(400); await smoothScroll(page, 300, 1500); }); } },
    { dur: 8, caption: ["פיד לכל קורס, לא קבוצת וואטסאפ שנעלמת.", "שאלות לפי נושאים, סיכומים עם נוסחאות ומבחני עבר."], hl: "פיד לכל קורס", async setup(page) { await go(page, C(1, "?tab=feed")); },
      async run(page) {
        await step("filter", () => click(page, btn(page, /^סיכום$/), { pause: 700 }));
        await step("scroll", () => smoothScroll(page, 420, 1300));
        await step("all", () => click(page, btn(page, /^הכול$/).first(), { pause: 500 }));
        await step("exams", async () => { await page.evaluate(() => scrollTo(0, 0)); await click(page, page.getByRole("tab", { name: /מבחני עבר/ }), { pause: 1200 }); });
      } },
    { dur: 10, caption: ["חדר למידה חי, מוצפן מקצה לקצה:", "פומודורו משותף ולוח משימות, ישירות בין הדפדפנים."], hl: "מוצפן מקצה לקצה", async setup(page) { await go(page, BASE + "#/groups"); },
      async run(page) {
        await step("new", () => click(page, btn(page, /קבוצה חדשה/)));
        await step("name", async () => { const i = page.locator("form input").first(); await click(page, i); await type(page, "חברותא באלגו", 60); await page.locator("form select").first().selectOption({ index: 1 }); await sleep(400); });
        await step("create", () => click(page, btn(page, /יצירת קבוצה/), { pause: 1300 }));
        await step("room", () => click(page, btn(page, /^כניסה לחדר$/), { pause: 900 }));
        await step("timer", () => click(page, btn(page, /^\s*התחלה/), { pause: 500 }));
        await step("board", async () => { await click(page, page.getByText("לוח הכנה למבחן"), { pause: 1400 }); });
        await page.getByRole("button", { name: /יציאה מהחדר/ }).first().click({ timeout: 3000 }).catch(() => {});
      } },
    { dur: 7.5, caption: ["הנתונים שלכם נשארים שלכם.", "מוצפן במכשיר, מגובה לענן שלכם, ועובר לטלפון ב-QR."], hl: "שלכם", async setup(page) { await go(page, BASE + "#/settings"); },
      async run(page) {
        await step("cloud", async () => { await page.getByText("Google Drive").first().scrollIntoViewIfNeeded(); await sleep(1400); });
        await step("scroll", () => smoothScroll(page, 200, 800));
        await step("pair", async () => { await click(page, btn(page, /הצגת QR/), { pause: 1500 }); });
      } },
    { dur: 3.2, outro: ["חברותא · קוד פתוח, פרטי, חינם לסטודנטים", "נסו בלי להתחבר · קישור בביו 🔗"] },
  ],
};
