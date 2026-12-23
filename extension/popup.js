const he = navigator.language.startsWith("he"), lang = he ? "he-IL" : "en-GB", $ = (id) => document.getElementById(id);
document.documentElement.lang = he ? "he" : "en";
document.documentElement.dir = he ? "rtl" : "ltr";
$("title").textContent = he ? "חברותא" : "Havruta";
$("open").textContent = he ? "פתיחת חברותא" : "Open Havruta";
$("check").textContent = he ? "בדיקה עכשיו" : "Check now";
const intro = he
  ? "פתחו בחברותא את 'חיבור מוסד לימודים' ולחצו 'קבלת טוקן אוטומטית'. התוסף יעשה את השאר."
  : "In Havruta, open 'Connect an institution' and click 'Get token automatically'. The extension does the rest.";
const when = (ms) => new Date(ms).toLocaleString(lang, { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
const go = async (route) => { const r = await chrome.runtime.sendMessage({ type: "havruta:popup", open: route }).catch(() => null); if (!r?.ok) await chrome.tabs.create({ url: `https://havruta-app.github.io/${route}` }); window.close(); };

function render(s) {
  const next = s?.next ?? [];
  $("body").textContent = next.length ? (he ? "ההגשות הקרובות" : "Coming up") : s?.remind ? (he ? "אין הגשות קרובות." : "Nothing coming up.") : intro;
  $("next").hidden = !next.length;
  $("next").replaceChildren(...next.map((r) => {
    const li = document.createElement("li"), b = document.createElement("button"), name = document.createElement("b"), sub = document.createElement("span");
    name.textContent = r.title; sub.textContent = [when(r.due), r.body].filter(Boolean).join(" · ");
    b.append(name, sub); b.addEventListener("click", () => void go(r.route)); li.append(b);
    return li;
  }));
  $("check").hidden = !s?.watching;
  $("state").hidden = !s?.watch;
  $("state").textContent = !s?.watch ? "" : !s.watching
    ? (he ? "הבדיקה ברקע מחכה: פתחו את חברותא פעם אחת אחרי שהדפדפן נפתח." : "Background checks are waiting: open Havruta once after starting the browser.")
    : s.checkedAt ? (he ? `Moodle נבדק: ${when(s.checkedAt)}` : `Moodle checked: ${when(s.checkedAt)}`) : (he ? "הבדיקה הראשונה תרוץ בדקות הקרובות." : "The first check runs in the next few minutes.");
}
const ask = (m = {}) => chrome.runtime.sendMessage({ type: "havruta:popup", ...m }).then(render, () => render(null));
$("open").addEventListener("click", () => void go("#/"));
$("check").addEventListener("click", async () => { $("check").disabled = true; await ask({ check: true }); $("check").disabled = false; });
void ask();
