/**
 * Degree tracks: a bachelor's, a master's, preparatory courses… each with its own average, credits and course tree.
 * With one degree nothing here shows anywhere. Courses with no `degreeId` belong to the first degree (PRIMARY),
 * so nothing had to be migrated. Pure functions; reading and writing is in degreeStore.ts.
 */
export type DegreeType = "bachelor" | "master" | "phd" | "preparatory" | "custom";
export interface DegreeTrack {
  id: string;
  name: string;
  type: DegreeType;
  /** Credits of courses needed. */
  targetCredits?: number;
  /** On top of the courses: a thesis or a final project. */
  thesisCredits?: number;
  /** The degree studied now: shown on the home screen, and new courses go to it. */
  isActive?: boolean;
  sortOrder: number;
  updatedAt: number;
  /** A deletion is an edit, so it travels between devices like one. */
  deleted?: boolean;
}
export const PRIMARY = "primary";
export const ALL = "all";
export const DEGREE_TYPES: DegreeType[] = ["bachelor", "master", "phd", "preparatory", "custom"];
/** What a new track starts with; everything can be changed. */
export const PRESETS: Record<DegreeType, { target?: number; targets?: number[] }> = {
  bachelor: { target: 120, targets: [120, 156] }, master: { target: 36, targets: [30, 36] }, phd: {}, preparatory: {}, custom: {},
};

export interface HasDegree { degreeId?: string }
/** Live tracks in order. One or none: a single degree. */
export const liveTracks = (rows: DegreeTrack[]) => rows.filter((d) => !d.deleted).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
/** The track a course belongs to. A track that no longer exists counts as the first one: a course never disappears. */
export const degreeOf = (x: HasDegree, tracks: Pick<DegreeTrack, "id">[]) => (x.degreeId && tracks.some((d) => d.id === x.degreeId) ? x.degreeId : tracks.find((d) => d.id === PRIMARY)?.id ?? tracks[0]?.id ?? PRIMARY);
export const activeOf = (tracks: DegreeTrack[]) => tracks.find((d) => d.isActive) ?? tracks[0];
/** Only what belongs to `view` (a track or ALL). With a single degree: everything. */
export const inDegree = <T extends HasDegree>(list: T[], tracks: Pick<DegreeTrack, "id">[], view: string): T[] => (tracks.length < 2 || view === ALL ? list : list.filter((x) => degreeOf(x, tracks) === view));
/** A saved choice that may point to a track deleted since. */
export const validView = (view: string, tracks: DegreeTrack[]) => (tracks.length < 2 ? ALL : view === ALL || tracks.some((d) => d.id === view) ? view : activeOf(tracks).id);
export const totalTarget = (d?: Pick<DegreeTrack, "targetCredits" | "thesisCredits">) => (d?.targetCredits ?? 0) + (d?.thesisCredits ?? 0);

/** Courses of one semester, or of that semester and every later one. Courses with no known semester are never picked. */
export const bySemester = <T extends { semester?: string }>(list: T[], semester: string, onwards = false): T[] => list.filter((x) => !!x.semester && (onwards ? x.semester >= semester : x.semester === semester));

/**
 * Where a course that Moodle just added goes: with the other courses of its semester; after them all, the degree studied
 * now; an old course (an institution's earlier site), with the closest semester before it. Undefined = the first degree.
 */
export function degreeForNew(semester: string | undefined, known: (HasDegree & { semester?: string })[], tracks: DegreeTrack[]): string | undefined {
  if (tracks.length < 2) return undefined;
  const out = (id: string) => (id === PRIMARY ? undefined : id);
  const sems = new Map<string, Map<string, number>>();
  for (const c of known) if (c.semester) { const m = sems.get(c.semester) ?? new Map<string, number>(), id = degreeOf(c, tracks); m.set(id, (m.get(id) ?? 0) + 1); sems.set(c.semester, m); }
  const order = [...sems.keys()].sort(), most = (s: string) => [...sems.get(s)!].sort((a, b) => b[1] - a[1])[0][0];
  if (!semester || !order.length || semester > order.at(-1)!) return out(activeOf(tracks).id);
  return out(most(sems.has(semester) ? semester : order.filter((s) => s < semester).at(-1) ?? order[0]));
}

/**
 * The degree each course is shown under. A course you teach has no grades, so unless you chose a degree for it,
 * it goes with the degree you studied in that semester.
 */
export function degreeHomes(courses: (HasDegree & { id: string; role?: string; semester?: string; degreeAt?: number })[], tracks: DegreeTrack[]): Map<string, string> {
  const learning = courses.filter((c) => c.role !== "staff");
  return new Map(courses.map((c) => [c.id, c.role === "staff" && !c.degreeId && !c.degreeAt ? degreeForNew(c.semester, learning, tracks) ?? PRIMARY : degreeOf(c, tracks)]));
}
