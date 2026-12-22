/**
 * Emptying Havruta's calendar. Rows are marked deleted (not removed), so a cloud backup or another device does not bring them
 * back, and the last clean-up can be undone. Moodle's own deadlines can't be deleted: they can only be hidden from the calendar.
 */
import { db, getKV, setKV } from "../db/db";

export type Part = "classes" | "blocks" | "items";
export const PARTS: Part[] = ["classes", "blocks", "items"];
export const HIDE_MOODLE = "cal.hideMoodle";
export const LAST_CLEAR = "cal.lastClear";
interface LastClear { at: number; ids: Partial<Record<Part, string[]>>; hidMoodle?: boolean }
interface Row { id: string; deleted?: boolean; updatedAt: number }

const table = (p: Part) => (p === "classes" ? db.classes : p === "blocks" ? db.studyBlocks : db.plannerItems) as unknown as import("dexie").Table<Row, string>;
const live = async (p: Part) => (await table(p).toArray()).filter((r) => !r.deleted);

export async function calendarCounts(): Promise<Record<Part, number>> {
  const [classes, blocks, items] = await Promise.all(PARTS.map(async (p) => (await live(p)).length));
  return { classes, blocks, items };
}

export async function clearCalendar(parts: Part[], hideMoodle: boolean): Promise<number> {
  const at = Date.now(), ids: LastClear["ids"] = {};
  let n = 0;
  await db.transaction("rw", [db.classes, db.studyBlocks, db.plannerItems, db.kv], async () => {
    for (const p of parts) {
      const rows = await live(p);
      ids[p] = rows.map((r) => r.id); n += rows.length;
      await table(p).bulkPut(rows.map((r) => ({ ...r, deleted: true, updatedAt: at })));
    }
    const hid = hideMoodle && !(await getKV<boolean>(HIDE_MOODLE, false));
    if (hid) await setKV(HIDE_MOODLE, true);
    if (n || hid) await setKV(LAST_CLEAR, { at, ids, hidMoodle: hid } satisfies LastClear);
  });
  return n;
}

/** Brings back what the last clean-up removed, except items that changed since. */
export async function undoClear(): Promise<number> {
  const last = await getKV<LastClear | null>(LAST_CLEAR, null);
  if (!last) return 0;
  let n = 0;
  for (const p of PARTS) {
    const rows = (await table(p).bulkGet(last.ids[p] ?? [])).filter((r): r is Row => !!r?.deleted && r.updatedAt === last.at);
    n += rows.length;
    await table(p).bulkPut(rows.map((r) => ({ ...r, deleted: false, updatedAt: Date.now() })));
  }
  if (last.hidMoodle) await setKV(HIDE_MOODLE, false);
  await setKV(LAST_CLEAR, null);
  return n;
}
