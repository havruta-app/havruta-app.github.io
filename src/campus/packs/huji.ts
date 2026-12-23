import type { CampusPack } from "../types";

/** Hebrew University. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "huji",
  displayName: { he: "האוניברסיטה העברית", en: "Hebrew University" },
  campusShortcuts: [
    { id: "shnaton", label: { he: "השנתון", en: "Course catalog (Shnaton)" }, url: "https://shnaton.huji.ac.il/", icon: "search" },
    { id: "admin", label: { he: "מנהל סטודנטים", en: "Student administration" }, note: { he: "אישורים, רישום ושכר לימוד", en: "Certificates, registration and tuition" }, url: "https://studentsadmin.huji.ac.il/", icon: "user" },
    { id: "cswiki", label: { he: "ויקי של מדעי המחשב", en: "CS wiki" }, note: { he: "Git, הגשות ו-presubmit", en: "Git, submissions and presubmit" }, url: "https://wiki.cs.huji.ac.il/", icon: "code" },
    { id: "recordings", label: { he: "הקלטות הרצאות", en: "Lecture recordings" }, note: { he: "כל ההקלטות מהקורסים שלכם, בתוך חברותא", en: "All your courses’ recordings, inside Havruta" }, url: "#/recordings", icon: "video" },
    { id: "union", label: { he: "אגודת הסטודנטים", en: "Student union" }, url: "https://www.aguda.org.il/", icon: "users" },
    { id: "map", label: { he: "מפת הקמפוס", en: "Campus map" }, url: "https://www.google.com/maps/search/?api=1&query=%D7%94%D7%90%D7%95%D7%A0%D7%99%D7%91%D7%A8%D7%A1%D7%99%D7%98%D7%94%20%D7%94%D7%A2%D7%91%D7%A8%D7%99%D7%AA%20%D7%92%D7%91%D7%A2%D7%AA%20%D7%A8%D7%9D", icon: "map" },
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
