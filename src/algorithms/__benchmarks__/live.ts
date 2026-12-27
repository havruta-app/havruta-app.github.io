/**
 * What went wrong with real semester messages (names and courses replaced), with variations. Unlike the other sets each
 * case has its own sending time, because "tomorrow" and "the 27th" depend on it. All written before the rules for them.
 * Labels: N new, M moved, C cancelled, E more time, U a change to a class that stays (sub, room, time). "<11:30" is a cutoff,
 * "14:30-16:30" a real range, "27.12-30.12" several days, "+7d" put off without a date, "alt" an optional alternative.
 */
export type LiveCase = [sent: string, text: string, want: string[], subject?: string];
const SUN20 = "2026-12-20T10:00", SUN27 = "2026-12-27T10:00", MON28 = "2026-12-28T10:00";

/** The rules were written with these in sight. */
export const LIVE: LiveCase[] = [
  // Oral exam: a range of days in the week after, no hour. It used to become an all-day task for today.
  [SUN20, "נפתחה הרשמה לבחינה בעל פה על תרגיל רטוב 2... הבחינה תתקיים בשבוע שאחרי, בין ה-27 ל-30", ["N 27.12-30.12"]],
  [SUN20, "היום נפתחה ההרשמה לבחינה בעל פה על תרגיל רטוב 2. הבחינה תתקיים בשבוע שאחרי, בין ה-27 ל-30.", ["N 27.12-30.12"]],
  [MON28, "הבחינות בעל פה יתקיימו בין 3 ל-6 בינואר", ["N 3.1-6.1"]],
  [MON28, "הבחינה תתקיים בין ה-3 ל-6", ["N 3.1-6.1"]],
  [SUN20, "המבחנים בעל פה ייערכו ב-27–30.12", ["N 27.12-30.12"]],
  [SUN20, "הבחינות בעל פה יתקיימו מה-27 עד ה-30", ["N 27.12-30.12"]],
  [SUN20, "הבחינות יתקיימו בתאריכים 27-30.1", ["N 27.1-30.1"]],
  [SUN20, "הגנות על הפרויקט, מפגשים מיום א׳ עד יום ד׳ בשבוע הבא", ["N 27.12-30.12"]],
  [SUN20, "Oral exams will be held between January 3 and January 6", ["N 3.1-6.1"]],
  [SUN20, "נפתחה הרשמה לבחינה בעל פה", []],
  // A cancelled lecture, and one that may be attended instead. The alternative used to win, today at 2:30 in the night.
  [SUN27, "ביטול הרצאה של ד״ר כהן מחר. ניתן להגיע להרצאה של פרופ׳ לוי שתתקיים ב-2:30 עד 4:30", ["C 28.12 alt 14:30-16:30"]],
  [SUN27, "ההרצאה של מחר בוטלה, ניתן להגיע להרצאה של פרופ׳ לוי שתתקיים ב-2:30 עד 4:30", ["C 28.12 alt 14:30-16:30"]],
  [SUN27, "ניתן להגיע להרצאה של פרופ׳ לוי שתתקיים היום ב-2:30 עד 4:30", ["C 28.12 alt 14:30-16:30"], "ביטול הרצאה במערכות לומדות מחר"],
  [SUN27, "התרגול ביום שלישי מבוטל. לחלופין אפשר להצטרף לתרגול ביום רביעי בשעה 4", ["C 29.12 alt 16:00"]],
  [SUN27, "Tomorrow's lecture is cancelled. You may attend Prof. Levy's lecture on Wednesday at 2:30", ["C 28.12 alt 14:30"]],
  [SUN27, "ההרצאה ביום שלישי בוטלה, מי שמעוניין יכול להצטרף לקבוצה השנייה מ-1 עד 3", ["C 29.12 alt 13:00-15:00"]],
  // Another teacher, another room, another hour: the class stays.
  [SUN27, "עבור סטודנטים שהולכים לתרגול של ימי שני מחר, 28, דני לא יוכל להגיע לתרגול ויוסי יחליף אותו", ["U sub 28.12"]],
  [SUN27, "בתרגול ביום שלישי יהיה מתרגל מחליף", ["U sub 29.12"]],
  [SUN27, "ההרצאה מחר תועבר על ידי מרצה מחליפה", ["U sub 28.12"]],
  [SUN27, "Dana will substitute for Tom in the tutorial tomorrow", ["U sub 28.12"]],
  [SUN27, "השיעור מחר עבר לחדר 302", ["U room 28.12"]],
  [SUN27, "ההרצאה ביום רביעי תתקיים בזום", ["U room 30.12"]],
  [SUN27, "The lecture on Tuesday has moved to room 204", ["U room 29.12"]],
  [SUN27, "התרגול ביום שלישי הוקדם ל-9:30", ["U time 29.12 9:30"]],
  [SUN27, "התרגול הוקדם לשעה 2", ["U time - 14:00"]],
  // An hour after "until" is where it ends.
  [SUN27, "מועד ההגשה הוא יום ה׳ לתרגיל בית 5 באתר הקורס, עד 11:30", ["N 31.12 <11:30"]],
  [SUN27, "הגשה עד יום שני לתרגיל בית", ["N 28.12"]],
  [SUN27, "יש להגיש את תרגיל 3 עד יום רביעי בשעה 11:30", ["N 30.12 <11:30"]],
  [SUN27, "יש להגיש את הדוח ביום רביעי, לא יאוחר מ-12:00", ["N 30.12 <12:00"]],
  [SUN27, "להגיש את תרגיל בית 6 עד 12.1 בשעה 12:00", ["N 12.1 <12:00"]],
  [SUN27, "Homework 3 is due Thursday by 11:30", ["N 31.12 <11:30"]],
  [SUN27, "ההגשה של תרגיל 4 נדחתה ליום חמישי עד 4:30", ["E 31.12 <16:30"]],
  [SUN27, "תרגול השלמה ביום רביעי מ-10:30 עד 12:30", ["N 30.12 10:30-12:30"]],
  [SUN27, "המבחן ביום חמישי בשעה 4", ["N 31.12 16:00"]],
  [SUN27, "The review session is on Tuesday at 2:30", ["N 29.12 14:30"]],
  [SUN27, "ההגשה עד 2:00 לפנות בוקר ביום רביעי", ["N 30.12 <2:00"]],
  // Put off, without a date.
  [SUN27, "המבחן נדחה לשבוע הבא", ["M +7d"]],
  [SUN27, "ההרצאה נדחתה בשבוע", ["M +7d"]],
  [SUN27, "ההרצאה של 5.1 נדחתה לשבוע הבא", ["M 5.1>12.1"]],
  [SUN27, "הגשת תרגיל 3 נדחתה לשבוע הבא", ["E +7d"]],
  [SUN27, "The quiz has been postponed to next week", ["M +7d"]],
  // Nothing dated: nothing for the calendar.
  [SUN27, "חשוב להגיש את התרגילים בזמן", []],
  [SUN27, "בתרגיל 3 יש לפתור שאלות בין 27 ל-30", []],
  [SUN27, "בין 25 ל-30 סטודנטים נרשמו לתרגול", []],
];

