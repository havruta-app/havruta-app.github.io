import type { CampusPack } from "../types";
import { insideLinks } from "../inside";

/** University of Haifa. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "haifa",
  displayName: { he: "אוניברסיטת חיפה", en: "University of Haifa" },
  campusShortcuts: [
    ...insideLinks,
    { id: "site", label: { he: "אתר האוניברסיטה", en: "University website" }, url: "https://www.haifa.ac.il/", icon: "building" },
    { id: "cis", label: { he: "אתר הסטודנטים של מדעי המחשב ומערכות מידע", en: "CS and IS students’ site" }, note: { he: "חומרים, ציונים ותגובות לקורסים. חלקו נפתח רק אחרי התחברות באתר עצמו", en: "Material, grades and course comments. Part of it opens only after logging in there" }, url: "https://cis-haifa.com/", icon: "users" },
    { id: "library", label: { he: "הספרייה", en: "Library" }, note: { he: "מאגרים וחומרי לימוד", en: "Databases and study material" }, url: "https://lib.haifa.ac.il/", icon: "book" },
    { id: "union", label: { he: "אגודת הסטודנטים", en: "Student union" }, url: "https://aguda.haifa.ac.il/", icon: "users" },
  ],
  histogramLoader: null,
  externalPortals: [
    {
      source: "haifa-portal", label: { he: "מערכות אוניברסיטת חיפה", en: "University of Haifa systems" },
      hint: { he: "הדביקו את כתובת העמוד שמציג את רשימת המועדים או ההגשות שלכם.", en: "Paste the address of the page that lists your dates or deadlines." },
      origins: ["https://studapps.haifa.ac.il", "https://www.haifa.ac.il"], example: "https://studapps.haifa.ac.il/",
    },
  ],
};
export default pack;
