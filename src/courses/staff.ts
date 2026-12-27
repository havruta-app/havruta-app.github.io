/** Course staff: what Moodle shows, plus people and details the student approved from the syllabus. */
import { getKV } from "../db/db";
import type { StaffContact } from "../moodle/sync";
import { joinStaff, type StaffPerson } from "./staffMatch";

export const manualStaffKey = (courseId: string) => `staff.manual.${courseId}`;
export type CourseStaff = StaffContact & Omit<StaffPerson, "role">;

/** One row for each person, also when an older version saved the same lecturer twice. */
export async function staffOf(courseId: string): Promise<CourseStaff[]> {
  const [moodle, manual] = await Promise.all([getKV<StaffContact[]>(`staff.contacts.${courseId}`, []), getKV<StaffPerson[]>(manualStaffKey(courseId), [])]);
  return joinStaff(moodle, manual).map((s) => ({ ...s, role: s.role ?? "", email: s.email || undefined }));
}
