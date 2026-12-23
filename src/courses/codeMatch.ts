/**
 * The course's own number, when Moodle's short name hides it (a group number, another way of writing it, or only a
 * name). The university's open course list settles it, so the course's exams, ratings and older posts are one place.
 * Never over a code the student typed.
 */
import { db, getKV, setKV, type Course } from "../db/db";
import { canonicalCode } from "../crypto/hash";
import { codeForms } from "../mail/match";

export interface CatalogEntry { code: string; name: string }
const digits = (s: string) => s.replace(/\D/g, "");
const plain = (s: string) => s.toLowerCase().replace(/[\u0591-\u05C7"'״׳`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = (s: string) => new Set(plain(s).split(" ").filter((w) => w.length >= 3 && !/^\d+$/.test(w)));
const alike = (a: string, b: string) => { const w = words(b); return [...words(a)].some((x) => w.has(x)); };

/** Every run of digit groups in the text, whole or in part: "0368-1105-01" → 0368110501, 03681105, 0368, 110501… */
function numbers(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\d+(?:[\s_.\-/]\d+)*/g)) {
    const p = m[0].split(/\D/).slice(0, 8);
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j <= p.length; j++) out.add(p.slice(i, j).join(""));
  }
  return out;
}

/** `sure`: the number itself is in the course's name, and the names agree. Otherwise only worth suggesting. */
export function matchCode(c: { shortname: string; fullname: string }, list: CatalogEntry[]): { code: string; name: string; sure: boolean } | null {
  for (const text of [c.shortname, c.fullname]) {
    const found = numbers(text), hits = new Map<string, CatalogEntry>();
    for (const x of list) {
      const d = digits(x.code);
      if (d.length >= 4 && [d, ...codeForms(x.code)].some((f) => found.has(f))) hits.set(d, x);
    }
    // The longest number wins: "0368-1105-01" is not also course 1105.
    const best = [...hits.keys()].sort((a, b) => b.length - a.length), top = best.filter((d) => d.length === best[0].length);
    if (top.length > 1) return null;
    const hit = top.length ? hits.get(top[0])! : null;
    if (hit && alike(`${c.shortname} ${c.fullname}`, hit.name)) return { ...pick(hit), sure: true };
    if (hit && top[0].length >= 5) return { ...pick(hit), sure: false };
  }
  const name = plain(c.fullname.replace(/\d{3,}[\d_.\-/]*/g, " ")), same = name.length >= 6 ? list.filter((x) => plain(x.name) === name) : [];
  return same.length === 1 ? { ...pick(same[0]), sure: false } : null;
}
const pick = (x: CatalogEntry) => ({ code: canonicalCode(x.code), name: x.name });

/** Already written the way that university's list writes it: nothing to look up. */
const CLEAN: Record<string, RegExp> = { technion: /^\d{8}$/, tau: /^\d{8}$/, bgu: /^\d{3} \d \d{4}$/, haifa: /^\d{3} \d{4}$/, huji: /^\d{5,6}$/ };
export const looksClean = (campus: string, code: string) => (CLEAN[campus] ?? /^\d{5}$/).test(code);

const AGAIN = 30 * 86400_000;
export const autoKey = (id: string) => `course.codeAuto.${id}`, saidKey = (id: string) => `course.codeHint.${id}`, triedKey = (id: string) => `course.codeTried.${id}`;
export interface CodeHint { code: string; name: string }

/** Runs when a course is opened, at most once a month per course. Stores a sure answer, or a suggestion to show. */
export async function resolveCode(course: Course, now = Date.now()): Promise<void> {
  const [{ isDemo }, { campusOf }, { campusCatalog, hasCatalog }] = await Promise.all([import("../demo/mode"), import("../campus/registry"), import("../campus/catalog")]);
  if (isDemo() || !course.courseCode || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const account = await db.accounts.get(course.accountId), campus = account && campusOf(account.institutionId, account.siteUrl);
  if (!campus || !hasCatalog(campus) || looksClean(campus, course.courseCode)) return;
  const tried = await getKV<{ name: string; at: number } | null>(triedKey(course.id), null), name = `${course.shortname}|${course.fullname}`;
  if ((tried?.name === name && now - tried.at < AGAIN) || (await getKV(`course.code.${course.id}`, ""))) return;
  const { list } = await campusCatalog(campus);
  if (!list.length) return;
  await setKV(triedKey(course.id), { name, at: now });
  const hit = matchCode(course, list);
  if (!hit || hit.code === course.courseCode || (await getKV(`course.codeNo.${course.id}`, "")) === hit.code) return;
  if (!hit.sure) return void (await setKV(saidKey(course.id), { code: hit.code, name: hit.name } satisfies CodeHint));
  await setKV(autoKey(course.id), hit.code);
  await (await import("../moodle/sync")).applyCourseCode(course.id);
}
