/**
 * Course pages as Moodle returns them, and which items are lecture recordings. Written by hand.
 * An item: [name, type, address, is it a recording]. Types: url, lti, page, file (address = file name), folder, kalvidres.
 */
export type RecItem = [name: string, type: string, where: string, rec: 0 | 1];
export type RecCase = [section: string, items: RecItem[]];

export const DEV: RecCase[] = [
  ["שבוע 1", [["הרצאה 5 - וידאו", "url", "https://media.dept.ac.il/w/5", 1], ["מצגת הרצאה 5", "file", "lec5.pdf", 0], ["Lecture 3 video", "url", "https://drive.google.com/file/d/1", 1], ["סרטון הסבר", "url", "https://1drv.ms/v/s!abc", 1], ["דף תרגול 1", "url", "https://drive.google.com/file/d/2", 0]]],
  ["הקלטות תשפ״ז", [["הרצאה 1", "url", "https://drive.google.com/file/d/3", 1], ["הרצאה 2", "url", "https://drive.google.com/file/d/4", 1], ["תרגול 1", "url", "https://drive.google.com/file/d/5", 1], ["מצגת מסכמת", "file", "sum.pptx", 0], ["רשימת נושאים", "file", "topics.pdf", 0]]],
  ["כללי", [["סילבוס", "file", "syllabus.pdf", 0], ["הקלטות יעלו בהמשך", "page", "", 0], ["אתר הקורס הישן", "url", "https://old.ac.il/course", 0], ["פורום שאלות", "forum", "", 0], ["Course video library", "lti", "", 1]]],
  ["Recordings", [["Week 1", "url", "https://uni.sharepoint.com/:v:/s/abc", 1], ["Week 2", "url", "https://uni.sharepoint.com/:v:/s/abd", 1], ["Week 2 slides", "url", "https://uni.sharepoint.com/:p:/s/abe", 0]]],
  ["פרק 3", [["צפייה בהרצאה מהשנה שעברה", "url", "https://box.ac.il/v/1", 1], ["פתרון תרגיל 3", "file", "sol3.pdf", 0], ["קריאה: מאמר על רשתות", "url", "https://paper.org/x", 0], ["Watch before class", "url", "https://edu.example.org/clip/7", 1]]],
  ["שבוע 4", [["הרצאה 4 חלק א", "url", "https://youtu.be/a1", 1], ["הרצאה 4 חלק ב", "url", "https://youtu.be/a2", 1], ["הרצאה 4 חלק ג", "url", "https://player.uni.ac.il/a3", 1], ["Exercise 4", "url", "https://forms.gle/x", 0]]],
  ["חזרה למבחן", [["שיעור חזרה.mp4", "file", "review.mp4", 1], ["מבחן 2024", "file", "exam24.pdf", 0], ["פתרון מבחן מצולם", "url", "https://media.dept.ac.il/w/9", 1]]],
  ["זום", [["קישור לזום של ההרצאות", "url", "https://us02web.zoom.us/j/123", 0], ["הקלטת הרצאה 7", "url", "https://us02web.zoom.us/rec/share/7", 1]]],
];
export const HELD: RecCase[] = [
  ["סרטונים", [["מבוא", "url", "https://files.college.ac.il/x1", 1], ["נגזרות", "url", "https://files.college.ac.il/x2", 1], ["נוסחאות להדפסה", "file", "formulas.pdf", 0]]],
  ["Week 2", [["Recorded lecture 2", "url", "https://content.uni.edu/r/2", 1], ["Lecture 2 notes", "file", "l2.pdf", 0], ["Video assignment instructions", "file", "vid.docx", 0], ["VOD: tutorial 2", "url", "https://content.uni.edu/r/3", 1]]],
  ["הרצאות מוקלטות", [["שיעור 1", "url", "https://1drv.ms/v/a", 1], ["שיעור 2", "url", "https://1drv.ms/v/b", 1], ["דף נוסחאות", "url", "https://1drv.ms/b/c", 0]]],
  ["נושא 5", [["שיעור מוקלט - עצים", "url", "https://cdn.dept.ac.il/5", 1], ["שקפים - עצים", "url", "https://cdn.dept.ac.il/5s", 0], ["קוד לדוגמה", "file", "code.zip", 0], ["ויקיפדיה: עץ בינרי", "url", "https://he.wikipedia.org/wiki/x", 0]]],
  ["מעבדה", [["וידאו הדרכה למעבדה", "url", "https://lab.ac.il/m1", 1], ["הוראות בטיחות", "file", "safety.pdf", 0], ["הגשת סרטון הפרויקט", "assign", "", 0]]],
  ["הודעות", [["עדכון לגבי ההקלטות", "page", "", 0], ["לוח זמנים", "file", "schedule.xlsx", 0], ["צילומי הרצאות תשפ״ו", "url", "https://nas.ac.il/share", 1], ["lecture_08.webm", "file", "lecture_08.webm", 1]]],
];
/** Written after the scorer was finished; the first score is the honest one. */
export const FRESH: RecCase[] = [
  ["יחידה 1: מבוא", [["הרצאה 1 (הקלטה מ-2024)", "url", "https://campus.ac.il/r/11", 1], ["הרצאה 1 - שקופיות", "file", "u1.pptx", 0], ["תרגיל 1", "assign", "", 0], ["סרטון קצר: מהי נגזרת", "url", "https://drive.google.com/file/d/77", 1], ["דף תרגול 1", "url", "https://drive.google.com/file/d/78", 0], ["לינק לדרייב של הקורס", "url", "https://drive.google.com/drive/folders/9", 0]]],
  ["הרצאות", [["הרצאה 1", "url", "https://vod.college.ac.il/a", 1], ["הרצאה 2", "url", "https://vod.college.ac.il/b", 1], ["הרצאה 1 - סיכום", "file", "s1.pdf", 0], ["הרצאה 3", "file", "lecture3.pdf", 0]]],
  ["וידאו והקלטות", [["קורס 2023", "folder", "", 1], ["כיצד לצפות מהבית", "page", "", 0], ["תרגול 4", "url", "https://haifa-my.sharepoint.com/:v:/g/x", 1], ["כתובת להורדת התוכנה", "url", "https://www.mathworks.com/downloads", 0]]],
  ["Week 6 - Trees", [["Lecture 6 (recorded)", "url", "https://uni.cloud/x/6", 1], ["Recorded solutions to HW5", "url", "https://uni.cloud/x/5s", 1], ["Watch: rotations explained", "url", "https://example.edu/rot", 1], ["Class notes", "url", "https://uni.cloud/x/6n", 0], ["Record your attendance", "url", "https://forms.gle/abc", 0], ["Visualising AVL trees", "url", "https://visualgo.net/en/bst", 0]]],
  ["מידע כללי", [["נהלי הקלטה בקורס", "page", "", 0], ["קישור קבוע לזום", "url", "https://technion.zoom.us/my/prof", 0], ["הקלטות ההרצאות והתרגולים", "url", "https://panoptotech.cloud.panopto.eu/x", 1], ["אתר הספר", "url", "https://book.com", 0], ["וואטסאפ של הקורס", "url", "https://chat.whatsapp.com/1", 0]]],
  ["הכנה למבחן", [["פתרון מצולם של מועד א 2023", "url", "https://drive.google.com/file/d/5", 1], ["מועד א 2023", "url", "https://drive.google.com/file/d/6", 0], ["שיעור חזרה - צפייה ישירה", "url", "https://live.ac.il/1", 1], ["נוסחאון", "url", "https://drive.google.com/file/d/8", 0]]],
  ["Lab", [["Safety video (mandatory)", "url", "https://lab.edu/safety", 1], ["Lab 2 manual", "url", "https://lab.edu/2", 0], ["Video lab report template", "url", "https://docs.google.com/document/d/1", 0]]],
];
