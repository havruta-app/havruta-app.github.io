/** Reading the degree tracks (degrees.ts has the rules, degreeEdit.ts the changes). */
import { useCallback, useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { ALL, PRIMARY, activeOf, degreeHomes, liveTracks, validView, type DegreeTrack } from "./degrees";

/** The first degree's target has always been kept here; it stays the one place for it. */
export const TARGET = "grades.degreeTarget", VIEW = "degrees.view";
const NONE: DegreeTrack[] = [];

export async function readTracks(): Promise<DegreeTrack[]> {
  const list = liveTracks(await db.degrees.toArray());
  if (!list.some((d) => d.id === PRIMARY)) return list;
  const target = await getKV<number>(TARGET, 0);
  return list.map((d) => (d.id === PRIMARY ? { ...d, targetCredits: target || undefined } : d));
}
/** The tracks, when there are two or more; otherwise empty, and nothing about degrees should show. */
export function useDegrees() {
  const got = useLiveQuery(async () => ({ all: await readTracks(), view: await getKV<string>(VIEW, "") }), []);
  const all = got?.all ?? NONE, tracks = all.length > 1 ? all : NONE;
  return { ready: !!got, tracks, multi: tracks.length > 1, active: tracks.length ? activeOf(tracks) : undefined, view: validView(got?.view ?? "", tracks), setView: (v: string) => setKV(VIEW, v) };
}
export type Sees = (courseId?: string) => boolean;
/** The chosen degree as a filter for any list. What belongs to no course (a personal task, a class not linked to one) is always in. */
export function useLens() {
  const d = useDegrees(), courses = useLiveQuery(() => db.courses.toArray(), []);
  const homes = useMemo(() => degreeHomes(courses ?? [], d.tracks), [courses, d.tracks]);
  const all = !d.multi || d.view === ALL;
  const sees: Sees = useCallback((id) => all || !id || !homes.has(id) || homes.get(id) === d.view, [all, homes, d.view]);
  return { ...d, ready: d.ready && !!courses, homes, sees, all };
}
