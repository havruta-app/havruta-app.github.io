/** This semester's course list of a university, from the same catalogs as the timetable. Loaded when the search is used. */
import { isDemo } from "../demo/mode";
import type { PlanCourse } from "../schedule/model";
import type { CampusId } from "./types";

export async function campusCatalog(id: CampusId): Promise<{ list: PlanCourse[]; full?: (code: string) => Promise<PlanCourse> }> {
  if (id === "technion") { const m = await import("../schedule/technion"), s = (await m.semesters())[0]; return { list: s ? await m.coursesOf(s) : [] }; }
  if (isDemo()) return { list: [] }; // the demo never calls other sites
  if (id === "tau") { const m = await import("../schedule/tau"), s = (await m.tauSemesters())[0]; return { list: s ? await m.tauCourses(s.id) : [] }; }
  if (id === "bgu") { const m = await import("../schedule/bgu"), all = await m.bguSemesters(), s = all.find((x) => !x.id.endsWith("-3")) ?? all[0]; return { list: s ? await m.bguIndex(s.id) : [], full: (code) => m.bguCourse(s.id, code) }; }
  const m = await import("../schedule/static"), all = await m.staticSemesters(id), s = all.find((x) => !x.id.endsWith(".3")) ?? all[0];
  return { list: s ? await m.staticCourses(id, s.id) : [] };
}
