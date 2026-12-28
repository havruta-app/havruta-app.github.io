/**
 * Course notebook logic, pure and tested: [[wiki]] links, backlinks, version history and a line diff,
 * and grouping for the exam formula sheet.
 */
export interface NoteVersion { at: number; body: string }
export interface Note {
  id: string;
  courseId: string;
  title: string;
  body: string;
  tags: string[];
  /** Section (study unit) of the course this note belongs to, free text. */
  unit?: string;
  pinToCheatSheet?: boolean;
  /** Folder inside its course, "Lectures/Week 1"; none = at the top. */
  folder?: string;
  /** An extra notebook it is in (notes/books.ts); none = its course's own. */
  notebookId?: string;
  versions: NoteVersion[];
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
  /** This is the other version of a note that was written on two devices at once (sync/merge.ts): of which note, from which device, and when it was found. */
  conflictOf?: string; conflictDeviceName?: string; conflictDeviceId?: string; conflictDetectedAt?: number;
  /** The device whose version stayed in the note itself. */
  conflictKeptName?: string; conflictKeptId?: string;
}

export const MAX_VERSIONS = 20;
const norm = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

/** Titles a body links to with [[Title]], deduplicated, in order. */
export function wikiLinks(body: string): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const m of body.matchAll(/\[\[([^[\]\n]{1,80})\]\]/g)) {
    const t = m[1].trim();
    if (t && !seen.has(norm(t))) { seen.add(norm(t)); out.push(t); }
  }
  return out;
}

export const findByTitle = <T extends Pick<Note, "title" | "deleted">>(notes: T[], title: string) => notes.find((n) => !n.deleted && norm(n.title) === norm(title));

/** Notes that link to this title. */
export function backlinks<T extends Pick<Note, "id" | "title" | "body" | "deleted">>(notes: T[], target: Pick<Note, "id" | "title">): T[] {
  return notes.filter((n) => !n.deleted && n.id !== target.id && wikiLinks(n.body).some((l) => norm(l) === norm(target.title)));
}

/** The [[ prefix being typed at the cursor, or null. */
export function wikiQuery(text: string, cursor: number): string | null {
  const before = text.slice(0, cursor);
  const m = before.match(/\[\[([^[\]\n]{0,80})$/);
  return m ? m[1] : null;
}

/**
 * Saves the previous body as a version when the change is real: more than `minChars` characters
 * differ in length or content, or `minGapMs` has passed since the last version. Keeps the newest 20.
 */
export function withVersion(versions: NoteVersion[], previous: string, next: string, now: number, opts = { minChars: 40, minGapMs: 10 * 60_000 }): NoteVersion[] {
  if (previous === next || !previous.trim()) return versions;
  const last = versions[versions.length - 1];
  if (last && last.body === previous) return versions;
  const changed = Math.abs(next.length - previous.length) >= opts.minChars || charDistance(previous, next) >= opts.minChars;
  const stale = !last || now - last.at >= opts.minGapMs;
  if (!changed && !stale) return versions;
  return [...versions, { at: now, body: previous }].slice(-MAX_VERSIONS);
}

/** Cheap distance: characters outside the common prefix and suffix. */
function charDistance(a: string, b: string) {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return Math.max(a.length, b.length) - p - s;
}

export type DiffLine = { kind: "same" | "add" | "del"; text: string };
/** Line diff by longest common subsequence. Large inputs fall back to whole replace. */
export function lineDiff(a: string, b: string): DiffLine[] {
  const A = a.split("\n"), B = b.split("\n");
  if (A.length * B.length > 250_000) return [...A.map((text) => ({ kind: "del" as const, text })), ...B.map((text) => ({ kind: "add" as const, text }))];
  const L = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { out.push({ kind: "same", text: A[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ kind: "del", text: A[i++] });
    else out.push({ kind: "add", text: B[j++] });
  }
  while (i < A.length) out.push({ kind: "del", text: A[i++] });
  while (j < B.length) out.push({ kind: "add", text: B[j++] });
  return out;
}

/** Pinned notes for the formula sheet, grouped by unit (units in first-seen order, then notes without one). */
export function cheatSheet<T extends Pick<Note, "unit" | "pinToCheatSheet" | "deleted" | "title">>(notes: T[], unit?: string) {
  const groups = new Map<string, T[]>();
  for (const n of notes) {
    if (n.deleted || !n.pinToCheatSheet) continue;
    if (unit && (n.unit ?? "") !== unit) continue;
    const k = n.unit?.trim() ?? "";
    groups.set(k, [...(groups.get(k) ?? []), n]);
  }
  const keys = [...groups.keys()].sort((x, y) => (x === "" ? 1 : y === "" ? -1 : 0));
  return keys.map((k) => ({ unit: k, notes: groups.get(k)!.sort((a, b) => a.title.localeCompare(b.title)) }));
}
