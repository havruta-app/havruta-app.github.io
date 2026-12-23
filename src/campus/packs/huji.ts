import type { CampusPack } from "../types";
import { insideLinks } from "../inside";

/** Hebrew University. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "huji",
  displayName: { he: "האוניברסיטה העברית", en: "Hebrew University" },
  campusShortcuts: [
    ...insideLinks,
    { id: "admin", label: { he: "מנהל סטודנטים", en: "Student administration" }, note: { he: "אישורים, רישום ושכר לימוד", en: "Certificates, registration and tuition" }, url: "https://studentsadmin.huji.ac.il/", icon: "user" },
    { id: "cswiki", label: { he: "ויקי של מדעי המחשב", en: "CS wiki" }, note: { he: "Git, הגשות ו-presubmit", en: "Git, submissions and presubmit" }, url: "https://wiki.cs.huji.ac.il/", icon: "code" },
    { id: "union", label: { he: "אגודת הסטודנטים", en: "Student union" }, url: "https://www.aguda.org.il/", icon: "users" },
  ],
  histogramLoader: null,
  externalPortals: [
    {
      source: "huji-portal", label: { he: "מערכות האוניברסיטה העברית", en: "Hebrew University systems" },
      hint: { he: "הדביקו את כתובת העמוד שמציג את רשימת המועדים או ההגשות שלכם.", en: "Paste the address of the page that lists your dates or deadlines." },
      origins: ["https://www.huji.ac.il", "https://wiki.cs.huji.ac.il", "https://www.cs.huji.ac.il"], example: "https://www.huji.ac.il/",
    },
  ],
};
export default pack;
