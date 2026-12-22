// Upload kit: caption, alt text, settings, stories and longer posts, the posting plan and the offline dashboard.
import fs from "node:fs";
import path from "node:path";
import { OUT, ROOT } from "./lib.mjs";
import { carousels, handle, order } from "./content.mjs";
import { plain } from "./slides.mjs";

const SITE = "https://havruta-app.github.io";
export const dirOf = (c) => path.join(OUT, `${c.id}-${c.slug}`);
const slideText = (s) => plain(s.t).replace(/\n/g, " ");
export const alts = (c) => c.slides.map((s, i) => `${i ? `שקופית ${i + 1}` : "חברותא, אפליקציית לימודים לסטודנטים עם Moodle"}: ${slideText(s)}. ${s.a}.`);
export const caption = (c) => `${c.hook}\n\n${c.bullets.join("\n")}\n\n${c.save}\n\nהקישור לניסיון חינם במצב הדגמה — בביו (${handle}) 🔗\n\n${c.tags}`;

export function writeKit(c) {
  const al = alts(c);
  fs.writeFileSync(path.join(dirOf(c), "caption.txt"), caption(c) + "\n");
  fs.writeFileSync(path.join(dirOf(c), "UPLOAD_INFO.md"), `# ${c.id} · ${c.name}

**מטרה:** ${c.goal}${c.pin ? "\n\n**📌 מומלץ לנעוץ בראש הפרופיל.**" : ""}

## כיתוב (להעתקה)

\`\`\`
${caption(c)}
\`\`\`

## טקסט חלופי לכל שקופית

${al.map((a, i) => `${i + 1}. ${a}`).join("\n")}

## הגדרות העלאה

- **מיקום:** ${c.loc}
- **נושאים (Topics):** ${c.topics.join(", ")}
- **שותף לפוסט (Collab):** ${c.collab}. מזמינים רק אחרי שביקשו וקיבלו אישור.
- **מוזיקה:** ${c.audio}
- **איכות:** להפעיל "Upload at highest quality" בהגדרות ← Media quality
- **פייסבוק:** לשתף לעמוד \`חברותא\` דרך Meta Business Suite (business.facebook.com), לא לפרופיל האישי

## סטורי

- **טקסט:** ${c.story[0]}
- **מדבקה:** ${c.story[1]}

## לינקדין / פייסבוק

${c.long}

${SITE}
`);
}

export function writePlan() {
  const by = Object.fromEntries(carousels.map((c) => [c.id, c])); const pins = order.filter((i) => by[i].pin);
  fs.writeFileSync(path.join(OUT, "UPLOAD_PLAN.md"), `# תכנית העלאה

קצב מוצע: 3 פוסטים בשבוע (ראשון, שלישי, חמישי בערב). ${order.length} קרוסלות הן בערך 5 שבועות.
הסדר מחליף בין כלי לימוד, קהילה ואמון, כדי שהפרופיל לא ייראה כמו רשימת פיצ׳רים.

| # | קרוסלה | למה עכשיו |
|---|---|---|
${order.map((id, i) => `| ${i + 1} | [${id} · ${by[id].name}](${id}-${by[id].slug}/UPLOAD_INFO.md)${by[id].pin ? " 📌" : ""} | ${by[id].goal} |`).join("\n")}

## 📌 שלושה לנעיצה

${pins.map((id) => `- ${id} · ${by[id].name}`).join("\n")}

## טיפים

- אם עונת הרישום מתקרבת, מקדימים את 05. אם תקופת המבחנים כאן, מקדימים את 03 ו-07.
- אם יש ריל מוכן על אותו נושא, מעלים אותו 2–3 ימים אחרי הקרוסלה, לא באותו יום.
- עונים לכל תגובה בשעה הראשונה, ומשתפים את הפוסט לסטורי עם המדבקה שבערכה.
- 14 ו-13 עובדים מצוין גם בלינקדין.
- לוגואים של אוניברסיטאות לא מופיעים, ותיוג מיקום אינו חסות. לא כותבים שמוסד ממליץ על חברותא.
`);
}

