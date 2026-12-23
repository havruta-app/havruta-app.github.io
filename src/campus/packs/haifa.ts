import type { CampusPack } from "../types";

/** University of Haifa. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "haifa",
  displayName: { he: "אוניברסיטת חיפה", en: "University of Haifa" },
  campusShortcuts: [
    { id: "catalog", label: { he: "קטלוג הקורסים", en: "Course catalog" }, url: "https://studapps.haifa.ac.il/catalog/", icon: "search" },
    { id: "site", label: { he: "אתר האוניברסיטה", en: "University website" }, url: "https://www.haifa.ac.il/", icon: "building" },
    { id: "library", label: { he: "הספרייה", en: "Library" }, note: { he: "מאגרים וחומרי לימוד", en: "Databases and study material" }, url: "https://lib.haifa.ac.il/", icon: "book" },
    { id: "recordings", label: { he: "הקלטות הרצאות", en: "Lecture recordings" }, note: { he: "כל ההקלטות מהקורסים שלכם, בתוך חברותא", en: "All your courses’ recordings, inside Havruta" }, url: "#/recordings", icon: "video" },
    { id: "union", label: { he: "אגודת הסטודנטים", en: "Student union" }, url: "https://aguda.haifa.ac.il/", icon: "users" },
    { id: "map", label: { he: "מפת הקמפוס", en: "Campus map" }, url: "https://www.google.com/maps/search/?api=1&query=%D7%90%D7%95%D7%A0%D7%99%D7%91%D7%A8%D7%A1%D7%99%D7%98%D7%AA%20%D7%97%D7%99%D7%A4%D7%94", icon: "map" },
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
