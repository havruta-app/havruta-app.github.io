// Writes the captions, upload notes, posting plan and the local dashboard for every reel that was rendered.
import fs from "node:fs";
import path from "node:path";
import { OUT, ROOT } from "./lib.mjs";
import { reels } from "./scripts.mjs";
import { captionOf, content, LINK, plan } from "./content.mjs";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
export function kit() {
  const ready = reels.filter((r) => fs.existsSync(path.join(OUT, `${r.n}-${r.slug}`, `reel-${r.n}-${r.slug}-clean.mp4`)));
  for (const r of ready) { const c = content[r.n], d = path.join(OUT, `${r.n}-${r.slug}`);
    fs.writeFileSync(path.join(d, "caption.txt"), captionOf(r.n) + "\n");
    fs.writeFileSync(path.join(d, "UPLOAD_INFO.md"), `# ${r.n} · ${r.cover.join(" ")}\n\n**מטרה:** ${c.goal}\n\n## כיתוב\n\n${captionOf(r.n)}\n\n## טקסט חלופי / מילות חיפוש\n\n${c.alt}\n\n## הגדרות העלאה\n\n- [ ] הקובץ: \`reel-${r.n}-${r.slug}-voiced.mp4\` (מדובב) או \`-clean.mp4\` (בלי דיבור)\n- [ ] קאבר: \`cover.png\`\n- [ ] מיקום: ${c.place}\n- [ ] נושאים: ${c.topics}\n- [ ] סאונד טרנדי: שקט ב-5–10% מתחת לדיבור, או 100% בגרסה הנקייה\n- [ ] שיתוף פעולה / למי לשלוח: ${c.collab}\n- [ ] איכות גבוהה מופעלת (הגדרות ← איכות מדיה)\n- [ ] גם בפייסבוק: לעמוד חברותא דרך Meta Business Suite (business.facebook.com), לא לפרופיל האישי\n\n## סטורי\n\n${c.story}\n\nסטיקר: ${c.sticker}\nקישור: ${LINK}\n`); }
  fs.writeFileSync(path.join(OUT, "UPLOAD_PLAN.md"), `# לוח העלאה\n\nשלושה רילים בשבוע, בסביבות 19:00–21:00.\n\n| # | ריל | יום | למה עכשיו |\n|---|---|---|---|\n${plan.map(([n, day, why], i) => `| ${i + 1} | ${n} ${reels.find((r) => r.n === n).cover.join(" ")} | שבוע ${Math.floor(i / 3) + 1}, יום ${day} | ${why} |`).join("\n")}\n\n## לנעוץ בראש לשונית הרילים\n\n01 (היכרות), 06 (שיתוף בלי הרשמה), 12 (פרטיות).\n\n## אחרי כל העלאה\n\n1. לשתף לסטורי עם הסטיקר שמופיע ב-UPLOAD_INFO.\n2. להעלות גם לעמוד חברותא בפייסבוק דרך Meta Business Suite.\n3. לענות לתגובות בשעה הראשונה.\n`);
  const order = plan.map(([n]) => ready.find((r) => r.n === n)).filter(Boolean), logo = fs.readFileSync(path.join(ROOT, "public/icon-512.png")).toString("base64"), T = (r, f) => fs.readFileSync(path.join(OUT, `${r.n}-${r.slug}`, f), "utf8");
  const copy = (id, label, text) => `<button class="cp" data-c="${esc(text)}" id="${id}">${label}</button>`;
  fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>חברותא · אולפן הרילים</title><style>
*{box-sizing:border-box;margin:0}body{font-family:Rubik,Heebo,"Segoe UI",Arial,sans-serif;background:linear-gradient(165deg,#11223A,#1E3C62) fixed;color:#fff;padding:28px 18px 80px;line-height:1.55}main{max-width:1120px;margin:auto}
header{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:26px}header img{width:56px;border-radius:14px}h1{font-size:28px}header p{color:#c6d4e6}header a{color:#7CC4FA;margin-inline-start:auto}
article{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:22px;padding:20px;margin-bottom:22px;display:grid;gap:22px;grid-template-columns:270px 210px minmax(0,1fr)}article.done{opacity:.55}
video{width:100%;aspect-ratio:9/16;border-radius:16px;background:#0b1628;display:block}.seg{display:flex;background:rgba(0,0,0,.28);border-radius:99px;padding:4px;margin-top:10px}.seg button{flex:1;border-radius:99px;background:none}.seg button[aria-pressed=true]{background:#F5C431;color:#11223A}
button{font:600 15px inherit;font-family:inherit;color:#fff;border:0;background:rgba(255,255,255,.13);border-radius:10px;padding:9px 13px;cursor:pointer;min-height:40px}button:hover{background:rgba(255,255,255,.22)}button:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid #7CC4FA;outline-offset:2px}
.cv{position:relative;aspect-ratio:9/16;border-radius:16px;overflow:hidden}.cv img{width:100%;height:100%;display:block}.cv i{position:absolute;inset-inline:0;top:50%;transform:translateY(-50%);box-shadow:0 0 0 999px rgba(5,12,24,.72);border:2px dashed #F5C431;display:none}.cv.a i{display:block;aspect-ratio:1}.cv.b i{display:block;aspect-ratio:4/5}
h2{font-size:22px;line-height:1.3;margin-bottom:6px}.m{color:#c6d4e6;font-size:15px;margin-bottom:12px}.row{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}pre{white-space:pre-wrap;font:inherit;background:rgba(0,0,0,.24);border-radius:12px;padding:14px;margin-top:8px;font-size:15px;overflow-wrap:anywhere}summary{cursor:pointer;padding:8px 0;font-weight:600}label{display:inline-flex;gap:8px;align-items:center;font-weight:700;color:#8CE0B0;padding:8px 0}input{width:20px;height:20px}.pin{background:#F5C431;color:#11223A;border-radius:99px;font-size:13px;font-weight:800;padding:2px 10px;margin-inline-start:8px}
@media(max-width:900px){article{grid-template-columns:1fr 1fr}article>div:last-child{grid-column:1/-1}}@media(max-width:520px){article{grid-template-columns:1fr}.cw{max-width:240px}}
</style><main><header><img src="data:image/png;base64,${logo}" alt=""><div><h1>אולפן הרילים של חברותא</h1><p>${order.length} רילים, לפי סדר ההעלאה המומלץ. <span id="cnt"></span></p></div><a href="../carousels-output/index.html" id="car">לקרוסלות ←</a></header>
${order.map((r, i) => { const c = content[r.n], d = `${r.n}-${r.slug}`, f = `${d}/reel-${d}`, v = fs.existsSync(path.join(OUT, `${f}-voiced.mp4`)), k = `r${r.n}`;
    return `<article id="${k}"><div><video controls playsinline preload="none" poster="${d}/cover.png" src="${f}-${v ? "voiced" : "clean"}.mp4"></video>${v ? `<div class="seg"><button aria-pressed="true" data-v="${f}-voiced.mp4">🎙️ מדובב</button><button aria-pressed="false" data-v="${f}-clean.mp4">🎵 נקי</button></div>` : ""}</div>
<div class="cw"><div class="cv"><img src="${d}/cover.png" alt="קאבר" loading="lazy"><i></i></div><div class="row"><button data-crop="a">1:1</button><button data-crop="b">4:5</button><button data-crop="">מלא</button></div></div>
<div><h2>${i + 1}. ${esc(r.cover.join(" "))}${["01", "06", "12"].includes(r.n) ? '<span class="pin">📌 לנעוץ</span>' : ""}</h2><p class="m">${esc(c.goal)} · 📍 ${esc(c.place)} · ${esc(c.topics)}</p><label><input type="checkbox" data-k="${k}">הועלה ✓</label>
<div class="row">${copy(k + "c", "📋 כיתוב", captionOf(r.n))}${copy(k + "t", "# האשטגים", c.tags)}${copy(k + "a", "🖼️ טקסט חלופי", c.alt)}${copy(k + "s", "📲 סטורי", `${c.story}\n${LINK}`)}${copy(k + "l", "📍 מיקום ונושאים", `${c.place}\n${c.topics}`)}</div>
<details><summary>הכיתוב המלא</summary><pre>${esc(captionOf(r.n))}</pre></details><details><summary>🎙️ התסריט עם זמנים, להקלטה בקול שלכם</summary><pre>${esc(T(r, "voiceover-script.txt"))}</pre></details></div></article>`; }).join("\n")}
</main><script>
const S="havruta-reels-done",g=()=>{try{return JSON.parse(localStorage.getItem(S))||{}}catch{return{}}};
const show=()=>{const d=g();let n=0;document.querySelectorAll("[data-k]").forEach(x=>{x.checked=!!d[x.dataset.k];n+=x.checked;x.closest("article").classList.toggle("done",x.checked)});document.getElementById("cnt").textContent="הועלו "+n+" מתוך ${order.length}"};show();
document.addEventListener("change",e=>{const k=e.target.dataset?.k;if(k){const d=g();d[k]=e.target.checked;localStorage.setItem(S,JSON.stringify(d));show()}});
document.addEventListener("click",async e=>{const b=e.target.closest("button");if(!b)return;if(b.dataset.c!==undefined){const s=b.textContent;try{await navigator.clipboard.writeText(b.dataset.c)}catch{const t=document.createElement("textarea");t.value=b.dataset.c;document.body.append(t);t.select();document.execCommand("copy");t.remove()}b.textContent="הועתק ✓";setTimeout(()=>b.textContent=s,1300)}
if(b.dataset.v){const v=b.closest("article").querySelector("video"),t=v.currentTime,p=!v.paused;v.src=b.dataset.v;v.addEventListener("loadedmetadata",()=>{v.currentTime=t;if(p)v.play()},{once:true});v.load();b.parentNode.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",x===b))}
if(b.dataset.crop!==undefined)b.closest("article").querySelector(".cv").className="cv "+b.dataset.crop});
</script></html>`);
  console.log(`kit: ${ready.length} reels, index.html ready`);
}
if (process.argv[1].endsWith("kit.mjs")) kit();
