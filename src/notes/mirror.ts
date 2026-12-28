/**
 * The notebooks as real folders and files somewhere else, both ways: <place>/<notebook>/<folders>/<file>. The same engine
 * works for a folder on this computer (disk.ts) and for the student's cloud (cloudBooks.ts); each keeps its own list of what
 * both sides last agreed on, on this device.
 *
 * The rules, for every file: only that side changed: it is read. Only this side changed: it is written, after one more look.
 * Both changed: nothing is overwritten and the student chooses. A note is never deleted because a file was. What is deleted in
 * Havruta stays in the folder on the computer; in the cloud its file goes to the trash there, and the devices tell each other
 * (`ids.drop`). Moved or renamed on one side: the other follows, and the note or the file keeps its identity, so links,
 * cards and marks on a PDF stay with it. A folder is taken away only when it is empty.
 */
import { db, getKV, setKV } from "../db/db";
import type { Notebook } from "./books";
import { placeOf, type CourseLike } from "./folderLink";
import { kindOfFile, MAX_MY_FILE, type MyFile } from "./myFiles";
import { MAX_VERSIONS, withVersion, type Note } from "./notes";
import { numbered, numberedFile, unnumber } from "../util/numbered";
import { addFolder, bookOf, cleanFolder, createNote, fileNameOf, foldersKv, FOLDERS_KEY, GENERAL, inside, isNoteFile, joinPath, lastOf, MAX_NOTE_FILE, moveFolder, MOVES_KEY, parentOf, placeIn, splitFile, titleOfFile, typing, type Folders, type Move } from "./tree";

export interface Entry { path: string; size: number; mod: number; /** Changes with the content, where the place has such a mark. */ ver?: string; /** The place's own id: the same after a move. */ ref?: string; /** Which note or file it is, written on it (Google Drive). */ tag?: string; read(): Promise<Blob> }
export interface Listing { files: Entry[]; dirs: string[]; /** There was more than one reading takes. */ partial?: boolean }
export interface Store {
  list(): Promise<Listing>;
  stat(path: string, ref?: string): Promise<Entry | null>;
  /** Names in a folder, in lower case. */ names(dir: string): Promise<Set<string>>;
  /** Writes a file, with the folders on the way. `old`: the version that may be replaced. null: it changed a moment ago, and was left alone. */
  put(path: string, data: Blob, old?: Entry, id?: string): Promise<Entry | null>;
  move(from: Entry, to: string): Promise<Entry>;
  mkdir(path: string): Promise<void>;
  /** A folder with all it holds, also what Havruta does not know. Returns its files: the old path, and the file as it is now. */ moveDir(from: string, to: string): Promise<[string, Entry][]>;
  /** Only when it is empty. */ rmdir(path: string): Promise<boolean>;
  /** In the cloud: writes on a file which note it is. */ mark?(e: Entry, id: string): Promise<void>;
  /** In the cloud: to its trash. */ trash?(e: Entry): Promise<void>;
  /** Nothing is seen there but what Havruta made. */ own?: boolean;
}
/** What is known about one file. `off`: it is gone from there, and stays only here. `gone`: deleted here, and its file is left alone or can't be taken away yet. */
export interface Rec { path: string; mtime: number; size: number; ver?: string; ref?: string; /** A note's text, or which version of a file. */ hash: string; title: string; book: string; folder: string; kind?: "file"; clash?: boolean; off?: boolean; gone?: boolean; /** The other devices know it was deleted: since when. */ goneAt?: number }
export type DiskMap = Record<string, Rec>;
/** Which folder of which notebook a folder there is. `as`: what it was when it got its place; different means it has to move. */
interface Dir { book: string; folder: string; as: string; title?: string; off?: boolean; drop?: boolean }
interface Dirs { seen: number; at: Record<string, Dir>; /** New here the last time, and not taken in yet (see `ids`). */ fresh?: string[] }
export interface DiskState { at: number; locked?: boolean; failed?: boolean; added: number; updated: number; written: number; clashes: number; /** Files too big or too many to bring here. */ skipped?: number; /** Something here was put in the cloud, so the other devices should look. */ news?: true; /** Something was taken out of it. */ binned?: true; /** Things made before the folder was connected, and not written to it. */ older?: number }

export interface Side {
  store: Store; keys: { map: string; dirs: string };
  /** The folder on this computer: PDFs also remember their own file (`MyFile.disk`), which the PDF studio writes to. */ onDisk?: boolean;
  courses: (CourseLike & { name: string })[]; /** What was made before this is not written unless asked for. */ since: number; /** Folders that were here when it was connected. */ old?: string[]; now?: number;
  /** The cloud: which file and which folder is which, agreed between the devices. What another device made a moment ago may not be on the list yet, and is taken in the next time. */
  ids?: { get(e: Entry): { id: string; at: number; dead?: true } | undefined; /** One file, by who it is. `dead`: deleted in Havruta on some device. */ of(id: string): { at: number; dead?: true } | undefined; drop(id: string, path: string, ref?: string): void; put(id: string, path: string, ref?: string): void;
    /** Whether the sync between the devices knows this file as deleted, and since when. */ tomb(id: string): Promise<number>; /** Tells it so. */ bury(f: { id: string; title: string; size: number }): Promise<void>;
    /** Should this device put it there? One written on another device a moment ago is on its way from there, and would go up twice. */ mine(id: string): Promise<boolean>; book(path: string): { id: string; title: string } | undefined; putBook(id: string, path: string, title: string): void };
  /** Larger files are left out. */ max?: number;
}

