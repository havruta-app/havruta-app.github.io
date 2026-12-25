// node scripts/social-v2/kit.mjs   Captions, alt text, story copy, upload notes and the offline preview hub.
import { OUT, ROOT, SOON } from "./env.mjs";
import fs from "node:fs";
import path from "node:path";
import { carousels, HANDLE, reelKit, SITE } from "./content.mjs";
import { reels } from "./reels.mjs";
const plain = (s) => s.replace(/\*/g, "").replace(/\n/g, " "), W = (f, s) => fs.writeFileSync(f, `${s.trim()}\n`);
const cap = (hook, body, ask, tags) => [hook, body, ask, `לנסות בלי הרשמה: הקישור בביו ${HANDLE}`, tags].join("\n\n");
const soonLine = SOON ? "המסכים מהעיצוב החדש, שיגיע בקרוב." : "";
const meta = (loc) => `Meta Business Suite ← Create post / Create reel
1. בוחרים גם Instagram וגם את עמוד הפייסבוק
2. מיקום: ${loc}
3. מדביקים כיתוב וטקסט חלופי
4. שומרים כטיוטה או מתזמנים. שום דבר לא עולה לבד`;
const items = [];
for (const c of carousels) {
  const dir = `carousels/${c.id}-${c.slug}`, d = path.join(OUT, dir); if (!fs.existsSync(d)) continue;
  const it = { key: `c${c.id}`, type: "carousel", id: c.id, name: c.name, hook: c.hook, adapted: c.adapted, dir, n: c.slides.length, soon: c.slides.some((s) => s.img) || ["11", "12"].includes(c.id),
    copy: { "כיתוב": cap(c.hook, c.body.join("\n") + (c.slides.some((s) => s.img) && !c.body.at(-1).includes("בקרוב") && soonLine ? `\n${soonLine}` : ""), c.ask, c.tags), "טקסט חלופי": c.slides.map((s, i) => `${i + 1}. ${[plain(s.t), s.a].filter(Boolean).join(" ").replace(/([^.?!])$/, "$1.")}`).join("\n"), "סטורי": `${c.story}\nמדבקת קישור: ${SITE}`, "העלאה": meta(c.loc) } };
  items.push(it); W(path.join(d, "caption.txt"), it.copy["כיתוב"]); W(path.join(d, "UPLOAD.md"), Object.entries(it.copy).map(([k, v]) => `## ${k}\n\n${v}`).join("\n\n"));
}
for (const r of reels) {
  const [hook, body, loc, tags, adapted] = reelKit[r.n], dir = `reels/${r.n}-${r.slug}`, d = path.join(OUT, dir), base = `reel-${r.n}-${r.slug}`; if (!fs.existsSync(d)) continue;
  const it = { key: `r${r.n}`, type: "reel", id: r.n, name: r.cover.map(plain).join(" "), hook, adapted, dir, base, ready: fs.existsSync(path.join(d, `${base}-voiced.mp4`)), soon: true,
    copy: { "כיתוב": cap(hook, body.includes("בקרוב") || !soonLine ? body : `${body}\n${soonLine}`, "שלחו לחבר שצריך את זה.", tags), "טקסט חלופי": `ריל של חברותא. ${r.lines.map((l) => plain(l.say)).join(" ")}`, "סטורי": `${hook}\nמשתפים את הריל לסטורי, עם מדבקת קישור: ${SITE}`, "העלאה": `${meta(loc)}\n5. תמונת שער: cover.png\n6. בגרסה בלי קריינות: מוסיפים מוזיקה מהספרייה של Instagram` } };
  items.push(it); W(path.join(d, "caption.txt"), it.copy["כיתוב"]); W(path.join(d, "UPLOAD.md"), Object.entries(it.copy).map(([k, v]) => `## ${k}\n\n${v}`).join("\n\n"));
}
const order = "r13 c01 r01 r02 c02 r12 c12 r05 c04 r04 c06 r11 c11 r06 c08 r09 c09 r08 c07 r07 c05 c10 r10 c03 r03".split(" "); items.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
W(path.join(OUT, "STRATEGY_NOTES.md"), `# הערות אסטרטגיה

מה ניצח עד היום: ״אפליקציה שלמה בלי שרת״ (כ-140 צפיות), ״כמה אני צריך במבחן״ (105), והפוסט ״כמה שרתים יש לנו: אפס״ (34). כל השאר מתחת ל-40.
מה משותף להם: מספר אחד גדול, ושאלה שהסטודנט כבר שואל. לכן כל פריט כאן נפתח בשאלה או במספר, ולא ב״הכירו את לוח הבקרה״.

המספרים קטנים. הם כיוון, לא הוכחה. אחרי 6 עד 8 העלאות כדאי להסתכל שוב על שמירות ושיתופים.

## לכל הפריטים

- ADAPTED: צולם העיצוב החדש ולא האתר החי, לבקשתך, עם הכיתוב הקטן ״${SOON || "העיצוב החדש · יגיע בקרוב"}״ על כל מסך.
- ADAPTED: נוספו 3 רילים (11 עד 13) ו-2 קרוסלות (11, 12) על מה שקיים רק בגרסה החדשה.
- אחרי פרסום הגרסה: \`SOCIAL_SOON="" node scripts/social-v2/render-carousels.mjs\` ואותו דבר ל-\`render-reels.mjs --all\` מוציאים את הכיתוב הזה. בקרוסלות 11, 12 וברילים 11 עד 13 ״בקרוב״ הוא חלק מהתסריט עצמו, וצריך לערוך אותו.
- דברים שמצוירים ולא מצולמים: מסך הנעילה עם ההתראה, אתר ה-Moodle הישן, חיבור ה-QR, תרשימי התוסף והסיסמה. מצב ההדגמה לא שולח התראות ולא סורק קוד אמיתי.
- [SKIP / NOT IN BRANCH]: אין. כל הפיצ׳רים מהרשימה קיימים בענף.

## קרוסלות

${carousels.map((c) => `- **${c.id} · ${c.name}**. ADAPTED: ${c.adapted}`).join("\n")}

## רילים

${reels.map((r) => `- **${r.n} · ${r.cover.map(plain).join(" ")}** ADAPTED: ${reelKit[r.n][4]}`).join("\n")}`);
const font = fs.readFileSync(path.join(ROOT, "node_modules/@fontsource-variable/rubik/files/rubik-hebrew-wght-normal.woff2")).toString("base64");
fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>חברותא: תוכן לאינסטגרם</title><style>
@font-face{font-family:R;font-weight:300 900;src:url(data:font/woff2;base64,${font}) format("woff2")}*{box-sizing:border-box;margin:0}body{font-family:R,system-ui,sans-serif;background:#0A1728;color:#EEF4FB;padding:28px 16px 80px;line-height:1.45}main{max-width:1160px;margin:auto}
h1{font-size:clamp(28px,5vw,44px);font-weight:900;line-height:1.1}h2{font-size:22px;font-weight:800}p{color:#B9C8DA;max-width:70ch}header{margin-bottom:26px;display:grid;gap:12px}nav{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
article{border-top:1px solid #24395A;padding:26px 0;display:grid;gap:14px}article.done{opacity:.5}.h{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;justify-content:space-between}.k{color:#F5C431;font-weight:700;font-size:15px}
.strip{display:flex;gap:10px;overflow-x:auto;padding-bottom:10px}.strip a{flex:none}.strip img{height:320px;width:auto;border-radius:10px;display:block}.v{display:flex;gap:14px;flex-wrap:wrap}.v figure{display:grid;gap:6px}.v video,.v img{height:430px;aspect-ratio:9/16;border-radius:12px;background:#11223A;display:block}figcaption{font-size:14px;color:#B9C8DA}
.b{display:flex;flex-wrap:wrap;gap:8px}button{font:600 15px R,system-ui;color:#EEF4FB;background:#16294A;border:1px solid #2E4A75;border-radius:10px;padding:11px 16px;min-height:44px;cursor:pointer}button:hover{background:#203A66}button[aria-pressed=true],button.ok{background:#F5C431;color:#0A1728;border-color:#F5C431}
:focus-visible{outline:3px solid #F5C431;outline-offset:2px}label{display:flex;gap:8px;align-items:center;font-weight:700;min-height:44px;cursor:pointer}input{width:20px;height:20px;accent-color:#F5C431}details{color:#B9C8DA}pre{white-space:pre-wrap;font:inherit;background:#11223A;border-radius:10px;padding:14px;margin-top:8px}</style>
<main><header><h1>תוכן לאינסטגרם</h1><p>לפי סדר העלאה מוצע. לוחצים על תמונה כדי לפתוח אותה בגודל מלא, מעתיקים את הטקסטים, ומעלים ידנית ב-Meta Business Suite. הדף הזה לא מפרסם כלום.</p><nav id="f"></nav><p id="c" aria-live="polite"></p></header><div id="l"></div></main><script>
const D=${JSON.stringify(items).replace(/</g, "\\u003c")},K="havruta.social2.done";let done={};try{done=JSON.parse(localStorage.getItem(K)||"{}")}catch{}
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e},$=(i)=>document.getElementById(i),arts=[];
const count=()=>$("c").textContent=Object.values(done).filter(Boolean).length+" מתוך "+D.length+" הועלו";
async function copy(b,x){try{await navigator.clipboard.writeText(x)}catch{const t=el("textarea",{value:x});document.body.append(t);t.select();document.execCommand("copy");t.remove()}const o=b.textContent;b.textContent="הועתק";b.classList.add("ok");setTimeout(()=>{b.textContent=o;b.classList.remove("ok")},1400)}
for(const [t,n] of [["","הכול"],["reel","רילים"],["carousel","קרוסלות"]]){const b=el("button",{textContent:n});b.setAttribute("aria-pressed",String(!t));b.onclick=()=>{for(const x of $("f").children)x.setAttribute("aria-pressed",String(x===b));for(const [a,d] of arts)a.hidden=!!t&&d.type!==t,a.style.display=a.hidden?"none":""};$("f").append(b)}
D.forEach((d,i)=>{const a=el("article",{className:done[d.key]?"done":""}),c=el("input",{type:"checkbox",checked:!!done[d.key]});c.onchange=()=>{done[d.key]=c.checked;try{localStorage.setItem(K,JSON.stringify(done))}catch{}a.classList.toggle("done",c.checked);count()};
a.append(el("div",{className:"h"},el("div",{},el("div",{className:"k",textContent:(i+1)+" · "+(d.type==="reel"?"ריל ":"קרוסלה ")+d.id}),el("h2",{textContent:d.name})),el("label",{},c,"הועלה")));
if(d.type==="carousel")a.append(el("div",{className:"strip"},...Array.from({length:d.n},(_,j)=>{const f=d.dir+"/slide-"+String(j+1).padStart(2,"0")+".png";return el("a",{href:f,target:"_blank"},el("img",{src:f,loading:"lazy",alt:"שקופית "+(j+1)}))})));
else a.append(el("div",{className:"v"},el("figure",{},el("img",{src:d.dir+"/cover.png",loading:"lazy",alt:"תמונת שער"}),el("figcaption",{textContent:"תמונת שער"})),...(d.ready?[["voiced","עם קריינות"],["clean","בלי קריינות"]].map(([k,n])=>el("figure",{},el("video",{src:d.dir+"/"+d.base+"-"+k+".mp4",controls:true,preload:"none",playsInline:true,poster:d.dir+"/cover.png"}),el("figcaption",{textContent:n}))):[])));
a.append(el("div",{className:"b"},...Object.entries(d.copy).map(([k,v])=>{const b=el("button",{textContent:"העתקת "+k});b.onclick=()=>copy(b,v);return b})),el("details",{},el("summary",{textContent:"לקרוא את הטקסטים"}),...Object.entries(d.copy).map(([k,v])=>el("pre",{textContent:k+"\\n\\n"+v}))),el("details",{},el("summary",{textContent:"מה שונה מהתכנית המקורית"}),el("p",{textContent:d.adapted})));arts.push([a,d]);$("l").append(a)});count();
</script></html>`);
console.log(`${items.length} items, ${items.filter((i) => i.ready).length} reels with video`);
