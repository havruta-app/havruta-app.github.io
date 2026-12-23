import type { CampusPack } from "../types";
import { loadHistograms } from "../data";

/** Technion. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "technion",
  displayName: { he: "הטכניון", en: "Technion" },
  campusShortcuts: [
    { id: "cheesefork", label: { he: "CheeseFork", en: "CheeseFork" }, note: { he: "מערכת שעות, חוות דעת והיסטוגרמות", en: "Timetables, reviews and histograms" }, url: "https://cheesefork.cf/", icon: "grid" },
    { id: "histograms", label: { he: "היסטוגרמות", en: "Grade histograms" }, note: { he: "המאגר הפתוח של ציוני הקורסים", en: "The open collection of course grades" }, url: "https://github.com/michael-maltsev/technion-histograms", icon: "chart" },
    { id: "sap", label: { he: "קטלוג ורישום (SAP)", en: "Catalog and registration (SAP)" }, url: "https://portalex.technion.ac.il/ovv/", icon: "building" },
    { id: "ug", label: { he: "לימודי הסמכה", en: "Undergraduate Studies" }, note: { he: "תקנות, לוח שנה אקדמי וטפסים", en: "Rules, academic calendar and forms" }, url: "https://ugportal.technion.ac.il/", icon: "info" },
    { id: "webcourse", label: { he: "Webcourse של מדעי המחשב", en: "CS Webcourse" }, url: "https://webcourse.cs.technion.ac.il/", icon: "code" },
    { id: "grades-cs", label: { he: "ציוני שיעורי בית, מדעי המחשב", en: "CS homework grades" }, url: "https://grades.cs.technion.ac.il/", icon: "checkSquare" },
    { id: "webwork", label: { he: "WebWork", en: "WebWork" }, note: { he: "תרגילי מתמטיקה מקוונים", en: "Online maths homework" }, url: "https://webwork.technion.ac.il/webwork2/", icon: "ruler" },
    { id: "recordings", label: { he: "הקלטות הרצאות", en: "Lecture recordings" }, note: { he: "כל ההקלטות מהקורסים שלכם, בתוך חברותא", en: "All your courses’ recordings, inside Havruta" }, url: "#/recordings", icon: "video" },
    { id: "map", label: { he: "מפת הקמפוס", en: "Campus map" }, url: "https://www.google.com/maps/search/?api=1&query=%D7%94%D7%98%D7%9B%D7%A0%D7%99%D7%95%D7%9F%20%D7%97%D7%99%D7%A4%D7%94", icon: "map" },
  ],
  histogramLoader: () => loadHistograms("technion"),
  externalPortals: [
    {
      source: "webcourse", label: { he: "Webcourse (מדעי המחשב)", en: "Webcourse (Computer Science)" },
      hint: { he: "הדביקו את כתובת עמוד התרגילים של הקורס, העמוד עם התאריכים.", en: "Paste the address of the course’s homework page, the one with the dates." },
      origins: ["https://webcourse.cs.technion.ac.il", "https://grades.cs.technion.ac.il"], example: "https://webcourse.cs.technion.ac.il/",
    },
    {
      source: "webwork", label: { he: "WebWork", en: "WebWork" },
      hint: { he: "הדביקו את כתובת הקורס ב-WebWork, העמוד עם רשימת התרגילים.", en: "Paste your WebWork course address, the page that lists the sets." },
      origins: ["https://webwork.technion.ac.il"], example: "https://webwork.technion.ac.il/webwork2/",
    },
  ],
};
export default pack;
