/** Course staff: what Moodle shows, plus addresses the student approved from the syllabus. */
import { getKV } from "../db/db";
import type { StaffContact } from "../moodle/sync";

export async function staffOf(courseId: string): Promise<StaffContact[]> {
  const [moodle, manual] = await Promise.all([getKV<StaffContact[]>(`staff.contacts.${courseId}`, []), getKV<{ name: string; email: string }[]>(`staff.manual.${courseId}`, [])]);
  const have = new Set(moodle.map((s) => (s.email ?? "").toLowerCase()).filter(Boolean));
  return [...moodle, ...manual.filter((m) => !have.has(m.email.toLowerCase())).map((m) => ({ ...m, role: "" }) as StaffContact)];
}
