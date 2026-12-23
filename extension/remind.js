const he = navigator.language.startsWith("he");
const T = he ? {
  title: "תזכורות גם כשחברותא סגורה",
  body: "התוסף יציג תזכורות להגשות שלכם, כל עוד הדפדפן פתוח.",
  points: ["חברותא מעבירה לתוסף רק את שם המטלה, הקורס והמועד.", "הרשימה נשמרת בדפדפן הזה בלבד, וכל תזכורת נמחקת אחרי שהגיע זמנה.", "אפשר לכבות בכל רגע בהגדרות חברותא."],
  allow: "אישור", cancel: "ביטול", denied: "לא ניתנה הרשאה להתראות.",
} : {
  title: "Reminders while Havruta is closed",
  body: "The extension will show reminders for your deadlines, as long as the browser is open.",
  points: ["Havruta hands over only the name of the task, its course and its date.", "The list stays in this browser, and each reminder is erased once its time has come.", "You can turn this off at any time in Havruta's settings."],
  allow: "Allow", cancel: "Cancel", denied: "Notifications were not allowed.",
};
document.documentElement.lang = he ? "he" : "en";
document.documentElement.dir = he ? "rtl" : "ltr";
const $ = (id) => document.getElementById(id);
for (const k of ["title", "body", "allow", "cancel"]) $(k).textContent = T[k];
$("points").replaceChildren(...T.points.map((p) => { const li = document.createElement("li"); li.textContent = p; return li; }));
const tab = Number(new URLSearchParams(location.search).get("tab"));
const done = (on) => chrome.runtime.sendMessage({ type: "havruta:reminders-answer", tab, on });
$("allow").addEventListener("click", async () => {
  // Straight from the click, with nothing awaited before it (Firefox).
  if (await chrome.permissions.request({ permissions: ["notifications"] }).catch(() => false)) return done(true);
  $("error").textContent = T.denied; $("error").hidden = false;
});
$("cancel").addEventListener("click", () => done(false));
