const he = navigator.language.startsWith("he");
const T = he ? {
  title: "חיבור Moodle לחברותא",
  body: "חברותא מבקשת טוקן גישה לאתר ה-Moodle הזה:",
  points: ["אם צריך, תתבקשו להתחבר ל-Moodle כרגיל, כולל דרך מערכת ההזדהות של המוסד.", "הטוקן יועבר רק ללשונית חברותא שביקשה אותו.", "התוסף לא שומר את הטוקן ולא שולח אותו לשום מקום אחר."],
  allow: "אישור והתחברות", cancel: "ביטול", expired: "הבקשה פגה. חזרו לחברותא ונסו שוב.", denied: "לא ניתנה הרשאה לאתר הזה.",
} : {
  title: "Connect Moodle to Havruta",
  body: "Havruta is asking for an access token for this Moodle site:",
  points: ["If needed, you'll log in to Moodle as usual, including your institution's SSO.", "The token goes only to the Havruta tab that asked for it.", "The extension doesn't keep the token or send it anywhere else."],
  allow: "Allow and log in", cancel: "Cancel", expired: "This request expired. Go back to Havruta and try again.", denied: "Permission for this site was not granted.",
};
document.documentElement.lang = he ? "he" : "en";
document.documentElement.dir = he ? "rtl" : "ltr";
const $ = (id) => document.getElementById(id);
const F = he ? {
  title: "הצגת הגשות בתוך חברותא",
  body: "חברותא מבקשת להביא קבצים שהוגשו באתר ה-Moodle הזה, כדי להציג אותם במסך הבדיקה:",
  points: ["רק קבצים שפותחים בחברותא, עם ההרשאות שיש לכם ב-Moodle.", "הקובץ עובר רק ללשונית חברותא שביקשה אותו.", "התוסף לא שומר קבצים ולא שולח אותם לשום מקום אחר."],
  allow: "אישור",
} : {
  title: "Show submissions inside Havruta",
  body: "Havruta is asking to bring submitted files from this Moodle site, to show them on the grading screen:",
  points: ["Only files you open in Havruta, with the access you already have in Moodle.", "A file goes only to the Havruta tab that asked for it.", "The extension doesn't keep files or send them anywhere else."],
  allow: "Allow",
};
function show(x) {
  $("title").textContent = x.title;
  $("body").textContent = x.body;
  $("allow").textContent = x.allow;
  $("points").replaceChildren(...x.points.map((p) => { const li = document.createElement("li"); li.textContent = p; return li; }));
}
$("cancel").textContent = T.cancel;

const id = new URLSearchParams(location.search).get("id");
const showError = (m) => { $("error").textContent = m; $("error").hidden = false; };

const req = await chrome.runtime.sendMessage({ type: "havruta:get-request", id });
show(req?.files ? F : T);
if (!req?.ok) {
  showError(T.expired);
  $("allow").disabled = true;
} else {
  $("site").textContent = req.siteUrl;
  $("allow").addEventListener("click", async () => {
    const origin = `${new URL(req.siteUrl).origin}/*`;
    const has = await chrome.permissions.contains({ origins: [origin] });
    const granted = has || (await chrome.permissions.request({ origins: [origin] }));
    if (!granted) return showError(T.denied);
    $("allow").disabled = true;
    const res = await chrome.runtime.sendMessage({ type: "havruta:launch", id });
    if (!res?.ok) showError(T.expired);
  });
}
$("cancel").addEventListener("click", () => chrome.runtime.sendMessage({ type: "havruta:cancel", id }));
