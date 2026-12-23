import type { CampusPack } from "../types";
import { insideLinks } from "../inside";
import { loadHistograms } from "../data";

/** Tel Aviv University. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "tau",
  displayName: { he: "אוניברסיטת תל אביב", en: "Tel Aviv University" },
  campusShortcuts: [
    ...insideLinks,
    { id: "mytau", label: { he: "MyTAU", en: "MyTAU" }, note: { he: "מידע אישי, ציונים ורישום", en: "Personal information, grades and registration" }, url: "https://my.tau.ac.il/TAU_Student", icon: "user" },
    { id: "bidstats", label: { he: "סטטיסטיקת בידינג", en: "Bidding statistics" }, url: "https://www.ims.tau.ac.il/Bidd/Stats/Stats_L.aspx", icon: "chart" },
    { id: "union", label: { he: "אגודת הסטודנטים", en: "Student union" }, url: "https://www.student.co.il/", icon: "users" },
  ],
  histogramLoader: () => loadHistograms("tau"),
  externalPortals: [
    {
      source: "tau-portal", label: { he: "MyTAU ו-IMS", en: "MyTAU and IMS" },
      hint: { he: "הדביקו את כתובת העמוד שמציג את רשימת המועדים או ההגשות שלכם.", en: "Paste the address of the page that lists your dates or deadlines." },
      origins: ["https://my.tau.ac.il", "https://www.ims.tau.ac.il"], example: "https://my.tau.ac.il/TAU_Student",
    },
  ],
};
export default pack;