/** Short and stable (cyrb53): tells texts apart, not a seal. */
export function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${s.length.toString(36)}.${((b >>> 0) * 4294967296 + (a >>> 0)).toString(36)}`;
}
/** Windows and Mac see "A.md" and "a.md" as one file, and a Mac may spell a name in another way. */
export const low = (p: string) => p.normalize("NFC").toLowerCase();
const same = async (a: Blob, b: Blob) => { if (a.size !== b.size) return false; const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]), p = new Uint8Array(x), q = new Uint8Array(y); return p.every((v, i) => v === q[i]); };
const stamp = (f: Pick<MyFile, "size" | "lastModified">) => `${f.size}:${f.lastModified ?? 0}`;
const safe = (folder: string) => low(folder.split("/").map(fileNameOf).join("/"));
export const folderKey = (book: string, folder: string) => `${book}\n${folder}`;
const extOf = (name: string) => name.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? "";
/** The name a file gets there. */
const nameFor = (x: Item, old?: string) => (x.note ? `${fileNameOf(x.title)}${(old && extOf(old)) || ".md"}` : `${fileNameOf(x.title.slice(0, x.title.length - extOf(x.title).length))}${extOf(x.title)}`);
/** A file's name without a number and in small letters. */
const plainName = (path: string) => { const n = low(lastOf(path)), ext = extOf(n); return unnumber(n.slice(0, n.length - ext.length)).bare + ext; };
/** How long another device has to tell which note a new file is. */
const FRESH = 120_000; export const LATE = 600_000;
/** In the list: a second copy of a note in the cloud, which nobody claims. */
const DOUBLE = "double:";
/** The files that can be brought in by themselves from outside, in one reading. */
const MAX_IN = 300 * 1024 * 1024;

interface Item { id: string; title: string; book: string; folder: string; at: number; dead: boolean; note?: Note; file?: MyFile }

/** Older lists named the notebook by its course. */
export async function readMap(key: string): Promise<DiskMap> { const m = await getKV<Record<string, Rec & { courseId?: string }>>(key, {}); return Object.fromEntries(Object.entries(m).map(([id, { courseId, ...r }]) => [id, { ...r, book: r.book ?? courseId ?? GENERAL }])); }

/** Where a new file of this notebook and folder goes there. The place is remembered with the next reading. */
export async function pathThere(c: Side, x: { courseId: string; notebookId?: string; dir?: string; name: string }): Promise<string> {
  const live = new Map((await db.notebooks.toArray()).filter((b) => !b.deleted).map((b) => [b.id, b])), book = bookOf(x, live), folder = cleanFolder(x.dir), at = Object.entries((await getKV<Dirs>(c.keys.dirs, { seen: 0, at: {} })).at).filter(([, d]) => !d.off && d.book === book);
  let top = at.find(([, d]) => d.folder === folder)?.[0], rest = ""; for (let f = folder; top === undefined && f; f = parentOf(f)) { rest = joinPath(fileNameOf(lastOf(f)), rest); top = at.find(([, d]) => d.folder === parentOf(f))?.[0]; }
  if (top === undefined) {
    if (book === GENERAL) top = "";
    else if (!live.has(book) || !book.startsWith("nb-")) top = (await c.store.list()).dirs.filter((d) => { const p = placeOf(`${d}/x`, {}, c.courses); return p?.courseId === book && p.base === d; }).sort((a, b) => a.length - b.length)[0];
    top ??= fileNameOf(live.get(book)?.title || (c.courses.find((q) => q.id === book)?.name ?? book));
  }
  const dir = joinPath(top, rest), ext = extOf(x.name), bare = fileNameOf(x.name.slice(0, x.name.length - ext.length)), has = await c.store.names(dir);
  return joinPath(dir, numbered(bare, (n) => has.has(low(n)), ext));
}

/** One reading, both ways. `only`: just this note or file, right after it was saved. `all`: write what is older too. */
export async function syncMirror(c: Side, o: { only?: string; all?: boolean } = {}): Promise<DiskState> {
  // Came from a linked folder of another device: it travels with the list of files (sync/blobs.ts), and not here too.
  const apart = new Set(c.onDisk ? [] : (await db.syncRows.where("d").equals("files").filter((x) => !!(x.keep as { v?: { ext?: true } } | undefined)?.v?.ext).toArray()).map((x) => x.id.slice(5)));
  const now = c.now ?? Date.now(), { store } = c, r: DiskState = { at: now, added: 0, updated: 0, written: 0, clashes: 0 };
  const map = await readMap(c.keys.map), log = await getKV<Move[]>(MOVES_KEY, []), last = log.at(-1)?.n ?? 0, kept = await getKV<Dirs>(c.keys.dirs, { seen: last, at: {} }), dirs = new Map<string, Dir & { path: string }>(Object.entries(kept.at).map(([path, d]) => [low(path), { ...d, path }]));
  const newDirs: string[] = [];
  let seen = kept.seen, L: Listing | null = null, there = new Set<string>();
  const books = new Map<string, Notebook>(), items = new Map<string, Item>(); let folders: Folders = {}, linked = new Set<string>();
  const extra = { has: (id: string) => id.startsWith("nb-") && books.has(id) };
  const itemOf = (x: { note: Note } | { file: MyFile }): Item => ("note" in x ? { id: x.note.id, title: x.note.title, book: bookOf(x.note, extra), folder: cleanFolder(x.note.folder), at: x.note.createdAt, dead: !!x.note.deleted, note: x.note } : { id: x.file.id, title: x.file.name, book: bookOf(x.file, extra), folder: cleanFolder(x.file.dir), at: x.file.addedAt, dead: false, file: x.file });
  const readBooks = async () => { books.clear(); for (const b of await db.notebooks.toArray()) if (!b.deleted) books.set(b.id, b); };
  const load = async () => {
    await readBooks(); folders = await foldersKv(); items.clear();
    for (const n of await db.notes.toArray()) items.set(n.id, itemOf({ note: n }));
    const files = await db.myFiles.toArray(); linked = new Set(files.filter((f) => f.source === "folder").map((f) => `${f.name}:${f.size}:${f.lastModified}`));
    for (const f of files) if (f.source === "import" && !f.disk?.own && !apart.has(f.id)) items.set(f.id, itemOf({ file: f }));
  };
  const fresh1 = async (id: string): Promise<Item | null> => { const n = await db.notes.get(id); if (n) return itemOf({ note: n }); const f = apart.has(id) ? undefined : await db.myFiles.get(id); return f && f.source === "import" && !f.disk?.own ? itemOf({ file: f }) : null; };
  const list = async () => { L = await store.list(); there = new Set(L.dirs.map(low)); return L; };

  /* ---------- which folder is which ---------- */
  const setDir = (path: string, book: string, folder: string, title?: string) => { dirs.set(low(path), { path, book, folder, as: folderKey(book, folder), ...(title !== undefined ? { title } : {}) }); };
  const dirFor = (book: string, folder: string) => [...dirs.values()].filter((d) => d.book === book && d.folder === folder && !d.off && !d.drop).sort((a, b) => a.path.length - b.path.length)[0];
  const bookName = (id: string) => (books.get(id)?.title || c.courses.find((x) => x.id === id)?.name) ?? id;
  /** A path next to `want` that no other folder has. One that is there already, and is nobody's, is taken. */
  const freeDir = (want: string) => numbered(want, (p) => dirs.has(low(p)) && !dirs.get(low(p))!.off);
  /** The folder there for a folder here, now or about to be made. */
  const dirOf = async (book: string, folder: string): Promise<string> => {
    const hit = dirFor(book, folder); if (hit) return hit.path;
    if (folder) { const p = freeDir(joinPath(await dirOf(book, parentOf(folder)), fileNameOf(lastOf(folder)))); setDir(p, book, folder); return p; }
    if (book === GENERAL) return "";
    if (!extra.has(book)) { // the course's folder that is there already, under whatever name the student gave it
      const l = L ?? (await list()), p = l.dirs.filter((d) => !dirs.has(low(d))).sort((a, b) => a.length - b.length).find((d) => { const x = placeOf(`${d}/x`, {}, c.courses); return x?.courseId === book && x.base === d; });
      if (p) { setDir(p, book, ""); return p; }
    }
    const title = bookName(book), p = freeDir(fileNameOf(title)); setDir(p, book, "", title); return p;
  };
  /** A folder's name as it is here: there, some letters had to be replaced. */
  const grow = (book: string, folder: string, rest: string[]) => {
    const have = new Set([...(folders[book] ?? []), ...[...items.values()].filter((x) => x.book === book && !x.dead).map((x) => x.folder)].flatMap((p) => p.split("/").map((_, i, a) => a.slice(0, i + 1).join("/"))));
    let at = folder; for (const x of rest) at = [...have].find((p) => parentOf(p) === at && safe(lastOf(p)) === low(x)) ?? joinPath(at, x);
    return cleanFolder(at);
  };
  /** Where something in this folder there belongs here. A new folder at the top is a new notebook. */
  const place = async (dir: string): Promise<{ book: string; folder: string }> => {
    if (!dir) return { book: GENERAL, folder: "" };
    const p = dir.split("/"), up = p.map((_, i) => ({ d: dirs.get(low(p.slice(0, p.length - i).join("/"))), rest: p.slice(p.length - i) })).filter((x) => x.d && !x.d.off && !x.d.drop) as { d: Dir & { path: string }; rest: string[] }[];
    if (up[0] && !up[0].rest.length) return { book: up[0].d.book, folder: up[0].d.folder };
    const near = up.find((x) => x.d.book !== GENERAL); if (near) return { book: near.d.book, folder: grow(near.d.book, near.d.folder, near.rest) };
    const own = [...books.values()].find((b) => extra.has(b.id) && low(fileNameOf(b.title)) === low(p[0]) && !dirFor(b.id, "")); if (own && !up.length) { setDir(p[0], own.id, "", own.title); return { book: own.id, folder: grow(own.id, "", p.slice(1)) }; }
    const course = placeOf(`${dir}/x`, {}, c.courses); if (course) { if (!dirs.has(low(course.base)) && !dirFor(course.courseId, "")) setDir(course.base, course.courseId, ""); return { book: course.courseId, folder: grow(course.courseId, "", course.dir ? course.dir.split("/") : []) }; }
    if (up[0]) return { book: GENERAL, folder: grow(GENERAL, up[0].d.folder, up[0].rest) };
    const agreed = c.ids?.book(p[0]), known = agreed && /^nb-[\w-]{8,64}$/.test(agreed.id) && !(await db.notebooks.get(agreed.id)) ? agreed : undefined; // its own row, with the color and the course, comes with the backup and is the newer one
    const b: Notebook = { id: known?.id ?? `nb-${crypto.randomUUID()}`, title: (known?.title || p[0]).slice(0, 80), createdAt: now, updatedAt: known ? 1 : now }; await db.notebooks.put(b); books.set(b.id, b); setDir(p[0], b.id, "", b.title);
    return { book: b.id, folder: cleanFolder(p.slice(1).join("/")) };
  };
  /** From a file whose place both sides know: its folder and those above it. */
  const learn = (path: string, book: string, folder: string) => { let p = parentOf(path), f = folder; while (p && !dirs.has(low(p))) { if (f ? low(fileNameOf(lastOf(f))) !== low(lastOf(p)) : book === GENERAL) return; setDir(p, book, f); if (!f) return; p = parentOf(p); f = parentOf(f); } };

  /* ---------- one file ---------- */
  const differs = (e: Entry, k: { size: number; mtime: number; ver?: string }) => (e.ver !== undefined ? e.ver !== k.ver : e.size !== k.size || e.mod !== k.mtime);
  const agree = async (x: Item, e: Entry, h: string) => {
    map[x.id] = { path: e.path, mtime: e.mod, size: e.size, ...(e.ver !== undefined ? { ver: e.ver } : {}), ...(e.ref ? { ref: e.ref } : {}), hash: h, title: x.title, book: x.book, folder: x.folder, ...(x.file ? { kind: "file" as const } : {}) };
    c.ids?.put(x.id, e.path, e.ref); if (store.mark && e.tag !== x.id) { await store.mark(e, x.id); e.tag = x.id; } if (!x.file) return;
    if (c.onDisk) await db.myFiles.update(x.id, { disk: { path: e.path, size: e.size, mod: e.mod } });
  };
  const freeName = async (dir: string, name: string) => { const has = await store.names(dir); return joinPath(dir, numberedFile(name, (n) => has.has(low(n)), extOf(name))); };
  const bodyOf = (x: Item) => (x.note ? new Blob([x.note.body], { type: "text/markdown" }) : x.file!.blob);
  const create = async (x: Item) => { if (x.file && x.file.size > (c.max ?? Infinity)) { r.skipped = (r.skipped ?? 0) + 1; return; } const e = await store.put(await freeName(await dirOf(x.book, x.folder), nameFor(x)), bodyOf(x), undefined, x.id); if (e) { await agree(x, e, x.note ? hash(x.note.body) : stamp(x.file!)); r.written++; } };
  const text = async (e: Entry) => splitFile(await (await e.read()).text());

  /** The file there is newer: it takes the place of the text here. */
  const pullNote = async (n: Note, e: Entry, body: string) => {
    // Reading the file took a moment. Written here meanwhile: leave both, and the next reading sees that both changed.
    const next = await db.transaction("rw", db.notes, async () => {
      const cur = await db.notes.get(n.id); if (!cur || cur.deleted || cur.body !== n.body || typing.has(n.id)) return null;
      const x = { ...cur, body, versions: withVersion(cur.versions, cur.body, body, now), updatedAt: Date.now() }; await db.notes.put(x); return x;
    });
    if (next) { await agree(itemOf({ note: next }), e, hash(body)); r.updated++; }
  };
  const toFile = async (e: Entry, name: string, courseId: string, more: Partial<MyFile>) => { const { toMyFile } = await import("./importFiles"), b = await e.read(); return toMyFile(new File([b], name, { type: b.type || (/\.pdf$/i.test(name) ? "application/pdf" : ""), lastModified: e.mod || now }), courseId, more); };
  const pullFile = async (f: MyFile, e: Entry) => {
    const made = await toFile(e, f.name, f.courseId, {});
    const next = await db.transaction("rw", db.myFiles, async () => {
      const cur = await db.myFiles.get(f.id); if (!cur || stamp(cur) !== stamp(f)) return null;
      const x: MyFile = { ...cur, blob: made.blob, text: made.text, size: made.size, lastModified: made.lastModified, ...(!c.onDisk && cur.disk ? { disk: { ...cur.disk, wait: true as const } } : {}) }; await db.myFiles.put(x); return x;
    });
    if (next) { await agree(itemOf({ file: next }), e, stamp(next)); r.updated++; }
  };
  /** Both sides changed a file in the cloud: this one stays as a copy of its own, and goes up next to the other. */
  const splitFileCopy = async (x: Item, e: Entry) => { const f = x.file!, id = crypto.randomUUID(), copy: MyFile = { ...f, id, name: numberedFile(f.name, (n) => n === f.name, extOf(f.name)), disk: undefined }; await db.myFiles.put(copy); await create(itemOf({ file: copy })); await pullFile(f, e); };

  const pair = async (x: Item, e: Entry) => {
    const rec = map[x.id], moved = rec.title !== x.title || rec.book !== x.book || rec.folder !== x.folder; let at = e;
    if (x.note) {
      const mine = hash(x.note.body); if (!rec.clash && !rec.off && !differs(e, rec) && mine === rec.hash && !moved) return;
      const s = await text(e), theirs = hash(s.body);
      if (theirs !== mine && theirs !== rec.hash && (mine !== rec.hash || typing.has(x.id))) {
        if (x.note.versions.some((v) => v.body === s.body)) rec.hash = theirs; // an earlier text of this very note: the newer one goes there
        else { map[x.id] = { ...rec, off: undefined, clash: true }; r.clashes++; return; }
      }
      if (theirs !== mine && theirs !== rec.hash) return pullNote(x.note, e, s.body);
      if (theirs !== mine) { const out = s.head + x.note.body, w = await store.put(e.path, new Blob([s.crlf ? out.replace(/\n/g, "\r\n") : out], { type: "text/markdown" }), e); if (!w) return; at = w; r.written++; await agree(x, at, mine); } // changing right now: next time
      else await agree(x, e, mine);
    } else {
      const f = x.file!, known = c.onDisk && f.disk ? { size: f.disk.size, mtime: f.disk.mod } : rec, wait = c.onDisk && f.disk ? !!f.disk.wait || (stamp(f) !== rec.hash && !differs(e, rec)) : stamp(f) !== rec.hash;
      const other = differs(e, known), mine = wait || (other && (await db.pdfDrafts.where("id").equals(x.id).filter((d) => !d.done).count()) > 0);
      if (other && mine && !(await same(await e.read(), f.blob))) { if (c.onDisk) { map[x.id] = { ...rec, off: undefined, clash: true }; r.clashes++; return; } return splitFileCopy(x, e); } // on the computer the PDF studio asks, when it is opened
      if (other && !mine) return (await same(await e.read(), f.blob)) ? agree(x, e, stamp(f)) : pullFile(f, e);
      if (wait && !other) { const w = await store.put(e.path, f.blob, e); if (!w) return; at = w; r.written++; await agree(x, at, stamp(f)); }
      else if (other || moved || rec.clash || rec.off || rec.hash !== stamp(f)) await agree(x, e, stamp(f));
    }
    if (!moved) return;
    // Renamed or moved here: the file follows.
    const old = parentOf(at.path), goal = rec.book === x.book && rec.folder === x.folder ? old : await dirOf(x.book, x.folder), name = nameFor(x, lastOf(at.path));
    if (low(goal) === low(old) && (low(name) === low(lastOf(at.path)) || rec.title === x.title)) return;
    const now1 = await store.move(at, await freeName(goal, rec.title === x.title ? lastOf(at.path) : name)); await agree(x, now1, map[x.id].hash); r.updated++;
  };

  const finish = async () => {
    r.clashes = Object.values(map).filter((x) => x.clash).length;
    if (c.ids) for (const d of dirs.values()) if (!d.folder && !d.off && extra.has(d.book)) c.ids.putBook(d.book, d.path, books.get(d.book)!.title);
    await setKV(c.keys.map, map); await setKV(c.keys.dirs, { seen, ...(newDirs.length ? { fresh: newDirs } : {}), at: Object.fromEntries([...dirs.values()].map(({ path, ...d }) => [path, d])) } satisfies Dirs);
    return r;
  };

  /** One file that can't be read or written now (open in another program) does not hold up the others. */
  const each = async (f: () => Promise<void>) => { try { await f(); } catch (e) { if (!c.onDisk || (e as DOMException)?.name === "NotAllowedError") throw e; r.failed = true; console.warn("mirror", (e as Error).name); } };
  try {
  if (o.only && (last <= seen || !dirs.size)) {
    await readBooks(); const x = await fresh1(o.only), rec = map[o.only];
    if (x && !x.dead) {
      if (!rec && x.file?.disk?.path && c.onDisk) map[x.id] = { path: x.file.disk.path, mtime: x.file.disk.mod, size: x.file.disk.size, hash: x.file.disk.wait ? "" : stamp(x.file), title: x.title, book: x.book, folder: x.folder, kind: "file" };
      else if (!rec) { if (o.all || x.at >= c.since) await create(x); }
      else if (!rec.off) { const e = await store.stat(rec.path, rec.ref); if (e) await pair(x, e); }
    }
    return finish();
  }

  /* ---------- everything ---------- */
  await load(); await list();
  if (o.all) for (const [id, x] of Object.entries(map)) if (x.off && items.has(id) && !items.get(id)!.dead) { delete map[id]; const f = items.get(id)!.file; if (f?.disk && c.onDisk) { delete f.disk; await db.myFiles.update(id, { disk: undefined }); } }
  if (c.onDisk) for (const x of items.values()) if (x.file?.disk?.path && !map[x.id]) map[x.id] = { path: x.file.disk.path, mtime: x.file.disk.mod, size: x.file.disk.size, hash: x.file.disk.wait ? "" : stamp(x.file), title: x.title, book: x.book, folder: x.folder, kind: "file" };
  if (c.onDisk) for (const [id, rec] of Object.entries(map)) { const d = items.get(id)?.file?.disk; if (d?.path && low(d.path) !== low(rec.path)) rec.path = d.path; } // the studio wrote it somewhere else
  for (const rec of Object.values(map)) if (!rec.off && !rec.gone && there.has(low(parentOf(rec.path)))) learn(rec.path, rec.book, rec.folder);

  /** Folders renamed or moved here since the last reading. */
  const follow = async () => {
    for (const m of await getKV<Move[]>(MOVES_KEY, [])) if (m.n > seen) {
      seen = m.n; const top = m.to === null ? parentOf(m.from) : m.to, turn = (p: string) => cleanFolder(joinPath(top, p.slice(m.from.length).replace(/^\//, "")));
      for (const d of dirs.values()) if (d.book === m.book && inside(d.folder, m.from)) { if (m.to === null && d.folder === m.from) d.drop = true; else { d.folder = turn(d.folder); d.book = m.toBook; } }
      for (const x of Object.values(map)) if (x.book === m.book && inside(x.folder, m.from) && !(m.to === null && x.folder === m.from)) { x.folder = turn(x.folder); x.book = m.toBook; }
    }
  };
  await follow();
  /** Paths there after a folder got a new one. */
  const repath = async (from: string, to: string, got?: Map<string, Entry>) => {
    const f = low(from), turn = (p: string) => (low(p) === f ? to : low(p).startsWith(`${f}/`) ? joinPath(to, p.slice(from.length + 1)) : null);
    for (const [id, x] of Object.entries(map)) { const p = turn(x.path); if (!p) continue; const e = got?.get(low(x.path)); x.path = p; if (e) Object.assign(x, { mtime: e.mod, size: e.size, ver: e.ver, ref: e.ref ?? x.ref });
      if (!x.gone) c.ids?.put(id, p, x.ref); if (x.kind && !x.gone) { const d = c.onDisk ? items.get(id)?.file?.disk : undefined; if (d) { d.path = p; if (e) { d.size = e.size; d.mod = e.mod; } await db.myFiles.update(id, { disk: { ...d } }); } } }
    for (const d of [...dirs.values()]) { const p = turn(d.path); if (p) { dirs.delete(low(d.path)); d.path = p; dirs.set(low(p), d); } }
  };
  let changed = false;
  for (const d of [...dirs.values()].sort((a, b) => a.path.split("/").length - b.path.split("/").length)) {
    const renamed = !d.folder && d.title !== undefined && extra.has(d.book) && books.get(d.book)!.title !== d.title;
    if (d.off || d.drop || (d.as === folderKey(d.book, d.folder) && !renamed)) continue;
    const wasThere = there.has(low(d.path)); if (!wasThere && !changed) { dirs.delete(low(d.path)); continue; }
    const twin = [...dirs.values()].find((x) => x !== d && x.book === d.book && x.folder === d.folder && !x.off && !x.drop && x.as === folderKey(x.book, x.folder));
    d.drop = true; const up = d.folder ? await dirOf(d.book, parentOf(d.folder)) : parentOf(d.path); delete d.drop;
    let goal = twin?.path ?? joinPath(up, fileNameOf(d.folder ? lastOf(d.folder) : books.get(d.book)?.title || lastOf(d.path)));
    if (low(goal) !== low(d.path) && !`${low(goal)}/`.startsWith(`${low(d.path)}/`)) {
      if (!twin) goal = numbered(goal, (p) => low(p) !== low(d.path) && (there.has(low(p)) || dirs.has(low(p))));
      if (low(goal) !== low(d.path)) { const from = d.path, got = new Map((await store.moveDir(from, goal)).map(([p, e]) => [low(p), e])); if (twin) dirs.delete(low(from)); await repath(from, goal, got); if (twin) dirs.set(low(goal), twin); changed = true; r.updated++; }
    }
    d.as = folderKey(d.book, d.folder); if (!d.folder && d.title !== undefined) d.title = books.get(d.book)?.title ?? d.title;
  }
  if (changed) await list();

  /* Folders renamed or moved there: the files in them say which is which. */
  const lost = [...dirs.values()].filter((d) => !d.off && !d.drop && !there.has(low(d.path))).sort((a, b) => a.path.length - b.path.length), byPath = new Map(L!.files.map((e) => [low(e.path), e]));
  /** The file there that a note was last seen as. Where names may repeat, the place's own id decides and not the name. */
  const at = (x: Rec) => { const e = byPath.get(low(x.path)); return e && store.own && x.ref && e.ref !== x.ref ? undefined : e; };
  for (const d of lost) {
    if (there.has(low(d.path)) || dirs.get(low(d.path)) !== d) continue;
    const mine = Object.values(map).filter((x) => !x.off && low(x.path).startsWith(`${low(d.path)}/`)).map((x) => ({ rel: x.path.slice(d.path.length + 1), x })), open = L!.dirs.filter((p) => !dirs.has(low(p)));
    let best = "", score = 0;
    if (mine.length) for (const p of open) { const n = mine.filter(({ rel, x }) => { const e = byPath.get(low(`${p}/${rel}`)); return e && (e.ref && x.ref ? e.ref === x.ref : e.size === x.size && (e.mod === x.mtime || x.size > 0)); }).length; if (n > score) { best = p; score = n; } }
    else { const bare = (p: string) => !L!.files.some((e) => low(e.path).startsWith(`${low(p)}/`)), near = open.filter((p) => low(parentOf(p)) === low(parentOf(d.path)) && bare(p)); if (near.length === 1 && lost.filter((x) => low(parentOf(x.path)) === low(parentOf(d.path)) && !there.has(low(x.path))).length === 1) { best = near[0]; score = 1; } }
    // Renamed and changed at once: the same names in a new folder next to it.
    if (!best && mine.length) { const near = open.filter((p) => low(parentOf(p)) === low(parentOf(d.path)) && mine.every(({ rel }) => byPath.has(low(`${p}/${rel}`)))); if (near.length === 1) { best = near[0]; score = mine.length; } }
    if (!best || score * 2 < mine.length) continue;
    const from = d.path, name = lastOf(best); await repath(from, best);
    if (!d.folder) { if (extra.has(d.book) && low(name) !== low(fileNameOf(books.get(d.book)!.title))) { await db.notebooks.update(d.book, { title: name, updatedAt: Date.now() }); await readBooks(); } if (d.title !== undefined) d.title = books.get(d.book)?.title ?? d.title; }
    else {
      d.drop = true; const up = await place(parentOf(best)); delete d.drop;
      const to = cleanFolder(joinPath(up.folder, low(name) === low(fileNameOf(lastOf(d.folder))) ? lastOf(d.folder) : name));
      if (to !== d.folder || up.book !== d.book) { await follow(); await moveFolder(d.book, d.folder, to, up.book); await follow(); for (const x of dirs.values()) if (low(x.path) === low(best) || low(x.path).startsWith(`${low(best)}/`)) x.as = folderKey(x.book, x.folder); }
    }
    r.updated++; changed = true;
  }
  if (changed) await load();

  if (L!.partial) for (const rec of Object.values(map)) if (!byPath.has(low(rec.path)) && !rec.gone) { const e = await store.stat(rec.path, rec.ref); if (e) byPath.set(low(rec.path), e); }

  /* Files moved or renamed there. */
  const known = new Set<Entry>(), read = new Map<Entry, Awaited<ReturnType<typeof text>>>(), textOf = async (e: Entry) => { let s = read.get(e); if (!s) read.set(e, (s = await text(e))); return s; };
  /** What was deleted in Havruta goes from the cloud too, on whichever device sees it first. One that can't be taken away now is tried again next time. */
  const bin = async (e: Entry, id?: string) => { try { await store.trash!(e); } catch (x) { console.warn("trash", (x as Error).message); return false; } finally { if (id) c.ids!.drop(id, e.path, e.ref); } byPath.delete(low(e.path)); L!.files = L!.files.filter((x) => x !== e); r.binned = true; return true; };
  if (c.ids && store.own) {
    // A file whose name repeats may be listed under another number now that one of them is gone: still the same file.
    const byRef = new Map(L!.files.map((e) => [e.ref, e])); for (const x of Object.values(map)) { const e = x.ref ? byRef.get(x.ref) : undefined; if (e && low(e.path) !== low(x.path) && low(parentOf(e.path)) === low(parentOf(x.path)) && plainName(e.path) === plainName(x.path)) x.path = e.path; }
    // Two devices put the same one there at the same moment. Every device keeps the same of the two (the older), and no word that is only in the other is lost.
    const first = new Map<string, Entry>();
    for (const e of [...L!.files]) {
      if (!e.tag) continue; const keep = first.get(e.tag); if (!keep) { first.set(e.tag, e); continue; }
      const x = items.get(e.tag), rec = map[e.tag]; if (!x) continue; if (x.dead) { await bin(e); continue; }
      if (x.note) {
        const body = (await textOf(e)).body, main = (await textOf(keep)).body;
        if (body !== main && body.trim()) await db.notes.where("id").equals(x.id).modify((n) => { if (n.body !== body && !n.versions.some((v) => v.body === body)) n.versions = [...n.versions, { at: e.mod || now, body }].slice(-MAX_VERSIONS); });
        if (rec && rec.ref !== keep.ref) map[e.tag] = { ...rec, path: keep.path, ref: keep.ref, mtime: keep.mod, size: keep.size, ver: keep.ver, hash: hash(main), off: undefined, clash: undefined };
      } else if (!(await same(await e.read(), await keep.read()))) { e.tag = `cl-${hash(e.ref!).replace(".", "-")}`; continue; } // written on in both: a file of its own
      else if (rec && rec.ref !== keep.ref) map[e.tag] = { ...rec, path: keep.path, ref: keep.ref, mtime: keep.mod, size: keep.size, ver: keep.ver, off: undefined, clash: undefined };
      await bin(e);
    }
  }
  if (c.ids) for (const [id, x] of Object.entries(map)) {
    const said = c.ids.of(id), e = at(x), item = items.get(id);
    if (id.startsWith(DOUBLE)) { if (store.own || !e || differs(e, x)) delete map[id]; continue; }
    if (x.kind !== "file") {
      if (item?.dead) { if (e) await bin(e, id); else c.ids.drop(id, x.path, x.ref); delete map[id]; }
      else if (item && said?.dead) { if (e) c.ids.put(id, x.path, x.ref); else delete map[id]; } // brought back, or written on elsewhere since
      continue;
    }
    // A file deleted on one device goes from the others too. Written on somewhere since: that one stays, and comes back here.
    if (item?.file && x.gone) { if (e) { delete x.gone; delete x.goneAt; c.ids.put(id, x.path, x.ref); } else delete map[id]; continue; } // brought back here ("undo")
    if (item?.file && said?.dead) {
      if (stamp(item.file) !== x.hash || (item.file.edited ?? 0) > said.at || (await db.pdfDrafts.where("id").equals(id).filter((d) => !d.done).count())) { if (e) c.ids.put(id, x.path, x.ref); else delete map[id]; continue; }
      await db.myFiles.delete(id); items.delete(id); map[id] = { ...x, gone: true, goneAt: said.at }; r.updated++; if (e) await bin(e, id); continue;
    }
    if (item) continue;
    if (x.gone) { if (x.goneAt && said && !said.dead && said.at > x.goneAt) delete map[id]; /* another device brought it back */ else if (e && said?.dead) await bin(e, id); continue; }
    if ((await db.myFiles.get(id)) || (await db.syncRows.get(["files", `file:${id}`]).then((s) => !!s && !s.deletedAt && (s.keep as { here?: boolean } | undefined)?.here === false))) continue; // still here in another way, or only let go of to save room (sync/blobs.ts)
    if (e && differs(e, x)) { delete map[id]; continue; }
    await c.ids.bury({ id, title: x.title, size: x.size }); if (e) await bin(e, id); else c.ids.drop(id, x.path, x.ref); map[id] = { ...x, gone: true, goneAt: now };
  }
  for (const [id, x] of Object.entries(map)) { const e = at(x); if (!items.has(id)) { if (e) map[id] = { ...x, gone: true }; else if (!(c.ids && x.goneAt)) { delete map[id]; continue; } } if (e) known.add(e); }
  const fresh = L!.files.filter((e) => !known.has(e));
  for (const [id, rec] of Object.entries(map)) {
    const x = items.get(id); if (!x || x.dead || rec.gone || at(rec)) continue;
    const theirs = (e: Entry) => { const w = c.ids?.get(e); return !!w && w.id !== id; }; let i = -1;
    for (const test of [(e: Entry) => (!!e.ref && e.ref === rec.ref) || e.tag === id, (e: Entry) => e.size === rec.size && e.mod === rec.mtime && low(extOf(e.path)) === low(extOf(rec.path)), async (e: Entry) => (x.note ? isNoteFile(lastOf(e.path)) && (async () => { const s = await textOf(e); return hash(s.body) === rec.hash && (!!s.body.trim() || low(lastOf(e.path)) === low(lastOf(rec.path))); })() : e.size === rec.size && same(await e.read(), x.file!.blob))]) {
      for (let k = 0; i < 0 && k < fresh.length; k++) if (!theirs(fresh[k]) && await test(fresh[k])) i = k;
      if (i >= 0) break;
    }
    if (i < 0) { map[id] = { ...rec, off: true, clash: undefined }; continue; }
    const [e] = fresh.splice(i, 1), still = rec.title === x.title && rec.book === x.book && rec.folder === x.folder, name = lastOf(e.path);
    if (still) { // moved only there: it moves here too, and the text stays as it is now
      const to = await place(parentOf(e.path)), title = low(nameFor(x, name)) === low(name) || (c.ids && plainName(nameFor(x, name)) === plainName(name)) ? x.title : x.note ? titleOfFile(name) : name, p = await placeIn(to.book);
      // The same place under another id is no change to the note: counted as one, it would win over a deletion.
      if (title === x.title && to.book === x.book && to.folder === x.folder) { /* as it was */ } else if (x.note) await db.notes.update(id, { title, courseId: p.courseId, notebookId: p.notebookId, folder: to.folder || undefined, updatedAt: Date.now() }); else await db.myFiles.update(id, { name: title, courseId: p.courseId, notebookId: p.notebookId, dir: to.folder || undefined });
      items.set(id, (await fresh1(id))!); Object.assign(rec, { title, book: to.book, folder: to.folder });
    }
    // Known by the place's own id: it may have been changed as well, and that is looked at below.
    map[id] = { ...rec, path: e.path, ref: e.ref, off: undefined, ...(e.ref && e.ref === rec.ref ? {} : { mtime: e.mod, size: e.size, ver: e.ver }) }; byPath.set(low(e.path), e); r.updated++;
    c.ids?.put(id, e.path, e.ref); if (x.file) { if (c.onDisk) { const d = { ...items.get(id)!.file!.disk, path: e.path, size: e.size, mod: e.mod }; await db.myFiles.update(id, { disk: d }); items.set(id, (await fresh1(id))!); } }
  }

  /* New files there. */
  const loose = [...items.values()].filter((x) => !map[x.id]), done = new Set<Entry>(), held = new Set<string>(); let room = MAX_IN; const est = (await navigator.storage?.estimate?.().catch(() => null)) ?? null; if (est?.quota) room = Math.min(room, (est.quota - (est.usage ?? 0)) / 2);
  for (const e of fresh) {
    const name = lastOf(e.path), isNote = isNoteFile(name), kind = kindOfFile(name), own = c.ids && e.ref ? `cl-${hash(e.ref).replace(".", "-")}` : undefined, agreed = c.ids?.get(e) ?? (own && items.has(own) && !map[own] ? { id: own, at: 0 } : undefined), id = agreed && /^[\w-]{8,64}$/.test(agreed.id) ? agreed.id : undefined;
    // Deleted in Havruta, here or on another device: it never comes back in, whatever is written in it, and its file goes.
    if (c.ids && id && (items.get(id)?.dead || (!items.has(id) && (agreed!.dead || (!isNote && (await c.ids.tomb(id)) > agreed!.at))))) { await bin(e, id); continue; }
    if (agreed?.dead && !items.has(agreed.id)) continue;
    if (id && map[id]?.off && items.has(id)) delete map[id]; // it was gone from there, and another device wrote it again
    if (!(isNote ? e.size <= MAX_NOTE_FILE : kind === "pdf" || kind === "image" || id)) continue;
    if (c.ids && !id && now - e.mod < FRESH) { // another device may be writing it now: what is here under that name waits too, and doesn't go up beside it as "(2)"
      const to = dirs.get(low(parentOf(e.path))); for (const x of loose) if ((to ? x.book === to.book && x.folder === to.folder : low(parentOf(e.path)) === low(joinPath(x.book === GENERAL ? "" : fileNameOf(bookName(x.book)), x.folder))) && low(nameFor(x, name)) === low(name)) held.add(x.id);
      continue;
    }
    const body = isNote ? (await textOf(e)).body : ""; if (body.includes("\u0000")) continue;
    const me = id && !map[id] ? items.get(id) : undefined;
    if (me?.file && !isNote) { if (me.file.size === e.size) await agree(me, e, stamp(me.file)); else if (me.file.edited) await splitFileCopy(me, e); else await pullFile(me.file, e); done.add(e); continue; }
    if (isNote && id && !me && (map[id] || now - Math.max(agreed!.at, e.mod) < LATE)) continue; // the note itself comes with the backup, with its tags and history
    if (c.onDisk && linked.has(`${name}:${e.size}:${e.mod}`)) continue; // it is here already, from a linked summaries folder
    if (me) learn(e.path, me.book, me.folder); const to = await place(parentOf(e.path)), title = isNote ? titleOfFile(name) : name;
    // The same one may have come here already by another way.
    const twin = me?.note && isNote ? me : loose.find((x) => !map[x.id] && !!x.note === isNote && x.book === to.book && safe(x.folder) === safe(to.folder) && low(nameFor(x, name)) === low(name) && (isNote ? !x.dead || (!c.onDisk && x.note!.body === body) : x.file!.size === e.size));
    if (twin?.dead && c.ids) { if (store.own) await bin(e, twin.id); continue; }
    if (twin) { const eq = !isNote || twin.note!.body === body, past = isNote && twin.note!.versions.some((v) => v.body === body); await agree(twin, e, eq ? (isNote ? hash(body) : stamp(twin.file!)) : past ? hash(body) : ""); if (twin.dead) map[twin.id].gone = true; else if (eq) done.add(e); else if (!past) { map[twin.id].clash = true; done.add(e); } continue; }
    // The same note a second time: another device was closed before it could say which one this is. Known, and left alone until it changes.
    if (c.ids && !id && isNote) { const bare = (x: string) => unnumber(low(x)).bare, one = [...items.values()].find((x) => x.note && x.book === to.book && safe(x.folder) === safe(to.folder) && bare(fileNameOf(x.title)) === bare(title) && (x.note.body === body || (store.own && x.note.versions.some((v) => v.body === body))) && (x.dead ? store.own : map[x.id] && low(map[x.id].path) !== low(e.path))); if (one && store.own) { await bin(e); continue; } if (one) { map[DOUBLE + hash(low(e.path))] = { path: e.path, mtime: e.mod, size: e.size, ver: e.ver, ref: e.ref, hash: hash(body), title, book: to.book, folder: to.folder, gone: true }; continue; } }
    const p = await placeIn(to.book), as = id ?? own; // the same on every device that takes it in now, so it stays one
    if (as && (isNote ? await db.notes.get(as) : await db.myFiles.get(as))) continue;
    if (isNote) { const n = await createNote({ ...p, ...(as ? { id: as } : {}), folder: to.folder, title, body }); await agree(itemOf({ note: n }), e, hash(body)); items.set(n.id, itemOf({ note: n })); r.added++; done.add(e); continue; }
    if (e.size > MAX_MY_FILE || e.size > room) { r.skipped = (r.skipped ?? 0) + 1; continue; }
    room -= e.size; const f = await toFile(e, name, p.courseId, { id: as, notebookId: p.notebookId, dir: to.folder || undefined });
    if (kind === "pdf" && !(await f.blob.slice(0, 1024).text()).includes("%PDF")) continue; // only its name says so
    await db.myFiles.put(f); await agree(itemOf({ file: f }), e, stamp(f)); items.set(f.id, (await fresh1(f.id))!); r.added++; done.add(e);
  }

  /* What both sides have, and what is only here. */
  const old = new Set(c.old ?? []); let named = 0; // files from before they carried their id get it, some in each round
  for (const [id, rec] of Object.entries(map)) { const e = at(rec); if (!e || done.has(e) || rec.gone || items.get(id)?.dead) continue; const x = await fresh1(id); if (!x || x.dead) continue; await each(() => pair(x, e)); if (store.mark && !e.tag && named < 60) { named++; await store.mark(e, id); e.tag = id; c.ids?.put(id, map[id].path, map[id].ref); } }
  for (const x of loose) if (!map[x.id] && !x.dead && !held.has(x.id) && (!c.ids || (await c.ids.mine(x.id)))) { if (o.all || x.at >= c.since) await each(async () => create((await fresh1(x.id)) ?? x)); else r.older = (r.older ?? 0) + 1; }

  /* Folders, also empty ones. */
  await load(); const filled = new Set<string>(), want = new Set<string>();
  for (const x of items.values()) if (!x.dead) for (let p = x.folder; p; p = parentOf(p)) filled.add(folderKey(x.book, p));
  for (const b of books.values()) if (extra.has(b.id) && (o.all || b.createdAt >= c.since)) want.add(folderKey(b.id, ""));
  for (const [book, l] of Object.entries(folders)) if (book === GENERAL || extra.has(book) || c.courses.some((x) => x.id === book)) for (const f of l) for (let p = cleanFolder(f); p; p = parentOf(p)) want.add(folderKey(book, p));
  for (const k of [...want].sort((a, b) => a.length - b.length)) {
    const [book, folder] = k.split("\n"), had = dirFor(book, folder); if (!had && !o.all && old.has(k)) { r.older = (r.older ?? 0) + 1; continue; }
    if (had && there.has(low(had.path))) continue;
    if (had && lost.includes(had)) { // deleted there: an empty folder goes here too, a full one stays only here
      if (folder && !filled.has(k)) { const f = await foldersKv(); await setKV(FOLDERS_KEY, { ...f, [book]: (f[book] ?? []).filter((p) => p !== folder) }); dirs.delete(low(had.path)); } else had.off = true;
      if (!o.all) continue; had.off = undefined;
    }
    if (!had && !o.all && [...dirs.values()].some((d) => d.off && d.book === book && d.folder === folder)) continue;
    const p = await dirOf(book, folder); if (!there.has(low(p))) { await store.mkdir(p); there.add(low(p)); }
  }
  for (const p of [...L!.dirs].sort((a, b) => a.length - b.length)) {
    if (dirs.has(low(p)) || store.own /* made by Havruta: a folder still wanted comes with the sync, and one that isn't is about to go */ || (!placeOf(`${p}/x`, {}, c.courses) && L!.dirs.some((q) => q.startsWith(`${p}/`) && placeOf(`${q}/x`, {}, c.courses)))) continue; // a folder that only holds courses' folders ("Semester A")
    if (c.ids && !kept.fresh?.includes(low(p)) && !c.ids.book(p.split("/")[0]) && !L!.files.some((e) => low(e.path).startsWith(`${low(p)}/`) && now - e.mod >= FRESH) && !dirs.has(low(p.split("/")[0]))) { newDirs.push(low(p)); continue; }
    const to = await place(p); if (dirs.has(low(p))) continue; setDir(p, to.book, to.folder);
    if (to.folder && !filled.has(folderKey(to.book, to.folder)) && !want.has(folderKey(to.book, to.folder))) { await addFolder(to.book, to.folder); }
  }
  for (const d of [...dirs.values()].sort((a, b) => b.path.length - a.path.length)) {
    const k = folderKey(d.book, d.folder); if (d.off && !(c.ids && there.has(low(d.path)))) continue; const live = d.folder ? !d.drop && (filled.has(k) || want.has(k)) : !d.book.startsWith("nb-") || extra.has(d.book);
    if (live) continue;
    if (!there.has(low(d.path)) || (await store.rmdir(d.path).catch(() => false))) dirs.delete(low(d.path)); else { d.off = true; delete d.drop; }
  }
  return finish();
  } catch (e) { await finish(); throw e; } // what was done is remembered
}

/** Both sides changed and the student chose. The text not chosen is kept among the note's earlier versions. */
export async function settleMirror(c: Side, id: string, keep: "disk" | "mine"): Promise<void> {
  const map = await readMap(c.keys.map), rec = map[id], n = await db.notes.get(id), e = rec && (await c.store.stat(rec.path, rec.ref));
  if (!rec || !n) return;
  if (!e) { map[id] = { ...rec, clash: undefined, off: true }; await setKV(c.keys.map, map); return; }
  const s = splitFile(await (await e.read()).text());
  const body = await db.transaction("rw", db.notes, async () => { // the note as it is now, not as it was before the file was read
    const cur = (await db.notes.get(id)) ?? n, [body, lost] = keep === "disk" ? [s.body, cur.body] : [cur.body, s.body];
    await db.notes.put({ ...cur, body, versions: lost.trim() && lost !== body ? [...cur.versions, { at: Date.now(), body: lost }].slice(-MAX_VERSIONS) : cur.versions, updatedAt: Date.now() });
    return body;
  });
  const out = s.head + body, at = keep === "disk" ? e : await c.store.put(e.path, new Blob([s.crlf ? out.replace(/\n/g, "\r\n") : out], { type: "text/markdown" }), e);
  if (!at) return; // it changed again just now: the choice comes back
  map[id] = { ...rec, clash: undefined, off: undefined, mtime: at.mod, size: at.size, ver: at.ver, ref: at.ref, hash: hash(body) };
  await setKV(c.keys.map, map);
}
/** Gone from there, and wanted there again: it is written as new. */
export async function writeAgain(c: Side, id: string) { const map = await readMap(c.keys.map); if (map[id]?.off) { delete map[id]; await setKV(c.keys.map, map); await db.myFiles.where("id").equals(id).modify((f) => { if (f.disk && !f.disk.own && c.onDisk) delete f.disk; }); } return syncMirror(c, { only: id, all: true }); }
