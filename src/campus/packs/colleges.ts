/** Colleges, and universities without a pack of their own: their names and official site. Everything else in their pack is the same. */
import type { CampusPack, CollegeId } from "../types";
import { insideLinks } from "../inside";

// id: [Hebrew, English, official site]. tools/campus-map/build.py reads this list too: keep one per line.
export const COLLEGES: Record<CollegeId, [he: string, en: string, url: string]> = {
  biu: ["אוניברסיטת בר-אילן", "Bar-Ilan University", "https://www.biu.ac.il/"],
  ariel: ["אוניברסיטת אריאל", "Ariel University", "https://www.ariel.ac.il/"],
  openu: ["האוניברסיטה הפתוחה", "Open University", "https://www.openu.ac.il/"],
  runi: ["אוניברסיטת רייכמן", "Reichman University", "https://www.runi.ac.il/"],
  weizmann: ["מכון ויצמן למדע", "Weizmann Institute", "https://www.weizmann.ac.il/"],
  telhai: ["אוניברסיטת קריית שמונה בגליל (תל-חי)", "University of Kiryat Shmona (Tel-Hai)", "https://www.telhai.ac.il/"],
  afeka: ["אפקה, המכללה להנדסה", "Afeka College of Engineering", "https://www.afeka.ac.il/"],
  hit: ["HIT, מכון טכנולוגי חולון", "HIT, Holon Institute of Technology", "https://www.hit.ac.il/"],
  braude: ["המכללה להנדסה בראודה", "Braude College of Engineering", "https://www.braude.ac.il/"],
  sce: ["סמי שמעון, המכללה להנדסה", "Sami Shamoon College (SCE)", "https://www.sce.ac.il/"],
  jce: ["עזריאלי, המכללה להנדסה ירושלים", "Azrieli College of Engineering", "https://www.jce.ac.il/"],
  jct: ["המרכז האקדמי לב", "Jerusalem College of Technology", "https://www.jct.ac.il/"],
  shenkar: ["שנקר", "Shenkar", "https://www.shenkar.ac.il/"],
  mta: ["האקדמית תל אביב-יפו", "Academic College of Tel Aviv-Yaffo", "https://www.mta.ac.il/"],
  colman: ["המכללה למינהל", "College of Management", "https://www.colman.ac.il/"],
  ono: ["הקריה האקדמית אונו", "Ono Academic College", "https://www.ono.ac.il/"],
  netanya: ["המכללה האקדמית נתניה", "Netanya Academic College", "https://www.netanya.ac.il/"],
  peres: ["המרכז האקדמי פרס", "Peres Academic Center", "https://www.pac.ac.il/"],
  ruppin: ["המרכז האקדמי רופין", "Ruppin Academic Center", "https://www.ruppin.ac.il/"],
  yvc: ["האקדמית עמק יזרעאל", "Emek Yezreel College", "https://www.yvc.ac.il/"],
  kinneret: ["האקדמית כנרת", "Kinneret College", "https://www.kinneret.ac.il/"],
  wgalil: ["האקדמית גליל מערבי", "Western Galilee College", "https://www.wgalil.ac.il/"],
  sapir: ["האקדמית ספיר", "Sapir College", "https://www.sapir.ac.il/"],
  ashkelon: ["האקדמית אשקלון", "Ashkelon Academic College", "https://www.ash-college.ac.il/"],
  achva: ["האקדמית אחוה", "Achva Academic College", "https://www.achva.ac.il/"],
  hadassah: ["המכללה האקדמית הדסה", "Hadassah Academic College", "https://www.hac.ac.il/"],
  bezalel: ["בצלאל", "Bezalel Academy", "https://www.bezalel.ac.il/"],
  smkb: ["סמינר הקיבוצים", "Seminar HaKibbutzim", "https://www.smkb.ac.il/"],
  wincol: ["לוינסקי-וינגייט", "Levinsky-Wingate", "https://www.levinsky.ac.il/"],
  beitberl: ["האקדמית בית ברל", "Beit Berl College", "https://www.beitberl.ac.il/"],
  oranim: ["אורנים", "Oranim College", "https://www.oranim.ac.il/"],
  gordon: ["האקדמית גורדון", "Gordon College", "https://www.gordon.ac.il/"],
  dyellin: ["דוד ילין", "David Yellin College", "https://www.dyellin.ac.il/"],
  kaye: ["קיי, המכללה לחינוך", "Kaye College", "https://www.kaye.ac.il/"],
  orot: ["אורות ישראל", "Orot Israel College", "https://orot.ac.il/"],
  iac: ["המכללה האקדמית רמת גן", "Ramat Gan Academic College", "https://www.iac.ac.il/"],
  qsm: ["אלקאסמי", "Al-Qasemi College", "https://www.qsm.ac.il/"],
};

export function collegePack(id: CollegeId): CampusPack {
  const [he, en, url] = COLLEGES[id];
  return { institutionId: id, displayName: { he, en }, campusShortcuts: [...insideLinks, { id: "site", label: { he: "אתר המוסד", en: "Official website" }, url, icon: "building" }], histogramLoader: null, externalPortals: [] };
}
