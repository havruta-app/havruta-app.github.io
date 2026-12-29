import { describe, expect, it } from "vitest";
import { KB } from "../src/help/kb";
import { HelpIndex, lev, normalize, variants } from "../src/help/search";

const he = new HelpIndex(KB, "he"), en = new HelpIndex(KB, "en");
const top = (ix: HelpIndex, q: string) => ix.search(q).hits[0]?.a.id;

describe("help search", () => {
  it("normalises final letters and niqqud", () => {
    expect(normalize("שָׁלוֹם")).toBe("שלומ");
    expect(normalize("ציונים!")).toBe("ציונימ");
  });
  it("takes Hebrew prefixes off longer words only", () => {
    expect(variants("והציונים")).toContain("ציונים");
    expect(variants("בקבוצה")).toContain("קבוצה");
    expect(variants("של")).toEqual(["של"]);
  });
  it("edit distance", () => {
    expect(lev("קבוצה", "קבוצת")).toBe(1);
    expect(lev("abc", "xyz", 1)).toBe(2);
  });
  it("finds the right article in Hebrew, with prefixes and slang", () => {
    expect(top(he, "איך מתחברים למודל")).toBe("connect");
    expect(top(he, "שכחתי את הקוד")).toBe("pin");
    expect(top(he, "להיכנס בלי קוד כל פעם")).toBe("pin");
    expect(top(he, "איך אני מסתיר קורס")).toBe("hide-course");
    expect(top(he, "איפה ההקלטות של ההרצאה")).toBe("recordings");
    expect(top(he, "מבחנים משנים קודמות")).toBe("exams");
    expect(top(he, "לחבר את הטלפון")).toBe("phone");
  });
  it("survives a typo", () => {
    expect(top(he, "כרטיסות")).toBe("cards");
    expect(top(en, "flashcrads")).toBe("cards");
  });
  it("English and synonyms", () => {
    expect(top(en, "how do I mute someone")).toBe("mute");
    expect(top(en, "backup to google drive")).toBe("backup");
    expect(top(en, "whatsapp")).toBe("share");
  });
  it("confidence tiers and the contact intent", () => {
    expect(he.search("שכחתי את הקוד האישי").tier).toBe("high");
    expect(he.search("בננה סגולה").tier).toBe("low");
    expect(he.search("כרטיסות").tier).toBe("medium");
    expect(he.search("יש לי באג").contact).toBe(true);
    expect(en.search("report a bug").contact).toBe(true);
  });
  it("every article has text in both languages and a known route", () => {
    for (const a of KB) {
      for (const L of [a.he, a.en]) { expect(L.t).toBeTruthy(); expect(L.s.split(" | ").length).toBeGreaterThan(0); }
      if (a.route) expect(a.route).toMatch(/^#\//);
    }
    expect(new Set(KB.map((a) => a.id)).size).toBe(KB.length);
    expect(KB.length).toBeGreaterThanOrEqual(35);
  });
});

describe("several devices", () => {
  it.each([["איבדתי את הלפטופ", "my-devices"], ["להסיר מכשיר מרחוק", "my-devices"], ["מחשב משרדי", "office-mode"], ["חברותא במחשב של הספרייה", "office-mode"], ["עותק מתנגש", "note-conflict"]])("%s", (q, id) => expect(top(he, q)).toBe(id));
  it.each([["remove a lost device", "my-devices"], ["public computer", "office-mode"], ["conflict copy", "note-conflict"]])("%s", (q, id) => expect(top(en, q)).toBe(id));
});

describe("real questions find their answer", () => {
  const ASK: [string, string][] = [
    ["איך מוסיפים מילואים", "miluim"], ["להשתמש בעוזר בלי מפתח", "ai"], ["להעתיק את החומר ל gpt", "ai"], ["הייתי במילואים ופספסתי שיעורים", "miluim"], ["צו 8", "miluim"], ["איפה רושמים שעות פר״ח", "hours"], ["שעות מלגה", "hours"],
    ["מתי כולם פנויים", "free-windows"], ["עץ תואר", "degree-tree"], ["איזה קורסים אני יכול לקחת סמסטר הבא", "degree-tree"], ["קורסי קדם", "degree-tree"], ["להסיר כלים מהתפריט", "hide-tools"],
    ["איך מחברים תיקייה של סיכומים", "note-folders"], ["לחבר כמה תיקיות", "note-folders"], ["איך יוצרים מחברת אישית חדשה", "notebooks"], ["איך למיין קבצים במחברת לפי תאריך", "note-files"], ["how do I create a new personal notebook", "notebooks"], ["איך מעבירים פתק לתיקייה אחרת", "note-files"], ["לשמור פתק כקובץ md באובסידיאן", "note-files"], ["להעביר פתק לתיקייה חדשה", "note-files"], ["איך עושים טבלה בסיכום", "notes"], ["איך מיישרים כתב יד", "pen-tools"], ["איך מציירים צירים", "pen-tools"], ["סרגל בדף כתיבה", "pen-tools"], ["איך מוסיפים דף חדש בסוף", "pages-paper"], ["איך משנים את גודל המשבצות", "pages-paper"], ["how do I change the line spacing of the page", "pages-paper"], ["how do I erase only the highlighter", "pen-tools"], ["איפה המחברות נשמרות", "notes-saved"], ["נשמר בחברותא בלבד", "notes-saved"], ["לסדר מחברות לפי סמסטר", "notebooks"], ["איך רואים את המחברת בטלפון", "phone-notes"], ["כרטיסיות לא מסתנכרנות לטלפון", "phone-notes"],
    ["הקורס בסמסטר לא נכון", "semesters"], ["לסנכרן רק מוסד אחד", "sync-one"], ["איך מנתקים אוניברסיטה", "sync-one"], ["להוריד את כל הקבצים של הקורס", "zip"], ["איפה הסילבוס", "syllabus"],
    ["חוות דעת על מרצה", "reviews"], ["מפה של הקמפוס", "campus"], ["איך מנקים את היומן", "clear-calendar"], ["לפצל מסך", "split"], ["איך משנים תמונת פרופיל", "profile"],
    ["להוציא מישהו מהקבוצה", "group-manage"], ["איך יוצאים מקבוצה", "group-manage"], ["לערער על ציון", "appeal"], ["ייבוא מנושן", "notion"], ["לסנכרן ליומן גוגל", "gcal"], ["למחוק את כל הנתונים", "wipe"],
    ["איך מצרפים קובץ מסומן למשוב", "staff-attach"], ["תור לשעות קבלה", "staff-queue"], ["פקטור", "staff-factor"], ["להסתיר פתרון מסטודנטים", "staff-hide"], ["התראות כשהאפליקציה סגורה", "reminders"],
    ["איך מחליפים שפה", "theme"], ["התנתקתי מהמודל", "expired"], ["איך מגישים מטלה", "submit"], ["כמה אני צריך לקבל במבחן", "need-on-exam"], ["איך בונים מערכת שעות", "timetable"],
    ["איך כותבים על pdf עם עט", "pdf-studio"], ["לסמן במרקר על מצגת", "pdf-studio"], ["טיפקס", "pdf-studio"], ["לשמור את ה-pdf ישר לתיקייה במחשב", "pdf-folder"], ["חסרה לי הקלטה", "recordings"], ["מה חדש", "about-us"], ["תרגיל שלא נספר בממוצע", "quota"], ["איך מתקינים את התוסף", "extension"], ["תואר שני", "degrees"],
  ];
  it.each(ASK)("%s", (q, id) => { expect(he.search(q).hits.slice(0, 2).map((h) => h.a.id)).toContain(id); });
  it("most of them are the first answer", () => { const miss = ASK.filter(([q, id]) => top(he, q) !== id).map(([q]) => q); expect(miss.length, miss.join(" | ")).toBeLessThanOrEqual(4); });
  const EN: [string, string][] = [["write on a pdf with a pen", "pdf-studio"], ["how do I add reserve duty", "miluim"], ["degree tree", "degree-tree"], ["link several folders", "note-folders"], ["split screen", "split"], ["attach marked file to feedback", "staff-attach"], ["campus map", "campus"], ["delete everything", "wipe"]];
  it.each(EN)("%s", (q, id) => expect(top(en, q)).toBe(id));
});