/** Written together with the set above, scored for the first time only when the rules were finished. */
export const LIVE_SEALED: LiveCase[] = [
  [SUN20, "הצגות הפרויקטים ייערכו בין ה-28 ל-31 לחודש", ["N 28.12-31.12"]],
  [MON28, "נקיים בחינות בעל פה בשבוע שאחרי, מה-4 עד ה-7", ["N 4.1-7.1"]],
  [MON28, "ימי ההגנה: 10-12.1, הבחינה בעל פה בחדר 4", ["N 10.1-12.1"]],
  [SUN20, "Project presentations: January 11-13, attendance at your exam slot is required", ["N 11.1-13.1"]],
  [SUN27, "לצערי אני חולה ואין הרצאה מחר. מי שרוצה יכול להצטרף להרצאה המקבילה ב-12:30", ["C 28.12 alt 12:30"]],
  [SUN27, "שיעור מחר מבוטל, אתם מוזמנים להגיע לקבוצה של גלית ביום חמישי ב-3:30", ["C 28.12 alt 15:30"]],
  [SUN27, "No tutorial tomorrow. Alternatively, join group 12 on Wednesday from 1:30 to 3:30", ["C 28.12 alt 13:30-15:30"]],
  [SUN27, "נועה תחליף את עומר בתרגול של יום רביעי", ["U sub 30.12"]],
  [SUN27, "שינוי כיתה: ההרצאה ביום ג׳ תהיה באולם 1", ["U room 29.12"]],
  [SUN27, "התרגול של מחר עובר לזום", ["U room 28.12"]],
  [SUN27, "ההרצאה מחר תתחיל ב-11:00 במקום ב-10:30", ["U time 28.12 11:00"]],
  [SUN27, "The tutorial tomorrow will start at 3 instead of 2", ["U time 28.12 15:00"]],
  [SUN27, "גיליון 6 להגשה עד מחר ב-1:30", ["N 28.12 <13:30"]],
  [SUN27, "אנא הגישו את העבודה לפני 10:00 ביום ראשון 3.1", ["N 3.1 <10:00"]],
  [SUN27, "Submit your lab report before 17:00 on January 5", ["N 5.1 <17:00"]],
  [SUN27, "שעת הקבלה ביום ב׳ מ-2 עד 3", ["N 28.12 14:00"]],
  [SUN27, "הבוחן יידחה בשבוע", ["M +7d"]],
  [SUN27, "Homework 2 is postponed by a week", ["E +7d"]],
  [SUN27, "הבוחן יחזור על חומר משבוע שעבר", []],
  [SUN27, "התרגיל נבדק על ידי בודק מחליף", []],
];
