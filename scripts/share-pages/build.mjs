#!/usr/bin/env node
// Landing pages with their own link preview, one per audience: https://havruta-app.github.io/technion and so on.
//   node scripts/share-pages/build.mjs
// Writes public/<id>.html, public/share/*.jpg and the site's own preview, public/og-image.jpg.
// WhatsApp may skip a heavy preview picture, so every card is a JPEG kept under 200 KB.
// The phone pictures in shots/ are demo-mode screens (sample data only).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url)), PUB = path.resolve(HERE, "../../public");
const SITE = "https://havruta-app.github.io/";

const COMMON = {
  calendar: ["הכול ביומן אחד", "הגשות, שיעורים ומבחנים יחד, עם תזכורות. אפשר לראות הכול גם ביומן Google."],
  exams: ["הכנה למבחן", "כרטיסיות חזרה, דפי נוסחאות, וחישוב של הציון שצריך במבחן כדי להגיע ליעד."],
  groups: ["לומדים יחד", "קבוצות מוצפנות עם לוח משותף וחדר לימוד: קול, מצלמה ושיתוף מסך."],
};
const pages = [
  {
    id: "technion", chip: "לסטודנטים בטכניון", title: "חברותא לטכניון · כל הקורסים במקום אחד",
    desc: "הגשות, חומרים, ציונים, מערכת שעות ויומן מה-Moodle, באפליקציה אחת. חינם, בלי הרשמה.",
    card: ["כל הטכניון שלכם", "במקום אחד"], sub: "הגשות · מערכת שעות · ציונים · הכנה למבחנים", shots: ["dash", "sched"],
    lead: "חברותא מתחברת ל-Moodle של הטכניון, ומסדרת את כל הסמסטר במסך אחד.",
    items: [["היום שלי", "מה צריך להגיש, מה השתנה בקורסים ומה יש היום. בלי לעבור קורס-קורס."],
      ["מערכת שעות מהקטלוג", "בוחרים קורסים ומקבלים הצעות בלי התנגשויות, או בונים לבד. ליד הקורסים מופיעים גם ציונים מסמסטרים קודמים וחוות דעת, כשיש."],
      COMMON.calendar, COMMON.exams, COMMON.groups],
    who: "הטכניון",
  },
  {
    id: "tau", chip: "לסטודנטים בתל אביב", title: "חברותא לאוניברסיטת תל אביב · כל הקורסים במקום אחד",
    desc: "הגשות, חומרים, ציונים, מערכת שעות ויומן מה-Moodle, באפליקציה אחת. חינם, בלי הרשמה.",
    card: ["כל הסמסטר בתל אביב", "במקום אחד"], sub: "הגשות · מערכת שעות · ציונים · הכנה למבחנים", shots: ["dash", "sched"],
    lead: "חברותא מתחברת ל-Moodle של אוניברסיטת תל אביב, ומסדרת את כל הסמסטר במסך אחד.",
    items: [["היום שלי", "מה צריך להגיש, מה השתנה בקורסים ומה יש היום. בלי לעבור קורס-קורס."],
      ["מערכת שעות מהקטלוג", "בוחרים קורסים ומקבלים הצעות בלי התנגשויות, או בונים לבד. ליד הקורסים מופיעים גם ציונים מסמסטרים קודמים, כשיש."],
      COMMON.calendar, COMMON.exams, COMMON.groups],
    who: "אוניברסיטת תל אביב",
  },
  {
    id: "bgu", chip: "לסטודנטים בבן-גוריון", title: "חברותא לאוניברסיטת בן-גוריון · כל הקורסים במקום אחד",
    desc: "הגשות, חומרים, ציונים, מערכת שעות ויומן מה-Moodle, באפליקציה אחת. חינם, בלי הרשמה.",
    card: ["כל הסמסטר בבאר שבע", "במקום אחד"], sub: "הגשות · מערכת שעות · ציונים · הכנה למבחנים", shots: ["dash", "sched"],
    lead: "חברותא מתחברת ל-Moodle של אוניברסיטת בן-גוריון, ומסדרת את כל הסמסטר במסך אחד.",
    items: [["היום שלי", "מה צריך להגיש, מה השתנה בקורסים ומה יש היום. בלי לעבור קורס-קורס."],
      ["מערכת שעות מהקטלוג", "בוחרים קורסים ומקבלים הצעות בלי התנגשויות, או בונים לבד. אחר כך מעבירים אותה ליומן בלחיצה."],
      COMMON.calendar, COMMON.exams, COMMON.groups],
    who: "אוניברסיטת בן-גוריון",
    steps: ["נכנסים מהטלפון או מהמחשב, ובוחרים קוד שמגן על המידע במכשיר.", "בוחרים את אוניברסיטת בן-גוריון, ומתחברים עם שם המשתמש והסיסמה ל-Moodle. לא צריך להתקין כלום.", "רוצים גם במכשיר השני? מעבירים בסריקת QR."],
    password: "הסיסמה נשלחת ישירות ל-Moodle של האוניברסיטה, ולא נשמרת בחברותא",
  },
  {
    id: "haifa", chip: "לסטודנטים בחיפה", title: "חברותא לאוניברסיטת חיפה · כל הקורסים במקום אחד",
    desc: "הגשות, חומרים, ציונים, מערכת שעות ויומן מה-Moodle, באפליקציה אחת. חינם, בלי הרשמה.",
    card: ["כל הסמסטר בחיפה", "במקום אחד"], sub: "הגשות · מערכת שעות · ציונים · הכנה למבחנים", shots: ["dash", "sched"],
    lead: "חברותא מתחברת ל-Moodle של אוניברסיטת חיפה, ומסדרת את כל הסמסטר במסך אחד.",
    items: [["היום שלי", "מה צריך להגיש, מה השתנה בקורסים ומה יש היום. בלי לעבור קורס-קורס."],
      ["מערכת שעות מהקטלוג", "בוחרים קורסים ומקבלים הצעות בלי התנגשויות, או בונים לבד. אחר כך מעבירים אותה ליומן בלחיצה."],
      ["גם השנים הקודמות", "בחיפה לכל שנה יש Moodle נפרד. אפשר לחבר כמה שנים, ולראות את כל הקורסים והציונים יחד."],
      COMMON.calendar, COMMON.exams, COMMON.groups],
    who: "אוניברסיטת חיפה",
    steps: ["נכנסים מהמחשב, ב-Chrome או ב-Edge, ובוחרים קוד שמגן על המידע במכשיר.", "בוחרים את אוניברסיטת חיפה, ומוסיפים את התוסף של חברותא מהחנות של הדפדפן. הוא מחבר את ה-Moodle בלחיצה. אם אתם לא מחוברים ל-Moodle, חברותא תפתח לכם את דף ההתחברות של האוניברסיטה.", "את הטלפון מחברים אחר כך בסריקת QR מהמחשב."],
  },
  {
    id: "msc", chip: "לתואר שני", title: "חברותא לתואר שני · קורסים, תרגול ומחקר בלי בלגן",
    desc: "תואר ראשון ותואר שני בנפרד, כלים למתרגלים, וכל ההגשות ביומן אחד. חינם, בלי הרשמה.",
    card: ["תואר שני,", "בלי הבלגן"], sub: "קורסים · תרגול · סמינרים · ציונים לכל תואר בנפרד", shots: ["grades2", "calendar"],
    lead: "קורסים, תרגול, סמינרים ומחקר, לפעמים ביותר ממוסד אחד. חברותא מתחברת ל-Moodle ומסדרת את הכול במקום אחד.",
    items: [["כל תואר לחוד", "ממוצע, נקודות זכות וקורסים של התואר השני, בלי לערבב עם התואר הראשון. אפשר להוסיף גם נקודות של תזה או פרויקט."],
      ["גם מתרגלים?", "בקורסים שאתם מלמדים יש כלים לסגל: בדיקת עבודות עם הערות על ה-PDF, תור לשעות קבלה ותמונת מצב של הציונים, שנשמרת בזיכרון בלבד."],
      ["יומן שמכיל הכול", "הגשות, שיעורים, שעות קבלה ומשימות אישיות יחד. אפשר לראות הכול גם ביומן Google."],
      ["כמה מוסדות יחד", "לומדים או מלמדים בשני מקומות? מחברים את שניהם, ורואים הכול יחד."],
      ["מחברת וסיכומים", "סיכומים ונוסחאות לכל קורס, וייבוא מ-Notion. עוזר AI על חומרי הקורס, עם מפתח משלכם, רק אם רוצים."]],
    who: "אף אוניברסיטה",
  },
];
const general = { id: "og-image", chip: "חינם לסטודנטים", card: ["כל הקורסים שלכם", "במקום אחד"], sub: "הגשות · מערכת שעות · ציונים · הכנה למבחנים", shots: ["dash", "sched"] };

