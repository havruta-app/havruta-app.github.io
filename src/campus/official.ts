import { loadHistograms, rowsFor } from "./data";
import type { CampusId } from "./types";

export const HAS_STATS: CampusId[] = ["technion", "tau"];
/** Are there published grades for this course? When they can't be read right now, yes: students' own never stand in for them. */
export async function hasOfficialGrades(institutionId: string, code: string): Promise<boolean> {
  const id = institutionId.replace(/^il-/, "") as CampusId;
  if (!HAS_STATS.includes(id)) return false;
  try { const h = await loadHistograms(id); return !h || rowsFor(h, code).length > 0; } catch { return true; }
}
