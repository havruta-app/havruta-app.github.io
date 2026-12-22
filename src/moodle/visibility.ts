/**
 * What students see of a course, as Moodle has it, and changing it from here.
 * Moodle's own state always wins: it is read again right before a change and right after it.
 */
import { getKV, setKV, type Account, type CourseSection } from "../db/db";
import type { MoodleClient } from "./client";

type Mod = CourseSection["modules"][number];
/** `section`: hidden because its whole unit is hidden. `link`: works from a link, but isn't listed on the course page. */
export type Visibility = "shown" | "hidden" | "section" | "link";
export const visibilityOf = (m: Pick<Mod, "hidden" | "unlisted">, s?: Pick<CourseSection, "hidden">): Visibility => (s?.hidden ? "section" : m.hidden ? "hidden" : m.unlisted ? "link" : "shown");
/** The two marks kept on an item, from Moodle's own fields (sites send numbers, some as text). */
export const marksOf = (m: { visible?: unknown; visibleoncoursepage?: unknown }): Pick<Mod, "hidden" | "unlisted"> =>
  (off(m.visible) ? { hidden: true } : off(m.visibleoncoursepage) ? { unlisted: true } : {});
export const off = (v: unknown) => v !== undefined && v !== null && Number(v) === 0;
/** The course as a student gets it. */
export const forStudents = (list: CourseSection[]): CourseSection[] => list.filter((s) => !s.hidden).map((s) => ({ ...s, modules: s.modules.filter((m) => visibilityOf(m) === "shown") }));

const WAYS = ["core_courseformat_update_course", "core_course_edit_module"] as const;
export type Way = (typeof WAYS)[number] | "";
/** The call this site allows with a personal token. Most sites allow none: then changes are made in Moodle itself. */
export async function visibilityWay(account: Account, client: Pick<MoodleClient, "siteInfo">): Promise<Way> {
  const key = `visWay.${account.id}`, had = await getKV<{ way: Way; at: number } | null>(key, null);
  if (had && Date.now() - had.at < 7 * 86_400_000) return had.way;
  const names = new Set((await client.siteInfo()).functions.map((f) => f.name)), way: Way = WAYS.find((w) => names.has(w)) ?? "";
  await setKV(key, { way, at: Date.now() });
  return way;
}

/** Where the item sits on Moodle's own course page. */
export const moodleItemUrl = (account: Pick<Account, "siteUrl">, moodleCourse: number, cmid?: number) => `${account.siteUrl.replace(/\/$/, "")}/course/view.php?id=${moodleCourse}${cmid ? `#module-${cmid}` : ""}`;

/** Hides or shows one item. "already": Moodle had it that way before we asked. */
export async function changeVisibility(client: Pick<MoodleClient, "call" | "moduleInfo">, way: Way, course: number, cmid: number, hide: boolean): Promise<"done" | "already" | "refused"> {
  const read = async () => { try { return marksOf((await client.moduleInfo(cmid)).cm); } catch { return null; } };
  const right = (m: ReturnType<typeof marksOf> | null) => !!m && (hide ? !!m.hidden : !m.hidden && !m.unlisted);
  if (right(await read())) return "already";
  if (!way) return "refused";
  const verb = hide ? "hide" : "show";
  if (way === "core_courseformat_update_course") await client.call(way, { action: `cm_${verb}`, courseid: course, ids: [cmid] });
  else await client.call(way, { action: verb, id: cmid });
  const now = await read();
  return !now || right(now) ? "done" : "refused";
}
