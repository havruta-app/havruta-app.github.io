/** The campus things that Havruta does by itself, the same for every university. Outside links are only for official systems with a personal login. */
import type { CampusShortcut } from "./types";
export const insideLinks: CampusShortcut[] = [
  { id: "timetable", label: { he: "מערכת שעות", en: "Timetable" }, note: { he: "בניית מערכת, עם ציוני עבר וחוות דעת לכל קורס", en: "Build a timetable, with past grades and reviews for every course" }, url: "#/schedule", icon: "grid" },
  { id: "course", label: { he: "חיפוש קורס", en: "Course search" }, note: { he: "ציונים, מרצים, חוות דעת ומועדי מבחנים", en: "Grades, lecturers, reviews and exam dates" }, url: "#/campus?tab=courses", icon: "search" },
  { id: "map", label: { he: "מפת הקמפוס", en: "Campus map" }, note: { he: "חיפוש בניין, ואיפה השיעורים שלכם", en: "Find a building, and where your classes are" }, url: "#/campus?tab=map", icon: "map" },
  { id: "recordings", label: { he: "הקלטות הרצאות", en: "Lecture recordings" }, note: { he: "כל ההקלטות מהקורסים שלכם", en: "All your courses’ recordings" }, url: "#/recordings", icon: "video" },
];
