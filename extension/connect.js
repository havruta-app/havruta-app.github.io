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
const C = he ? {
  title: "פתיחת קבצים מוצפנים בחברותא",
  body: "חברותא מבקשת להוריד קבצים ששותפו בקבוצות הלימוד מהכתובת הזו של Google Drive:",
  points: ["רק קבצים שפותחים בחברותא, ובלי ההתחברות שלכם ל-Google.", "הקובץ עובר מוצפן ללשונית חברותא, ונפתח רק בה.", "התוסף לא שומר קבצים ולא שולח אותם לשום מקום אחר."],
  allow: "אישור",
} : {
  title: "Open encrypted files in Havruta",
  body: "Havruta is asking to download files shared in your study groups from this Google Drive address:",
  points: ["Only files you open in Havruta, and without your Google login.", "The file reaches the Havruta tab encrypted, and opens only there.", "The extension doesn't keep files or send them anywhere else."],
  allow: "Allow",
};
const P = he ? {
  title: "חיבור מערכת של המוסד לחברותא",
  body: "חברותא מבקשת לקרוא את מועדי ההגשה מהעמודים שבחרתם באתר הזה:",
  points: ["הקריאה נעשית עם ההתחברות שכבר יש לכם בדפדפן. הסיסמה לא נקראת ולא נשמרת.", "לחברותא עוברים רק שם המטלה, המועד והקישור.", "אפשר לנתק בכל רגע במסך הקמפוס בחברותא."],
  allow: "אישור",
} : {
  title: "Connect a university system to Havruta",
  body: "Havruta is asking to read deadlines from the pages you chose on this site:",
  points: ["It uses the login you already have in this browser. Your password is never read or kept.", "Only the name of the task, its date and its link go to Havruta.", "You can disconnect at any time on the Campus screen in Havruta."],
  allow: "Allow",
};
const S = he ? {
  title: "חיבור Moodle דרך ההתחברות שבדפדפן",
  body: "אתר ה-Moodle הזה לא נותן מפתח לאפליקציות. חברותא מבקשת לקרוא ממנו עם ההתחברות שכבר יש לכם בדפדפן:",
  points: [
    "קריאה בלבד: קורסים, חומרים, מועדים, הודעות וציונים שלכם. שום דבר לא מוגש ולא משתנה.",
    "הסיסמה והעוגיות לא נקראות ולא נשמרות. המידע עובר רק ללשונית חברותא במחשב הזה.",
    "כדי שלא תתנתקו, התוסף פונה לאתר הזה מדי פעם, ולפעמים פותח לרגע לשונית שלו ברקע. אפשר לכבות בהגדרות חברותא.",
    "אם באתר יש בכל זאת מפתח אפליקציה על שמכם, חברותא תשתמש בו במקום.",
  ],
  allow: "אישור והתחברות",
} : {
  title: "Connect Moodle through this browser's login",
  body: "This Moodle site gives no key to apps. Havruta is asking to read it with the login you already have in this browser:",
  points: [
    "Read only: your courses, materials, deadlines, messages and grades. Nothing is submitted or changed.",
    "Your password and cookies are never read or kept. The information goes only to the Havruta tab on this computer.",
    "To keep you logged in, the extension contacts this site now and then, and sometimes opens a tab of it in the background for a moment. You can turn that off in Havruta's settings.",
    "If the site does have an app key in your name, Havruta uses that instead.",
  ],
  allow: "Allow and log in",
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
show(req?.session ? S : req?.portal ? P : req?.cloud ? C : req?.files ? F : T);
if (!req?.ok) {
  showError(T.expired);
  $("allow").disabled = true;
} else {
  $("site").textContent = req.siteUrl;
  $("allow").addEventListener("click", async () => {
    const origin = `${new URL(req.siteUrl).origin}/*`;
    // Asked at once, with nothing awaited before it: Firefox allows this only straight from the click. Already granted = yes.
    const granted = await chrome.permissions.request({ origins: [origin] }).catch(() => false);
    if (!granted) return showError(T.denied);
    $("allow").disabled = true;
    const res = await chrome.runtime.sendMessage({ type: "havruta:launch", id });
    if (!res?.ok) showError(T.expired);
  });
}
$("cancel").addEventListener("click", () => chrome.runtime.sendMessage({ type: "havruta:cancel", id }));
