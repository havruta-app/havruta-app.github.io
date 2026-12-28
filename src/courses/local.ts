/**
 * Personal courses: subjects a student creates without Moodle. They live in the same courses table under the
 * account id "local", so notes, flashcards, quizzes, the planner and grades all work with them unchanged.
 * Their social room id is random, so a personal course never meets anyone else's feed.
 */
import { addTombstone, db, getKV, setKV, type Course } from "../db/db";
import { ALL, PRIMARY, activeOf, liveTracks, validView } from "../grades/degrees";

export const LOCAL_ACCOUNT = "local";
export const isLocalCourse = (c: Pick<Course, "accountId"> | undefined | null) => c?.accountId === LOCAL_ACCOUNT;

const randomHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");

export function newLocalCourse(name: string, now = Date.now()): Course {
  const fullname = name.trim().slice(0, 120);
  if (!fullname) throw new Error("NO_NAME");
  const moodleId = now * 1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 1000);
  return { id: `${LOCAL_ACCOUNT}:${moodleId}`, accountId: LOCAL_ACCOUNT, moodleId, shortname: fullname.slice(0, 40), fullname, courseHash: randomHex(32), role: "student", lastSync: now };
}

export async function createLocalCourse(name: string): Promise<Course> {
  const c = newLocalCourse(name), tracks = liveTracks(await db.degrees.toArray());
  if (tracks.length > 1) { // into the degree on screen, so it doesn't vanish the moment it is made
    const view = validView(await getKV<string>("degrees.view", ""), tracks), id = view === ALL ? activeOf(tracks).id : view;
    if (id !== PRIMARY) c.degreeId = id;
    c.degreeAt = Date.now();
  }
  await db.courses.put(c);
  return c;
}

/** Delete a personal course and what was made in it. Notes are marked deleted (so backups agree), cards removed. */
export async function deleteLocalCourse(id: string, now = Date.now()) {
  if (!id.startsWith(`${LOCAL_ACCOUNT}:`)) throw new Error("NOT_LOCAL");
  // Notebooks the student added to it are their own: they stay, as personal ones, with what is in them.
  const more = (await db.notebooks.filter((b) => !b.deleted && b.courseId === id && b.id.startsWith("nb-")).toArray()).map((b) => b.id);
  if (more.length) { const { linkBook } = await import("../notes/books"); for (const b of more) await linkBook(b, undefined); }
  await db.transaction("rw", [db.courses, db.notes, db.flashcards, db.kv], async () => {
    await db.courses.delete(id);
    await db.notes.where("courseId").equals(id).modify({ deleted: true, updatedAt: now });
    await db.flashcards.where("courseId").equals(id).delete(); // the course's own tombstone keeps them out
    await setKV(`study.savedQuizzes.${id}`, []);
    await setKV(`course.links.${id}`, []);
    await addTombstone("courses", id, now);
  });
}
