/** Changing the degree tracks and which courses belong to them. Loaded only where something is edited. */
import { db, getKV, setKV } from "../db/db";
import { ALL, PRIMARY, bySemester, liveTracks, type DegreeTrack } from "./degrees";
import { TARGET, VIEW } from "./degreeStore";
import type { ManualCourse } from "./overview";

const MANUAL = "grades.manual";

/** Adds a track. The first time, the degree so far becomes a track of its own, with every course in it. */
export async function addDegree(d: Pick<DegreeTrack, "name" | "type" | "targetCredits" | "thesisCredits">, first: Pick<DegreeTrack, "name" | "type">, active: boolean): Promise<string> {
  const id = crypto.randomUUID(), now = Date.now();
  await db.transaction("rw", db.degrees, async () => {
    const list = liveTracks(await db.degrees.toArray());
    if (!list.some((x) => x.id === PRIMARY)) await db.degrees.put({ id: PRIMARY, ...first, isActive: !active, sortOrder: 0, updatedAt: now });
    if (active) for (const x of list) if (x.isActive) await db.degrees.update(x.id, { isActive: false, updatedAt: now });
    await db.degrees.put({ ...d, id, isActive: active, sortOrder: Math.max(0, ...list.map((x) => x.sortOrder)) + 1, updatedAt: now });
  });
  return id;
}
export async function editDegree(id: string, patch: Partial<Pick<DegreeTrack, "name" | "type" | "targetCredits" | "thesisCredits">>) {
  if (id === PRIMARY && "targetCredits" in patch) await setKV(TARGET, patch.targetCredits ?? 0);
  await db.degrees.update(id, { ...patch, updatedAt: Date.now() });
}
export async function setActiveDegree(id: string) {
  const now = Date.now();
  await db.degrees.toCollection().modify((d) => { const on = d.id === id; if (!!d.isActive !== on) { d.isActive = on; d.updatedAt = now; } });
}
/** Moves courses (Moodle, personal, or "m:<id>" for ones typed into the grades page) to a track. */
export async function assignDegree(ids: string[], to: string) {
  const set = new Set(ids), now = Date.now(), degreeId = to === PRIMARY ? undefined : to;
  await db.courses.where("id").anyOf(ids.filter((x) => !x.startsWith("m:"))).modify((c) => { if (degreeId) c.degreeId = degreeId; else delete c.degreeId; c.degreeAt = now; });
  if (ids.some((x) => x.startsWith("m:"))) {
    const list = await getKV<ManualCourse[]>(MANUAL, []);
    await setKV(MANUAL, list.map((m) => (set.has(`m:${m.id}`) ? { ...m, degreeId } : m)));
  }
}
export async function assignSemester(semester: string, onwards: boolean, to: string): Promise<number> {
  const [courses, manual] = [await db.courses.filter((c) => c.role !== "staff").toArray(), await getKV<ManualCourse[]>(MANUAL, [])];
  const ids = [...bySemester(courses, semester, onwards).map((c) => c.id), ...bySemester(manual, semester, onwards).map((m) => `m:${m.id}`)];
  await assignDegree(ids, to);
  return ids.length;
}
/** Deletes a track. Its courses and grades all stay, in the first degree. The first degree itself can't be deleted, only renamed. */
export async function deleteDegree(id: string): Promise<number> {
  if (id === PRIMARY) return 0;
  const [courses, manual, view] = [await db.courses.toArray(), await getKV<ManualCourse[]>(MANUAL, []), await getKV<string>(VIEW, "")];
  const ids = [...courses.filter((c) => c.degreeId === id).map((c) => c.id), ...manual.filter((m) => m.degreeId === id).map((m) => `m:${m.id}`)];
  await assignDegree(ids, PRIMARY);
  const was = await db.degrees.get(id);
  await db.degrees.update(id, { deleted: true, isActive: false, updatedAt: Date.now() });
  if (was?.isActive) await setActiveDegree(PRIMARY);
  if (view === id) await setKV(VIEW, ALL);
  return ids.length;
}