export function writeIndex(ready) {
  const list = order.map((id) => carousels.find((c) => c.id === id)).filter((c) => ready.includes(c.id));
  const data = list.map((c) => ({ id: c.id, dir: `${c.id}-${c.slug}`, name: c.name, goal: c.goal, pin: !!c.pin, n: c.slides.length, copy: { "📋 כיתוב": caption(c), "♿ טקסט חלופי": alts(c).join("\n"), "# האשטגים": c.tags, "📍 מיקום ונושאים": `${c.loc}\n${c.topics.join(", ")}`, "⭕ סטורי": c.story.join("\n"), "💼 לינקדין": `${c.long}\n\n${SITE}` } }));
  const font = fs.readFileSync(path.join(ROOT, "node_modules/@fontsource-variable/rubik/files/rubik-hebrew-wght-normal.woff2")).toString("base64");
  fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>קרוסלות חברותא</title><style>
@font-face{font-family:R;font-weight:300 900;src:url(data:font/woff2;base64,${font}) format("woff2")}
*{box-sizing:border-box;margin:0}body{font-family:R,system-ui,sans-serif;background:linear-gradient(165deg,#11223A,#1E3C62) fixed;color:#EEF4FB;padding:24px 16px 80px}main{max-width:1180px;margin:auto}
h1{font-size:30px;font-weight:900}header{display:flex;flex-wrap:wrap;gap:8px 20px;align-items:baseline;margin-bottom:24px}header span{color:#C5D3E5}
article{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:20px;padding:18px;margin-bottom:18px}article.done{opacity:.55}
.h{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;justify-content:space-between}h2{font-size:19px}p{color:#C5D3E5;margin:6px 0 14px;font-size:15px}
.strip{display:flex;gap:10px;overflow-x:auto;padding-bottom:10px}.strip a{flex:none}.strip img{height:290px;aspect-ratio:4/5;border-radius:12px;display:block}
.b{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}button{font:600 15px R,system-ui;color:#fff;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:11px 15px;cursor:pointer}button:hover{background:rgba(255,255,255,.2)}button.ok{background:#F5C431;color:#11223A}
:focus-visible{outline:3px solid #F5C431;outline-offset:2px}label{display:flex;gap:8px;align-items:center;font-weight:700;padding:8px 0;cursor:pointer}input{width:20px;height:20px;accent-color:#F5C431}</style>
<main><header><h1>קרוסלות חברותא</h1><span id="c"></span><span>לפי סדר ההעלאה. לחיצה על שקופית פותחת אותה בגודל מלא.</span></header><div id="l"></div></main><script>
const D=${JSON.stringify(data).replace(/</g, "\\u003c")};const K="havruta.carousels.done";let done={};try{done=JSON.parse(localStorage.getItem(K)||"{}")}catch{}
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
const count=()=>c.textContent=Object.values(done).filter(Boolean).length+" מתוך "+D.length+" הועלו";
async function copy(b,x){try{await navigator.clipboard.writeText(x)}catch{const t=el("textarea",{value:x});document.body.append(t);t.select();document.execCommand("copy");t.remove()}const o=b.textContent;b.textContent="✓ הועתק";b.classList.add("ok");setTimeout(()=>{b.textContent=o;b.classList.remove("ok")},1400)}
for(const d of D){const a=el("article",{className:done[d.id]?"done":""});const i=el("input",{type:"checkbox",checked:!!done[d.id]});i.onchange=()=>{done[d.id]=i.checked;try{localStorage.setItem(K,JSON.stringify(done))}catch{}a.classList.toggle("done",i.checked);count()};
a.append(el("div",{className:"h"},el("h2",{textContent:(d.pin?"📌 ":"")+d.id+" · "+d.name}),el("label",{},i,"הועלה ✓")),el("p",{textContent:d.goal}),el("div",{className:"strip"},...Array.from({length:d.n},(_,j)=>{const f=d.dir+"/"+String(j+1).padStart(2,"0")+".png";return el("a",{href:f,target:"_blank"},el("img",{src:f,loading:"lazy",alt:"שקופית "+(j+1)}))})),el("div",{className:"b"},...Object.entries(d.copy).map(([n,x])=>{const b=el("button",{type:"button",textContent:n});b.onclick=()=>copy(b,x);return b})));l.append(a)}count();</script></html>`);
}
