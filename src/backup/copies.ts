/**
 * Copies of this device's data from before another device's backup was merged in: the first merge of a day keeps one, and
 * the last three days that had one stay. Device-local ("backup." keys never travel).
 */
import { db, getKV, setKV, type KV } from "../db/db";
import { exportSnapshot, validateSnapshot, type Snapshot } from "../db/snapshot";
import { mergeNote, mergeSyllabus } from "../db/merge";
import type { SyllabusState } from "../notes/syllabus";
import { dayKey } from "../planner/focus";

const PRE = "backup.before.", KEEP = 3;
const days = async () => (await db.kv.where("key").startsWith(PRE).primaryKeys()).map((k) => String(k).slice(PRE.length)).sort().reverse();

export async function keepCopy(now = Date.now()) {
  const day = dayKey(now), have = await days();
  if (have.includes(day)) return;
  await setKV(PRE + day, await exportSnapshot());
  await db.kv.bulkDelete(["backup.preMerge", ...have.slice(KEEP - 1).map((d) => PRE + d)]); // the single copy of earlier versions
}

export const copyDays = days;

/**
 * Brings back what the student wrote, as it was that day: notes, cards, the planner, the timetable and syllabus marks.
 * What was added since stays, a note's present text moves to its history, and a card keeps what was learned meanwhile.
 * Dated now, so the other devices take it too.
 */
export async function bringBack(day: string, now = Date.now()): Promise<number> {
  const raw = await getKV<Snapshot | null>(PRE + day, null);
  if (!raw) return 0;
  const s = await validateSnapshot(raw);
  let n = 0;
  await db.transaction("rw", [db.notes, db.flashcards, db.plannerItems, db.classes, db.kv], async () => {
    for (const old of s.notes ?? []) {
      const cur = await db.notes.get(old.id);
      if (cur && !cur.deleted === !old.deleted && cur.body === old.body && cur.title === old.title) continue;
      await db.notes.put(cur ? mergeNote(cur, { ...old, updatedAt: now }) : { ...old, updatedAt: now }); n++;
    }
    for (const old of s.flashcards ?? []) {
      const cur = await db.flashcards.get(old.id);
      if (cur && cur.front === old.front && cur.back === old.back) continue;
      await db.flashcards.put({ ...old, ...(cur ? { ...cur, front: old.front, back: old.back } : {}), updatedAt: now }); n++;
    }
    const same = (a: object, b: object) => JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });
    for (const old of s.plannerItems ?? []) { const cur = await db.plannerItems.get(old.id); if (!cur || !same(cur, old)) { await db.plannerItems.put({ ...old, updatedAt: now }); n++; } }
    for (const old of s.classes ?? []) { const cur = await db.classes.get(old.id); if (!cur || !same(cur, old)) { await db.classes.put({ ...old, updatedAt: now }); n++; } }
    for (const old of (s.kv as KV[]).filter((r) => r.key.startsWith("syllabus."))) {
      const cur = await db.kv.get(old.key);
      if (cur && JSON.stringify(cur.value) === JSON.stringify(old.value)) continue;
      // Marks are dated now. A topic that was removed since comes back under a new id, since its old one stays removed everywhere.
      const v = old.value as SyllabusState, now_ = cur?.value as SyllabusState | undefined, id = new Map(v.custom.filter((c) => now_?.gone?.[c.id]).map((c) => [c.id, crypto.randomUUID()]));
      const key = (k: string) => (id.has(k.slice(2)) ? `c:${id.get(k.slice(2))}` : k);
      const back: SyllabusState = { ...v, items: Object.fromEntries(Object.entries(v.items).map(([k, x]) => [key(k), { ...x, at: now }])), custom: v.custom.map((c) => ({ ...c, id: id.get(c.id) ?? c.id })), examAt: now, updatedAt: now };
      await db.kv.put({ key: old.key, updatedAt: now, value: now_ ? mergeSyllabus(now_, back) : back }); n++;
    }
  });
  return n;
}
