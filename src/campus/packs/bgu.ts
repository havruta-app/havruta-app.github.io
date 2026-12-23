import type { CampusPack } from "../types";
import { insideLinks } from "../inside";

/** Ben-Gurion University. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "bgu",
  displayName: { he: "אוניברסיטת בן-גוריון", en: "Ben-Gurion University" },
  campusShortcuts: [
    ...insideLinks,
    { id: "personal", label: { he: "מידע אישי לסטודנט", en: "Student information" }, url: "https://bgu4u22.bgu.ac.il/apex/10g/r/f_login1004/login_desktop", icon: "user" },
    { id: "students", label: { he: "לסטודנטים", en: "For students" }, note: { he: "לוח שנה, טפסים ושירותים", en: "Calendar, forms and services" }, url: "https://in.bgu.ac.il/Pages/4students.aspx", icon: "info" },
    { id: "union", label: { he: "אגודת הסטודנטים", en: "Student union" }, url: "https://bgu4u.co.il/", icon: "users" },
  ],
  histogramLoader: null,
  externalPortals: [
    {
      source: "bgu-portal", label: { he: "BGU4U ומידע אישי", en: "BGU4U and student information" },
      hint: { he: "הדביקו את כתובת העמוד שמציג את רשימת המועדים או ההגשות שלכם.", en: "Paste the address of the page that lists your dates or deadlines." },
      origins: ["https://bgu4u.bgu.ac.il", "https://bgu4u22.bgu.ac.il"], example: "https://bgu4u22.bgu.ac.il/",
    },
  ],
};
export default pack;