const b64 = (f) => fs.readFileSync(f).toString("base64");
const shot = (n) => `data:image/jpeg;base64,${b64(path.join(HERE, "shots", `${n}.jpg`))}`;
const fontDir = path.resolve(HERE, "../../node_modules/@fontsource-variable/rubik/files");
const logo = fs.readFileSync(path.join(PUB, "favicon.svg"), "utf8");
const card = (p) => `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><style>
${["hebrew", "latin"].map((s) => `@font-face{font-family:R;src:url(data:font/woff2;base64,${b64(path.join(fontDir, `rubik-${s}-wght-normal.woff2`))});font-weight:300 900;unicode-range:${s === "hebrew" ? "U+0590-05FF,U+200E-200F" : "U+0000-00FF,U+2010-2027"}}`).join("")}
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;overflow:hidden;position:relative;font-family:R;color:#fff;background:linear-gradient(120deg,#2b5c8f,#17304f)}
.t{position:absolute;inset-inline-start:64px;top:56px;width:640px}.b{display:flex;align-items:center;gap:20px;font-size:52px;font-weight:700}.b svg{width:84px;height:84px;border-radius:20px;box-shadow:0 0 0 3px #ffffff30}
.c{display:inline-block;margin-top:44px;background:#fbbf24;color:#17304f;font-weight:700;font-size:30px;padding:8px 24px;border-radius:99px}
h1{font-size:62px;line-height:1.15;font-weight:800;margin-top:22px;white-space:nowrap}p{font-size:29px;margin-top:24px;color:#dbeafe;white-space:nowrap}
.f{margin-top:26px;font-size:29px;font-weight:600;color:#fde68a}
.p{position:absolute;width:262px;height:524px;border-radius:34px;border:8px solid #0f1f35;overflow:hidden;box-shadow:0 24px 50px #0007}.p img{width:100%;display:block}
</style><body><div class="t"><div class="b">${logo}<span>חברותא</span></div><span class="c">${p.chip}</span><h1>${p.card.join("<br>")}</h1><p>${p.sub}</p><div class="f">חינם · בלי הרשמה</div></div>
<div class="p" style="left:44px;top:128px;transform:rotate(-4deg)"><img src="${shot(p.shots[1])}"></div><div class="p" style="left:236px;top:52px;transform:rotate(3deg)"><img src="${shot(p.shots[0])}"></div></body></html>`;

