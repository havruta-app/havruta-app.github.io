import type { CampusPack } from "../types";
import { insideLinks } from "../inside";
import { loadHistograms } from "../data";

/** Technion. Addresses are checked every week by tools/campus-sync/canary.mjs. */
const pack: CampusPack = {
  institutionId: "technion",
  displayName: { he: "הטכניון", en: "Technion" },
  campusShortcuts: [
    ...insideLinks,
    { id: "sap", label: { he: "קטלוג ורישום (SAP)", en: "Catalog and registration (SAP)" }, url: "https://portalex.technion.ac.il/ovv/", icon: "building" },
    { id: "ug", label: { he: "לימודי הסמכה", en: "Undergraduate Studies" }, note: { he: "תקנות, לוח שנה אקדמי וטפסים", en: "Rules, academic calendar and forms" }, url: "https://ugportal.technion.ac.il/", icon: "info" },
    { id: "grades-cs", label: { he: "ציוני שיעורי בית, מדעי המחשב", en: "CS homework grades" }, url: "https://grades.cs.technion.ac.il/", icon: "checkSquare" },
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
