/**
 * Written before the last round of work on the rules, which was done without looking at what it got wrong; its score after
 * that round (63.2% for messages) is the honest one. Only then were its misses read and fixed, and since then it only guards
 * against regressions.
 */
import type { MailCase } from "./mail";
import type { MsgCase } from "./messages";
import type { RecCase } from "./recordings";

export const MESSAGES: MsgCase[] = [
  ["שלום לכולם, הבוחן שהיה אמור להיות ב-4.1 יתקיים בסופו של דבר ב-11.1 בשעה 17:00", ["M 4.1>11.1 17:00"]],
  ["המרצה בחו״ל ולכן אין שיעור ב-10.1", ["C 10.1"]],
  ["מתרגיל 3 ואילך ההגשה בזוגות", []],
  ["תרגיל 6: אפשר להגיש עד 14.1 ולא עד 11.1 כמו שנכתב", ["E 14.1"]],
  ["ציון הבוחן מופיע אצלכם במודל", ["G"]],
  ["התפנו מקומות לסיור ב-7.1 בשעה 11:00, נא להירשם", ["N 7.1 11:00"]],
  ["הפגישה איתי ב-3.1 לא תצא לפועל", ["C 3.1"]],
  ["בגלל העומס נקבל את הדוחות עד 18.1", ["E 18.1"]],
  ["הבוחן בשבוע הבא יעסוק בנגזרות", []],
  ["הועלו הקלטות מ-20.12 ומ-22.12", []],
  ["תזכורת, מחר בוחן ב-10:00", ["N 28.12 10:00"]],
  ["ההרצאה האחרונה תהיה ב-24.1", ["N 24.1"]],
  ["אנחנו מזיזים את התרגול של 5.1 ל-7.1 בשעה 12:30", ["M 5.1>7.1 12:30"]],
  ["תוצאות בוחן האמצע פורסמו, ממוצע 78", ["G"]],
  ["לא תתקיים קבלת קהל ב-30.12", ["C 30.12"]],
  ["המבחן נשאר ב-20.1 למרות השמועות", []],
  ["Heads up: lab moved from January 4 to January 6", ["M 4.1>6.1"]],
  ["I won't be holding office hours on December 31", ["C 31.12"]],
  ["Homework 5 deadline is now January 13", ["E 13.1"]],
  ["Your quiz scores have been uploaded", ["G"]],
  ["The guest lecture is on January 11 at 14:00", ["N 11.1 14:00"]],
  ["The final stays on January 20", []],
  ["Please hand in the report no later than January 8", ["N 8.1"]],
  ["Because of the strike there will be no lab on January 7", ["C 7.1"]],
];
export const MAIL: MailCase[] = [
  ["אלגברה: פתרון הבוחן", "lin"], ["שיעור השלמה במדר", "ode"], ["הודעת מערכת: גיבוי הושלם", null], ["os hw3 clarification", "os"], ["סטטיסטיקה והסתברות לכולם - קורס מקוון", null, { from: "promo@courses.com" }],
  ["עצי AVL ותורי עדיפויות", "ds"], ["חדוא - השלמת הרצאה", "calc"], ["כרטיסים למסיבת סוף סמסטר", null], ["Physics 2 quiz solutions", "phys"], ["דרוש מורה למתמטיקה", null],
];
export const RECS: RecCase[] = [
  ["שבוע 11", [["הרצאה 11 - קישור לצפייה", "url", "https://a.ac.il/11", 1], ["הרצאה 11 - קישור למצגת", "url", "https://a.ac.il/11p", 0], ["תרגול 11 מוקלט", "url", "https://a.ac.il/11t", 1], ["תוכנת הקלטה מומלצת", "url", "https://a.ac.il/soft", 0]]],
  ["Module 4", [["Lecture 4 video part 1", "url", "https://b.edu/4a", 1], ["Lecture 4 reading", "url", "https://b.edu/4r", 0], ["Upload your video here", "url", "https://b.edu/up", 0], ["Recording: guest talk", "url", "https://b.edu/g", 1]]],
];