const html = (p) => `<!doctype html>
<!-- Written by scripts/share-pages/build.mjs. Edit there. -->
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#1e3a5f">
<script>
/* The extension can't be installed on a phone, so a phone opens the demo right away; the link to continue on a computer is there. */
(function () {
  try {
    var phone = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600;
    /* Anonymous count, as in src/usage.ts: only "this link was opened, on a phone or a computer". Once per tab;
       never where statistics are turned off, on the owner's devices or outside the live site. */
    if (location.hostname === "havruta-app.github.io" && localStorage.getItem("havruta.usage.off") !== "1" && localStorage.getItem("havruta.noCount") !== "1" && !sessionStorage.getItem("havruta.counted.${p.id}")) {
      sessionStorage.setItem("havruta.counted.${p.id}", "1");
      var n = "link/${p.id}/" + (phone ? "phone" : "computer");
      fetch("https://havruta.goatcounter.com/count?p=" + n + "&t=" + n + "&e=true&rnd=" + String(Math.random()).slice(2, 10), { mode: "no-cors", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer" }).catch(function () {});
    }
    sessionStorage.setItem("havruta.from", "${p.id}");
    if (!localStorage.getItem("havruta.lang")) localStorage.setItem("havruta.lang", "he");
    if (location.search.indexOf("page") < 0 && phone) location.replace("./?demo=student");
  } catch (e) { /* no storage: the page itself is shown */ }
})();
</script>
<title>${p.title}</title>
<meta name="description" content="${p.desc}">
<link rel="icon" type="image/svg+xml" href="./favicon.svg">
<link rel="apple-touch-icon" href="./apple-touch-icon.png">
<link rel="canonical" href="${SITE}${p.id}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="חברותא · Havruta">
<meta property="og:title" content="${p.title}">
<meta property="og:description" content="${p.desc}">
<meta property="og:url" content="${SITE}${p.id}">
<meta property="og:image" content="${SITE}share/${p.id}.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="he_IL">
<meta name="twitter:card" content="summary_large_image">
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;line-height:1.6;color:#1e293b;background:#f3f5f9}
main,footer{max-width:760px;margin:auto;padding:0 20px}
.hero{background:linear-gradient(120deg,#2b5c8f,#17304f);color:#fff;text-align:center;padding:28px 20px 0;overflow:hidden}
.brand{display:inline-flex;align-items:center;gap:10px;font-size:22px;font-weight:700;color:#fff;text-decoration:none}.brand img{border-radius:10px}
.chip{display:block;width:fit-content;margin:18px auto 0;background:#fbbf24;color:#17304f;font-weight:700;font-size:15px;padding:3px 16px;border-radius:99px}
h1{font-size:clamp(32px,8vw,48px);line-height:1.15;margin:12px 0}.hero p{max-width:540px;margin:0 auto;color:#dbeafe;font-size:18px}
.cta{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin:24px 0}
.btn{display:inline-block;padding:13px 26px;border-radius:99px;font-weight:700;text-decoration:none;background:#fbbf24;color:#17304f}.btn.two{background:#ffffff1f;color:#fff;box-shadow:inset 0 0 0 1px #ffffff80}
.btn:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #7dd3fc;outline-offset:2px}
.shots{display:flex;justify-content:center;gap:16px;height:330px;margin-top:8px}.shots img{width:min(42vw,220px);height:auto;align-self:flex-start;border:6px solid #0f1f35;border-radius:26px;aspect-ratio:1/2}.shots img+img{margin-top:32px}
h2{font-size:22px;margin:36px 0 12px;color:#1e3a5f}
.cards{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));padding:0;list-style:none;margin:28px 0 0}.cards li,details{background:#fff;border-radius:14px;padding:16px 18px;box-shadow:0 1px 3px #0f172a1a}.cards b{display:block;color:#1e3a5f;font-size:17px}
ol{padding-inline-start:22px}li{margin:4px 0}details{margin-top:10px}summary{font-weight:600;cursor:pointer}details p{margin:8px 0 0}
.end{text-align:center}.end .btn{background:#1e3a5f;color:#fff}.end .btn.two{background:#fff;color:#1e3a5f;box-shadow:inset 0 0 0 1px #1e3a5f}
footer{font-size:13px;color:#475569;padding-block:24px 40px;text-align:center}footer a,main a:not(.btn){color:#1d4ed8}
</style>
</head>
<body>
<div class="hero">
<a class="brand" href="./"><img src="./favicon.svg" alt="" width="40" height="40">חברותא</a>
<span class="chip">${p.chip}</span>
<h1>${p.card.join("<br>")}</h1>
<p>${p.lead}</p>
<div class="cta"><a class="btn" href="./">מתחילים בחינם</a><a class="btn two" href="./?demo=student">הצצה בלי להתחבר</a></div>
<div class="shots">${p.shots.map((s) => `<img src="./share/${s}.jpg" alt="${{ dash: "מסך היום שלי", sched: "בניית מערכת שעות", grades2: "ציונים לפי תואר", calendar: "יומן שבועי" }[s]} (נתוני דוגמה)" width="440" height="880">`).join("")}</div>
</div>
<main>
<ul class="cards">${p.items.map(([t, d]) => `<li><b>${t}</b>${d}</li>`).join("")}</ul>
<h2>איך מתחילים?</h2>
<ol>
${(p.steps ?? ["נכנסים, רצוי מהמחשב, ובוחרים קוד שמגן על המידע במכשיר.", "בוחרים מוסד ומתחברים ל-Moodle כרגיל. ב-Chrome וב-Edge הכי קל עם התוסף, ואפשר גם בלעדיו.", "את הטלפון מחברים אחר כך בסריקת QR מהמחשב."]).map((x) => `<li>${x}</li>`).join("\n")}
</ol>
<h2>שאלות שכדאי לשאול</h2>
<details><summary>מי רואה את המידע שלי?</summary><p>לחברותא אין שרת. הקורסים והציונים נשמרים במכשיר שלכם. ${p.password ?? "את סיסמת האוניברסיטה מקלידים רק בעמוד ההתחברות של המוסד"}. פוסטים בפיד הפתוח של קורס הם ציבוריים. <a href="./privacy.html">מדיניות הפרטיות</a></p></details>
<details><summary>כמה זה עולה?</summary><p>חינם. עוזר ה-AI הוא רשות, ועובד עם מפתח משלכם אצל Claude, ChatGPT או Gemini.</p></details>
<details><summary>זה רשמי?</summary><p>לא. חברותא היא פרויקט עצמאי של סטודנט, בקוד פתוח, ו${p.id === "msc" ? "היא לא שייכת לאף אוניברסיטה" : `היא לא שייכת ל${p.id === "technion" ? "טכניון" : p.who}`}. <a href="https://github.com/havruta-app/havruta-app.github.io">הקוד ב-GitHub</a></p></details>
<div class="cta end"><a class="btn" href="./">מתחילים בחינם</a><a class="btn two" href="./?demo=student">הצצה בלי להתחבר</a></div>
</main>
<footer><a href="./privacy.html">פרטיות</a> · <a href="./terms.html">תנאי שימוש</a> · <a href="https://www.instagram.com/havrutaapp/">אינסטגרם</a><br>התמונות מציגות נתוני דוגמה.</footer>
</body>
</html>
`;

