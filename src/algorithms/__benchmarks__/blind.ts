/**
 * The set the tiny net is judged on. Written after the rules were finished and before the net's training examples, never
 * used for training. After its first score the rules were improved with what it showed, so its score today says less.
 * Same author as everything else here, so it is fair for comparing the two, not a promise about real mail.
 */
import type { MailCase } from "./mail";
import type { MsgCase } from "./messages";
import type { RecCase } from "./recordings";

export const MESSAGES: MsgCase[] = [
  // unusual ways to say it
  ["לבקשת הסטודנטים שינינו את מועד הבוחן, והוא יתקיים ב-14.1 במקום ב-7.1", ["M 7.1>14.1"]],
  ["עקב חתונה של המרצה לא ניפגש ביום שלישי הקרוב", ["C 29.12"]],
  ["הבוחן של 6.1 ירד מהפרק", ["C 6.1"]],
  ["תקבלו עוד ארבעה ימים להגשת תרגיל 3", ["E +96h"]],
  ["אפשר להגיש את תרגיל 2 עד 6.1 במקום 3.1", ["E 6.1"]],
  ["המועד האחרון להגשת הפרויקט זז קדימה ל-20.1", ["E 20.1"]],
  ["הציונים של הבוחן כבר באתר", ["G"]],
  ["אפשר לראות את ציוני תרגיל 4 במודל", ["G"]],
  ["ביום ראשון 3.1 ייערך בוחן קצר על פרק 2", ["N 3.1"]],
  ["נפגשים בזום ב-4.1 בשעה 19:00 לחזרה", ["N 4.1 19:00"]],
  ["אין הרצאה ב-5.1, השלמה תתואם בהמשך", ["C 5.1"]],
  ["המרצה חולה ולכן השיעור של מחר לא מתקיים", ["C 28.12"]],
  ["ההרצאה של 6.1 תועבר מראש ב-4.1 בשעה 10:00", ["M 6.1>4.1 10:00"]],
  ["הבחינה הוקדמה בשבוע, ותיערך ב-25.1", ["M ?>25.1"]],
  ["תאריך יעד מעודכן לתרגיל 5: 11.1 בשעה 23:59", ["E 11.1 23:59"]],
  ["נתנו לכם ארכה עד 8.1", ["E 8.1"]],
  ["פתחנו מחדש את תיבת ההגשה עד 9.1", ["E 9.1"]],
  ["מועד ג׳ ייקבע בהמשך", []],
  ["הפתרון של תרגיל 3 עלה לאתר", []],
  ["המצגת מ-22.12 עודכנה", []],
  ["בהרצאה ב-21.12 דיברנו על עצים", []],
  ["הרשימה נכונה ל-1.1", []],
  ["לא יהיו שינויים במועד המבחן ב-20.1", []],
  ["שעות הקבלה של דנה השבוע: יום שני 28.12 בשעה 12:00", ["N 28.12 12:00"]],
  ["The TA is sick, so there will be no recitation on January 5", ["C 5.1"]],
  ["You now have until January 9 to submit homework 3", ["E 9.1"]],
  ["We are giving everyone two more days for homework 2", ["E +48h"]],
  ["The quiz will take place a week later than planned, on January 14", ["M ?>14.1"]],
  ["Class on December 30 is off", ["C 30.12"]],
  ["You can now see your midterm grades", ["G"]],
  ["Marks for homework 2 have been released", ["G"]],
  ["Project presentations: January 17, 10:00", ["N 17.1 10:00"]],
  ["Slides from December 22 are up", []],
  ["Homework 4 is out", []],
  ["Lecture 9 will be recorded and not taught live", []],
  ["Submission box closes January 6 at 23:59", ["N 6.1 23:59"]],
];

export const MAIL: MailCase[] = [
  ["אינפי: תיקון בגיליון 4", "calc"], ["שאלות חזרה במבני נתונים", "ds"], ["מערכות הפעלה תרגיל רטוב 2 הארכה", "os"], ["Re: שאלה באלגברה", "lin"],
  ["הסתברות מ' - שיעור השלמה", "prob"], ["Physics 2: lab groups", "phys"], ["מד״ר שבוע 5", "ode"], ["הודעה", "ds", { from: "yoav.levi@uni.ac.il", preview: "ההרצאה מחר בזום" }],
  ["עדכון חשוב", "os", { name: "רן שפירא", preview: "תרגיל 3 נדחה" }], ["התמרת לפלס - סרטון", "ode"],
  ["שיעור פרטי באלגברה לינארית במחיר מבצע", null, { from: "tutor@shop.com" }], ["קורס פסיכומטרי: הסתברות וגאומטריה", null, { from: "info@psy.com" }],
  ["חשבונית חשמל לחודש דצמבר", null], ["דרושים: מפתחי מערכות הפעלה", null, { from: "jobs@company.com" }], ["סקר שביעות רצון מההוראה", null], ["Your data storage is almost full", null, { from: "no-reply@cloud.com" }],
  ["Physics colloquium: black holes", null], ["הנחה על ספר מבני נתונים", null, { from: "sale@books.com" }], ["מלגות לשנת תשפ״ז", null], ["אישור הרשמה לחדר כושר", null],
];

export const RECS: RecCase[] = [
  ["שבוע 8", [["הרצאה 8 בזום (הוקלטה)", "url", "https://x.ac.il/8", 1], ["הרצאה 8 pdf", "file", "h8.pdf", 0], ["הסרטון של המתרגלת", "url", "https://x.ac.il/8t", 1], ["סרטון תדמית של הפקולטה", "url", "https://x.ac.il/p", 0]]],
  ["מפגשים מצולמים", [["מפגש ראשון", "url", "https://y.ac.il/1", 1], ["מפגש שני", "url", "https://y.ac.il/2", 1], ["מצגת המפגש השני", "file", "p2.pptx", 0]]],
  ["כללי", [["איך צופים בהקלטות", "page", "", 0], ["פורום הקלטות", "forum", "", 0], ["כל ההקלטות של הסמסטר", "url", "https://y.ac.il/all", 1], ["בקשה להקלטת הרצאות (מילואים)", "url", "https://forms.gle/a", 0]]],
  ["Week 9", [["Lecture capture 9", "url", "https://z.edu/9", 1], ["Missed class? Watch it here", "url", "https://z.edu/9b", 1], ["Record your answers form", "url", "https://z.edu/f", 0], ["Video lecture slides", "file", "v9.pdf", 0]]],
  ["תרגולים", [["תרגול 3 - צפייה", "url", "https://w.ac.il/3", 1], ["תרגול 3 - דף שאלות", "file", "t3.pdf", 0], ["תרגול 4 - צפייה", "url", "https://w.ac.il/4", 1], ["כלי צפייה בקבצי CAD", "url", "https://w.ac.il/cad", 0]]],
];
