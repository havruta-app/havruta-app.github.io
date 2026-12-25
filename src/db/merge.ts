/** Merging one thing edited on two devices, so that neither side's work is lost. Pure; used by snapshot.ts. */
import { MAX_VERSIONS, type Note, type NoteVersion } from "../notes/notes";
import type { SyllabusState } from "../notes/syllabus";

const latest = <T extends { updatedAt?: number }>(a: T, b: T, tie: (x: T) => string): [older: T, newer: T] => {
  const x = a.updatedAt ?? 0, y = b.updatedAt ?? 0;
  return x === y ? (tie(a) <= tie(b) ? [a, b] : [b, a]) : x < y ? [a, b] : [b, a];
};

/** The newer text stays, and the older one becomes an earlier version in the note's history. The same on both devices, whichever merges first. */
export function mergeNote(a: Note, b: Note): Note {
  const [older, newer] = latest(a, b, (n) => n.body);
  const seen = new Set<string>(), all: NoteVersion[] = [...(older.versions ?? []), ...(newer.versions ?? [])];
  if (older.body !== newer.body && older.body.trim() && !all.some((v) => v.body === older.body)) all.push({ at: older.updatedAt, body: older.body });
  const versions = all.sort((x, y) => x.at - y.at || (x.body < y.body ? -1 : 1)).filter((v) => { const k = `${v.at}|${v.body}`; return !seen.has(k) && !!seen.add(k); }).slice(-MAX_VERSIONS);
  return { ...newer, versions };
}

/** Topic by topic: the later mark of each stays. Topics the student typed are joined; one removed stays removed. */
export function mergeSyllabus(a: SyllabusState, b: SyllabusState): SyllabusState {
  const [older, newer] = latest(a, b, (s) => JSON.stringify(s));
  const items = { ...older.items, ...newer.items };
  for (const [k, v] of Object.entries(older.items)) if ((v.at ?? 0) > (newer.items[k]?.at ?? 0)) items[k] = v;
  const gone = { ...older.gone };
  for (const [id, at] of Object.entries(newer.gone ?? {})) gone[id] = Math.max(at, gone[id] ?? 0);
  const have = new Set(newer.custom.map((c) => c.id));
  const custom = [...newer.custom, ...older.custom.filter((c) => !have.has(c.id))].filter((c) => !gone[c.id]);
  const exam = (older.examAt ?? 0) > (newer.examAt ?? 0) || (!newer.examAt && newer.examDate === undefined) ? older : newer;
  return {
    items, custom, ...(Object.keys(gone).length ? { gone } : {}),
    ...(exam.examDate !== undefined ? { examDate: exam.examDate } : {}), ...(exam.examAt ? { examAt: exam.examAt } : {}),
    updatedAt: Math.max(a.updatedAt ?? 0, b.updatedAt ?? 0),
  };
}

/** Dated entries under one key (personal deadlines): the later of each, except those taken back since. */
export function mergeDated<T extends { updatedAt: number }>(a: Record<string, T>, b: Record<string, T>, gone: Record<string, number>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[id], y = b[id], v = !x ? y : !y ? x : y.updatedAt > x.updatedAt ? y : x;
    if (v && !(gone[id] >= v.updatedAt)) out[id] = v;
  }
  return out;
}
export function mergeTimes(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...a };
  for (const [k, at] of Object.entries(b)) out[k] = Math.max(at, out[k] ?? 0);
  return out;
}