fs.mkdirSync(path.join(PUB, "share"), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
// `off`: the page is not offered now, and its address leads to the app. Its texts stay here for when it is.
for (const p of pages.filter((p) => p.off)) fs.writeFileSync(path.join(PUB, `${p.id}.html`), `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=./">
<link rel="canonical" href="${SITE}">
<title>חברותא</title>
</head>
<body><p><a href="./">מעבר לחברותא</a></p></body>
</html>
`);
for (const p of [general, ...pages.filter((p) => !p.off)]) {
  await page.setContent(card(p)); await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())); });
  const over = await page.evaluate(() => [...document.querySelectorAll("h1,p,.f")].some((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().left < 510; }));
  const f = p === general ? path.join(PUB, "og-image.jpg") : path.join(PUB, "share", `${p.id}.jpg`);
  await page.screenshot({ path: f, type: "jpeg", quality: 86 });
  const kb = Math.round(fs.statSync(f).size / 1024);
  console.log(`${path.basename(f)} ${kb} KB${over ? "  ! text reaches the phones" : ""}`);
  if (kb > 200 || over) process.exitCode = 1;
  if (p !== general) {
    // A hyphen before an English word must not end a line ("ל-" / "Moodle").
    const [head, body] = html(p).split("<body>");
    fs.writeFileSync(path.join(PUB, `${p.id}.html`), head + "<body>" + body.replace(/([א-ת])-(?=[A-Z])/g, "$1‑"));
  };
}
await page.setViewportSize({ width: 440, height: 880 });
for (const n of new Set(pages.filter((p) => !p.off).flatMap((p) => p.shots))) {
  await page.setContent(`<body style="margin:0"><img src="${shot(n)}" style="width:440px;display:block">`); await page.evaluate(() => document.images[0].decode());
  await page.screenshot({ path: path.join(PUB, "share", `${n}.jpg`), type: "jpeg", quality: 78 });
}
await browser.close();
