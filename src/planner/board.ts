/**
 * The task board: the same personal items as the calendar and the dashboard agenda,
 * shown as cards in four columns by status. Meetings and exams are events, not tasks, so they stay off the board.
 */
import { db, type PlannerItem } from "../db/db";

export const COLUMNS = ["todo", "doing", "review", "done"] as const;
export type Column = (typeof COLUMNS)[number];
/** Done cards older than this leave the board (they stay in the calendar). */
export const DONE_KEEP_DAYS = 14;

export const onBoard = (p: PlannerItem) => !p.deleted && (p.kind ?? "homework") !== "meeting" && p.kind !== "exam";

/** "#lab, Exam prep  #lab" → ["lab", "exam prep"]: trimmed, lower case, no "#", no repeats, at most 6 of 24 chars. */
export function parseTags(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const tag = raw.replace(/#/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 24);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= 6) break;
  }
  return out;
}

export interface BoardFilter { courseId?: string; tag?: string; q?: string }

/** Cards per column. Open columns: earliest due first. Done: last finished first, recent ones only. */
export function groupBoard(items: PlannerItem[], f: BoardFilter = {}, nowMs = Date.now()): Record<Column, PlannerItem[]> {
  const q = f.q?.trim().toLowerCase();
  const cols: Record<Column, PlannerItem[]> = { todo: [], doing: [], review: [], done: [] };
  for (const p of items) {
    if (!onBoard(p)) continue;
    if (f.courseId && p.courseId !== f.courseId) continue;
    if (f.tag && !(p.tags ?? []).includes(f.tag)) continue;
    if (q && !p.title.toLowerCase().includes(q) && !(p.tags ?? []).some((x) => x.includes(q))) continue;
    if (p.status === "done" && nowMs - p.updatedAt > DONE_KEEP_DAYS * 86400_000) continue;
    cols[(COLUMNS as readonly string[]).includes(p.status) ? p.status : "todo"].push(p);
  }
  for (const c of COLUMNS) cols[c].sort(c === "done" ? (a, b) => b.updatedAt - a.updatedAt : (a, b) => a.due - b.due || a.title.localeCompare(b.title));
  return cols;
}

/** Every tag in use, most used first. */
export function allTags(items: PlannerItem[]): string[] {
  const n = new Map<string, number>();
  for (const p of items) if (onBoard(p)) for (const x of p.tags ?? []) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([x]) => x);
}

/** The column before or after (for the arrow buttons and the keyboard, where dragging is not possible). */
export function stepColumn(c: Column, dir: 1 | -1): Column | null {
  const i = COLUMNS.indexOf(c) + dir;
  return i >= 0 && i < COLUMNS.length ? COLUMNS[i] : null;
}

/** Moves a card and returns a function that puts it back. */
export async function setStatus(id: string, status: Column): Promise<(() => Promise<void>) | null> {
  const p = await db.plannerItems.get(id);
  if (!p || p.status === status) return null;
  const prev = { status: p.status, updatedAt: p.updatedAt };
  await db.plannerItems.update(id, { status, updatedAt: Date.now() });
  return async () => { await db.plannerItems.update(id, prev); };
}

export const setTags = (id: string, tags: string[]) => db.plannerItems.update(id, { tags: tags.length ? tags : undefined, updatedAt: Date.now() });
