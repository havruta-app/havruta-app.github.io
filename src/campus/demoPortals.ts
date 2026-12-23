/** Sample tasks for each university system, so demo mode shows the whole flow with nothing sent or read. */
import i18n from "../i18n";
import type { PortalSource } from "../db/db";
import type { PortalItem } from "./portals";

const T: Record<PortalSource, [he: string, en: string, days: number][]> = {
  "webcourse": [["תרגיל בית רטוב 2: עצי AVL", "Wet homework 2: AVL trees", 5], ["תרגיל בית יבש 3", "Dry homework 3", 9]],
  "webwork": [["WebWork 6: אינטגרלים", "WebWork 6: integrals", 3], ["WebWork 7: טורים", "WebWork 7: series", 10]],
  "tau-portal": [["עבודת אמצע: מבוא מורחב", "Midterm project: Extended Introduction", 6]],
  "huji-portal": [["תרגיל 4: Git ו-presubmit", "Exercise 4: Git and presubmit", 4]],
  "bgu-portal": [["עבודת בית 3: מבנה נתונים", "Assignment 3: data structures", 7]],
  "haifa-portal": [["הגשת עבודה: שיטות מחקר", "Paper: research methods", 8]],
};
export function demoItems(source: PortalSource): PortalItem[] {
  const he = i18n.language.startsWith("he"), day = new Date(); day.setHours(23, 59, 0, 0);
  return T[source].map(([h, e, d], i) => ({ externalId: `demo-${i}`, title: he ? h : e, due: Math.floor(day.getTime() / 1000) + d * 86400 }));
}
