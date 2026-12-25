import { isFirefox, phoneAccess } from "./webpush.js";

const he = navigator.language.startsWith("he"), q = new URLSearchParams(location.search), what = ["watch", "phone"].includes(q.get("for")) ? q.get("for") : "remind";
const HE = {
  remind: ["תזכורות גם כשחברותא סגורה", "התוסף יציג תזכורות להגשות שלכם, כל עוד הדפדפן פתוח.", "חברותא מעבירה לתוסף רק את שם המטלה, הקורס והמועד.", "הרשימה נשמרת בדפדפן הזה בלבד, וכל תזכורת נמחקת אחרי שהגיע זמנה."],
  watch: ["ציונים ומטלות חדשים ברקע", "התוסף ישאל את ה-Moodle שלכם פעם בחצי שעה אם יש משהו חדש, כל עוד הדפדפן פתוח.", "מפתח ה-Moodle נשמר בזיכרון בלבד ונמחק כשהדפדפן נסגר.", "ההתראה אומרת שהתפרסם ציון ובאיזה קורס, אף פעם לא את הציון עצמו."],
  phone: ["התראות לטלפון שלכם", "התוסף ישלח התראות מהמחשב הזה ישר לחברותא שבטלפון, דרך שירות ההתראות של הדפדפן בטלפון.", "ההתראות מוצפנות: השירות שמעביר אותן לא יכול לקרוא אותן.", "הכתובת של הטלפון נשמרת בדפדפן הזה בלבד."],
};
const EN = {
  remind: ["Reminders while Havruta is closed", "The extension will show reminders for your deadlines, as long as the browser is open.", "Havruta hands over only the name of the task, its course and its date.", "The list stays in this browser, and each reminder is erased once its time has come."],
  watch: ["New grades and assignments in the background", "The extension will ask your Moodle every half hour whether there is anything new, as long as the browser is open.", "The Moodle key is held in memory only and is gone when the browser closes.", "A notice says that a grade was published and in which course, never the grade itself."],
  phone: ["Notifications to your phone", "The extension will send notifications from this computer straight to Havruta on your phone, through the push service of the phone's browser.", "They are encrypted: the service that passes them on can't read them.", "The phone's address is kept in this browser only."],
};
const [title, body, ...points] = (he ? HE : EN)[what];
const T = { title, body, points: [...points, he ? "אפשר לכבות בכל רגע בהגדרות חברותא." : "You can turn this off at any time in Havruta's settings."],
  ...(he ? { allow: "אישור", cancel: "ביטול", denied: "לא ניתנה הרשאה." } : { allow: "Allow", cancel: "Cancel", denied: "The permission was not given." }) };
document.documentElement.lang = he ? "he" : "en";
document.documentElement.dir = he ? "rtl" : "ltr";
const $ = (id) => document.getElementById(id);
for (const k of ["title", "body", "allow", "cancel"]) $(k).textContent = T[k];
$("points").replaceChildren(...T.points.map((p) => { const li = document.createElement("li"); li.textContent = p; return li; }));
const tab = Number(q.get("tab"));
const done = (on) => chrome.runtime.sendMessage({ type: "havruta:reminders-answer", what, tab, on });
const wanted = what === "phone" ? phoneAccess(q.get("origin"), isFirefox(chrome.runtime)) : { permissions: ["notifications"] };
$("allow").addEventListener("click", async () => {
  // Straight from the click, with nothing awaited before it (Firefox).
  if (await chrome.permissions.request(wanted).catch(() => false)) return done(true);
  $("error").textContent = T.denied; $("error").hidden = false;
});
$("cancel").addEventListener("click", () => done(false));
