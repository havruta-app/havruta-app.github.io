import type { HasDegree } from "./degrees";

/** Newest edit wins, for a course's degree carried by a backup. */
export const mergeDegree = <T extends HasDegree & { degreeAt?: number }>(mine: T | undefined, theirs: T): T => {
  if (!mine || (theirs.degreeAt ?? 0) >= (mine.degreeAt ?? 0)) return theirs;
  const { degreeId: _a, degreeAt: _b, ...rest } = theirs;
  return { ...rest, ...(mine.degreeId ? { degreeId: mine.degreeId } : {}), degreeAt: mine.degreeAt } as T;
};
