import type { CampusPack } from "../types";
import { loadHistograms } from "../data";

/** Tel Aviv University. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "tau",
  displayName: { he: "אוניברסיטת תל אביב", en: "Tel Aviv University" },
  campusShortcuts: [
    { id: "mytau", label: { he: "MyTAU", en: "MyTAU" }, note: { he: "מידע אישי, ציונים ורישום", en: "Personal information, grades and registration" }, url: "https://my.tau.ac.il/TAU_Student", icon: "user" },
    { id: "ims", label: { he: "חיפוש קורסים (IMS)", en: "Course search (IMS)" }, url: "https://www.ims.tau.ac.il/Tal/KR/Search_P.aspx", icon: "search" },
    { id: "bidstats", label: { he: "סטטיסטיקת בידינג", en: "Bidding statistics" }, url: "https://www.ims.tau.ac.il/Bidd/Stats/Stats_L.aspx", icon: "chart" },
    { id: "dibit", label: { he: "Dib-It", en: "Dib-It" }, note: { he: "תכנון מערכת, פרויקט ארזים", en: "Schedule planning by the Arazim Project" }, url: "https://arazim-project.com/dib-it/index.html", icon: "grid" },
    { id: "tausearch", label: { he: "חיפוש קורסים מהיר", en: "Fast course search" }, note: { he: "פרויקט ארזים", en: "By the Arazim Project" }, url: "https://arazim-project.com/tau-search/", icon: "search" },
    { id: "taufactor", label: { he: "TAU Factor", en: "TAU Factor" }, note: { he: "התפלגויות ציונים", en: "Grade distributions" }, url: "https://arazim-project.com/tau-refactor/", icon: "chart" },
    { id: "video", label: { he: "Panopto של האוניברסיטה", en: "University Panopto" }, url: "https://tau.cloud.panopto.eu/", icon: "video" },
    { id: "recordings", label: { he: "הקלטות הרצאות", en: "Lecture recordings" }, note: { he: "כל ההקלטות מהקורסים שלכם, בתוך חברותא", en: "All your courses’ recordings, inside Havruta" }, url: "#/recordings", icon: "video" },
    { id: "union", label: { he: "אגודת הסטודנטים", en: "Student union" }, url: "https://www.student.co.il/", icon: "users" },
    { id: "map", label: { he: "מפת הקמפוס", en: "Campus map" }, url: "https://www.google.com/maps/search/?api=1&query=%D7%90%D7%95%D7%A0%D7%99%D7%91%D7%A8%D7%A1%D7%99%D7%98%D7%AA%20%D7%AA%D7%9C%20%D7%90%D7%91%D7%99%D7%91", icon: "map" },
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
