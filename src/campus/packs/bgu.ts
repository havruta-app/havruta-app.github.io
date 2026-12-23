import type { CampusPack } from "../types";

/** Ben-Gurion University. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "bgu",
  displayName: { he: "אוניברסיטת בן-גוריון", en: "Ben-Gurion University" },
  campusShortcuts: [
    { id: "personal", label: { he: "מידע אישי לסטודנט", en: "Student information" }, url: "https://bgu4u22.bgu.ac.il/apex/10g/r/f_login1004/login_desktop", icon: "user" },
    { id: "catalog", label: { he: "קטלוג הקורסים (BGU4U)", en: "Course catalog (BGU4U)" }, url: "https://bgu4u.bgu.ac.il/pls/scwp/!app.gate?app=ann", icon: "search" },
    { id: "students", label: { he: "לסטודנטים", en: "For students" }, note: { he: "לוח שנה, טפסים ושירותים", en: "Calendar, forms and services" }, url: "https://in.bgu.ac.il/Pages/4students.aspx", icon: "info" },
    { id: "recordings", label: { he: "הקלטות הרצאות", en: "Lecture recordings" }, note: { he: "כל ההקלטות מהקורסים שלכם, בתוך חברותא", en: "All your courses’ recordings, inside Havruta" }, url: "#/recordings", icon: "video" },
    { id: "union", label: { he: "אגודת הסטודנטים", en: "Student union" }, url: "https://bgu4u.co.il/", icon: "users" },
    { id: "map", label: { he: "מפת הקמפוס", en: "Campus map" }, url: "https://www.google.com/maps/search/?api=1&query=%D7%90%D7%95%D7%A0%D7%99%D7%91%D7%A8%D7%A1%D7%99%D7%98%D7%AA%20%D7%91%D7%9F%20%D7%92%D7%95%D7%A8%D7%99%D7%95%D7%9F", icon: "map" },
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
