import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.stubGlobal("window", globalThis);
vi.mock("../src/study/extract", () => ({ extract: async () => ({ pages: [] }) }));
import { syncNow } from "../src/cloud";
import { syncFiles, FILES_INDEX, FILES_ON } from "../src/cloud/files";
import { CloudConflict, type CloudPlace, type CloudProvider, type PlaceNode } from "../src/cloud/types";
import { db, getKV, setKV } from "../src/db/db";
import { createBook, folderPaths, moveThing, newFolder, renameFolder } from "../src/notes/books";
import { BOOKS_ON, cloudMap, cloudStore, syncBooks } from "../src/notes/cloudBooks";
import { syncDisk, type Ctx } from "../src/notes/disk";
import type { MyFile } from "../src/notes/myFiles";
import { createNote, GENERAL, notesIn, parentOf } from "../src/notes/tree";
import { D } from "./fakeFolder";

let clock = 0;
/** A cloud in memory: folders by id, as Drive and OneDrive have them. */
class Cloud implements CloudPlace {
  nodes = new Map<string, { id: string; up: string; name: string; data?: Blob; ver: number; mod: number }>(); calls: string[] = [];
  private pathOf(id: string): string { const n = this.nodes.get(id); return n ? [this.pathOf(n.up), n.name].filter(Boolean).join("/") : ""; }
  private node(id: string): PlaceNode { const n = this.nodes.get(id)!; return { path: this.pathOf(id), id, size: n.data?.size ?? 0, mod: n.mod, ver: String(n.ver), ...(n.data ? {} : { dir: true }) }; }
  at(path: string) { return [...this.nodes.keys()].find((id) => this.pathOf(id) === path); }
  async tree() { return [...this.nodes.keys()].map((id) => this.node(id)); }
  async look(n: PlaceNode) { return this.nodes.has(n.id) ? this.node(n.id) : null; }
  async blob(n: PlaceNode) { this.calls.push("read"); return this.nodes.get(n.id)!.data!; }
  async upload(parent: PlaceNode | null, name: string, data: Blob, old?: PlaceNode) { this.calls.push("up"); if (old && String(this.nodes.get(old.id)?.ver) !== old.ver) return null; const id = old?.id ?? `id${++clock}`; this.nodes.set(id, { id, up: old ? this.nodes.get(old.id)!.up : parent?.id ?? "", name: old ? this.nodes.get(old.id)!.name : name, data, ver: ++clock, mod: 1 }); return this.node(id); }
  async folder(parent: PlaceNode | null, name: string) { const id = `id${++clock}`; this.nodes.set(id, { id, up: parent?.id ?? "", name, ver: 0, mod: 1 }); return this.node(id); }
  async move(n: PlaceNode, parent: PlaceNode | null, name: string) { this.calls.push("move"); Object.assign(this.nodes.get(n.id)!, { up: parent?.id ?? "", name }); return this.node(n.id); }
  async trash(n: PlaceNode) { this.nodes.delete(n.id); }
  async drop(n: PlaceNode) { if ([...this.nodes.values()].some((x) => x.up === n.id)) return false; this.nodes.delete(n.id); return true; }
  all() { return [...this.nodes.values()].filter((n) => n.data || ![...this.nodes.values()].some((x) => x.up === n.id)).map((n) => this.pathOf(n.id) + (n.data ? "" : "/")).sort(); }
  text(path: string) { return this.nodes.get(this.at(path)!)!.data!.text(); }
  put(path: string, text: string) { let up = ""; for (const x of parentOf(path) ? parentOf(path).split("/") : []) { const p = [this.pathOf(up), x].filter(Boolean).join("/"); up = this.at(p) ?? (() => { const id = `id${++clock}`; this.nodes.set(id, { id, up, name: x, ver: 0, mod: 1 }); return id; })(); } const id = `id${++clock}`; this.nodes.set(id, { id, up, name: path.split("/").pop()!, data: new Blob([text]), ver: ++clock, mod: 1 }); return id; }
}
let cloud: Cloud, json: Map<string, { data: unknown; v: number }>, p: CloudProvider;
const bin = new Map<string, Blob>();
function provider(): CloudProvider {
  return { id: "gdrive", name: "Mem", available: async () => true, connected: async () => "me", connect: async () => "me", disconnect: async () => {}, silentReady: async () => true, saveText: async () => {}, books: async () => cloud,
    putFile: async (n, b) => { bin.set(n, b); }, getFile: async (n) => bin.get(n) ?? null, removeFile: async (n) => { bin.delete(n); },
    read: async <T,>(n: string) => { const f = json.get(n); return f ? { data: structuredClone(f.data) as T, etag: String(f.v) } : null; },
    write: async (n, data, etag) => { const cur = json.get(n); if (etag && cur && String(cur.v) !== etag) throw new CloudConflict(); json.set(n, { data: structuredClone(data), v: (cur?.v ?? 0) + 1 }); } };
}
/** The other device: the whole database is put aside, and the other one's comes back. */
const devices = new Map<string, Record<string, unknown[]>>(); let me = "pc";
async function on(who: string) {
  if (who === me) return; const keep: Record<string, unknown[]> = {}; for (const t of db.tables) keep[t.name] = await t.toArray(); devices.set(me, keep); me = who; const next = devices.get(who);
  for (const t of db.tables) { await t.clear(); const rows = next as Record<string, unknown[]> | undefined; if (rows?.[t.name]?.length) await t.bulkPut(rows[t.name]); } if (!next) await setKV(BOOKS_ON, true);
}
const sync = async () => { const r = await syncNow(p); if (r.booksError) throw r.booksError; return r.books!; };
const both = async () => { for (const w of ["pc", "phone", "pc", "phone"]) { await on(w); await sync(); } };
const note = (book: string, title: string, body = "", folder = "") => createNote({ ...(book.startsWith("nb-") ? { courseId: GENERAL, notebookId: book } : { courseId: book }), title, body, folder });
const pdf = (id: string, x: Partial<MyFile> = {}): MyFile => { const b = new Blob([`%PDF-1.7 ${id}`], { type: "application/pdf" }); return { id, courseId: "ds", name: `${id}.pdf`, mime: "application/pdf", kind: "pdf", size: b.size, blob: b, source: "import", addedAt: 1, lastModified: 5, ...x }; };
beforeEach(async () => { vi.spyOn(console, "warn").mockImplementation(() => {}); cloud = new Cloud(); json = new Map(); bin.clear(); p = provider(); devices.clear(); me = "pc"; await db.delete(); await db.open(); await db.courses.put({ id: "ds", fullname: "מבני נתונים", shortname: "ds", lastSyncedAt: 1 } as never); await setKV(BOOKS_ON, true); });
afterEach(() => vi.restoreAllMocks());

describe("notebooks in the cloud", () => {
  it("off by default, and nothing goes", async () => { await setKV(BOOKS_ON, false); await note("ds", "n"); expect((await syncNow(p)).books).toBeUndefined(); expect(cloud.all()).toEqual([]); });
  it("notebooks, empty folders, notes and files go up as they are, and a second sync sends nothing", async () => {
    const b = await createBook({ title: "יומן" }); await newFolder(b.id, "א", "ב"); await note(b.id, "ריק", "", "א"); await note("ds", "n", "text"); await db.myFiles.put(pdf("aaaaaaaa", { dir: "ש1" }));
    await sync(); expect(cloud.all()).toEqual(["יומן/א/ב/", "יומן/א/ריק.md", "מבני נתונים/n.md", "מבני נתונים/ש1/aaaaaaaa.pdf"].sort());
    cloud.calls = []; const v = json.get("havruta-books.json")!.v; expect(await sync()).toMatchObject({ added: 0, updated: 0, written: 0 }); expect(cloud.calls).toEqual([]); expect(json.get("havruta-books.json")!.v).toBe(v);
  });
  it("two devices: made, written, moved and renamed on either, the same on both, with nothing doubled", async () => {
    const b = await createBook({ title: "B", color: "rose" }), n = await note(b.id, "n", "one", "F/In"); await db.myFiles.put(pdf("aaaaaaaa", { courseId: GENERAL, notebookId: b.id, dir: "F" })); await both();
    expect(await db.notebooks.toArray()).toMatchObject([{ id: b.id, color: "rose" }]); expect(await db.notes.get(n.id)).toMatchObject({ body: "one", folder: "F/In" }); expect(await db.myFiles.get("aaaaaaaa")).toMatchObject({ notebookId: b.id, dir: "F", kind: "pdf" });
    // on the phone
    await db.notes.update(n.id, { body: "two", updatedAt: Date.now() + 1 }); await renameFolder(b.id, "F", "G"); const m = await note(b.id, "from phone", "", "G"), c = await createBook({ title: "C" }); await moveThing({ kind: "file", id: "aaaaaaaa", book: b.id, folder: "G" }, c.id, ""); const f = (await db.myFiles.get("aaaaaaaa"))!, ink = new Blob(["%PDF-1.7 ink"]); await db.myFiles.put({ ...f, blob: ink, size: ink.size, lastModified: 77, edited: 77 });
    await sync(); expect(cloud.all()).toEqual(["B/G/In/n.md", "B/G/from phone.md", "C/aaaaaaaa.pdf"]);
    await on("pc"); await sync(); expect(await db.notes.get(n.id)).toMatchObject({ body: "two", folder: "G/In" }); expect(await db.notes.get(m.id)).toMatchObject({ folder: "G", notebookId: b.id }); expect(await db.myFiles.get("aaaaaaaa")).toMatchObject({ notebookId: c.id }); expect(await (await db.myFiles.get("aaaaaaaa"))!.blob.text()).toBe("%PDF-1.7 ink");
    await both(); expect(await db.notes.count()).toBe(2); expect(await db.myFiles.count()).toBe(1); expect(await db.notebooks.count()).toBe(2); expect(await folderPaths(b.id)).toEqual(["G", "G/In"]); expect(cloud.all()).toHaveLength(3);
  });
  it("from the phone, through the cloud, to the folder on the computer, and back", async () => {
    const root = new D("Uni"), c: Ctx = { root: root as never, since: 0, courses: [{ id: "ds", fullname: "מבני נתונים", name: "מבני נתונים" }] }; await sync(); await syncDisk(c);
    await on("phone"); await sync(); const b = await createBook({ title: "מהטלפון" }), n = await note(b.id, "רעיון", "x", "1/2"); await db.myFiles.put(pdf("aaaaaaaa", { courseId: GENERAL, notebookId: b.id })); await sync();
    await on("pc"); await sync(); await syncDisk(c); expect(root.all()).toEqual(expect.arrayContaining(["מהטלפון/1/2/רעיון.md", "מהטלפון/aaaaaaaa.pdf"]));
    root.shift("מהטלפון/1", "מהטלפון/3"); root.at("מהטלפון/3/2/רעיון.md").edit("במחשב"); root.put("מהטלפון/חדש.md", "!"); await syncDisk(c); await sync(); expect(cloud.all()).toEqual(["מהטלפון/3/2/רעיון.md", "מהטלפון/aaaaaaaa.pdf", "מהטלפון/חדש.md"].sort());
    await on("phone"); await sync(); expect(await db.notes.get(n.id)).toMatchObject({ body: "במחשב", folder: "3/2" }); expect((await notesIn(b.id)).length).toBe(2); expect(await folderPaths(b.id)).toEqual(["3", "3/2"]);
  });
  it("PDFs written on in both places are both kept", async () => {
    await db.myFiles.put(pdf("aaaaaaaa")); await both(); const ink = async (t: string, at: number) => { const f = (await db.myFiles.get("aaaaaaaa"))!, b = new Blob([`%PDF-1.7 ${t}`]); await db.myFiles.put({ ...f, blob: b, size: b.size, lastModified: at, edited: at }); };
    await on("pc"); await ink("computer", 50); await on("phone"); await ink("the phone", 51); await both(); const texts = async () => (await Promise.all((await db.myFiles.toArray()).map((f) => f.blob.text()))).sort();
    expect(await texts()).toEqual(["%PDF-1.7 computer", "%PDF-1.7 the phone"]); await on("pc"); expect(await texts()).toEqual(["%PDF-1.7 computer", "%PDF-1.7 the phone"]); expect(cloud.all()).toHaveLength(2);
  });
  it("a file put there by another app comes in, and one another device is writing now waits for its name", async () => {
    cloud.put("מבני נתונים/מבחוץ.md", "hi"); cloud.nodes.get(cloud.put("מבני נתונים/עכשיו.md", "x"))!.mod = Date.now(); await sync(); expect((await notesIn("ds")).map((n) => n.title)).toEqual(["מבחוץ"]); await syncBooks(p, { now: Date.now() + 300_000 }); expect((await notesIn("ds")).length).toBe(2);
  });
  it("changed there and here: nothing is overwritten, and what is deleted here goes from there", async () => {
    const n = await note("ds", "n", "one"); await sync(); const id = cloud.at("מבני נתונים/n.md")!; cloud.nodes.get(id)!.data = new Blob(["theirs"]); cloud.nodes.get(id)!.ver = ++clock; await db.notes.update(n.id, { body: "mine", updatedAt: Date.now() + 5 }); expect((await sync()).clashes).toBe(1); expect(await cloud.text("מבני נתונים/n.md")).toBe("theirs"); expect((await db.notes.get(n.id))!.body).toBe("mine"); expect((await cloudMap())[n.id].clash).toBe(true);
    await db.notes.update(n.id, { deleted: true, updatedAt: Date.now() + 9 }); await both(); expect(cloud.all()).toEqual(["מבני נתונים/"]); expect((await notesIn("ds")).filter((x) => !x.deleted)).toEqual([]);
  });
  it("a failure in the middle loses nothing and doubles nothing", async () => {
    for (const x of ["a", "b", "c"]) await note("ds", x, x); const real = cloud.upload.bind(cloud); let k = 0; cloud.upload = async (...a) => { if (++k === 2) throw new Error("Google Drive 500"); return real(...a); };
    expect((await syncNow(p)).booksError).toBeTruthy(); expect((await getKV<{ failed?: boolean } | null>("cloud.books.state", null))?.failed).toBe(true); await sync(); expect(cloud.all()).toHaveLength(3); expect(await db.notes.count()).toBe(3);
  });
  it("together with the older copy of imported files: nothing is sent twice, and nothing is marked as deleted", async () => {
    await setKV(BOOKS_ON, false); await setKV(FILES_ON, true); await db.myFiles.put(pdf("aaaaaaaa")); await syncFiles(p); expect(bin.size).toBe(1); await setKV(BOOKS_ON, true); await db.myFiles.put(pdf("bbbbbbbb")); await sync(); await sync();
    expect(bin.size).toBe(1); expect(Object.values(json.get(FILES_INDEX)!.data as object).every((e) => !e.deleted)).toBe(true); await setKV(BOOKS_ON, false); await syncFiles(p); expect(bin.size).toBe(2); expect(await db.myFiles.count()).toBe(2);
  });
  it("a PDF or a page deleted on one device goes from the other, and from the cloud, and does not come back", async () => {
    await db.myFiles.bulkPut([pdf("aaaaaaaa"), pdf("bbbbbbbb", { paper: "lines" })]); await both(); expect(await db.myFiles.count()).toBe(2);
    await on("pc"); const was = (await db.myFiles.get("aaaaaaaa"))!; await db.myFiles.bulkDelete(["aaaaaaaa", "bbbbbbbb"]); expect((await sync()).news).toBe(true); await on("phone"); await sync(); expect(await db.myFiles.count()).toBe(0);
    await both(); expect(await db.myFiles.count()).toBe(0); await on("tablet"); await sync(); expect(await db.myFiles.count()).toBe(0); expect(cloud.all()).toEqual(["מבני נתונים/"]); // a new device doesn't bring it either
    // "Undo" on the device that deleted it, after the others already heard.
    await on("pc"); await db.myFiles.put(was); await sync(); expect(await db.myFiles.count()).toBe(1); await on("phone"); await sync(); expect((await db.myFiles.toArray()).map((f) => f.id)).toEqual(["aaaaaaaa"]); await both(); expect(await db.myFiles.count()).toBe(1); expect(cloud.all()).toEqual(["מבני נתונים/aaaaaaaa.pdf"]);
  });
  it("deleted on one device and written on in another: what was written stays, on both", async () => {
    const ink = async (t: string, at: number) => { const f = (await db.myFiles.get("aaaaaaaa"))!, b = new Blob([`%PDF-1.7 ${t}`]); await db.myFiles.put({ ...f, blob: b, size: b.size, lastModified: at, edited: at }); };
    for (const first of ["pc", "phone"]) { await on("pc"); if (!(await db.myFiles.count())) await db.myFiles.put(pdf("aaaaaaaa")); await both(); await on("phone"); await ink(`later ${first}`, Date.now() + 1000); await on("pc"); await db.myFiles.delete("aaaaaaaa"); await on(first); await sync(); await both(); expect(await (await db.myFiles.get("aaaaaaaa"))!.blob.text()).toBe(`%PDF-1.7 later ${first}`); await on("pc"); expect(await db.myFiles.count()).toBe(1); }
  });
  it("only let go of to save room, or marked as deleted by an older version: nobody is told", async () => {
    await db.myFiles.bulkPut([pdf("aaaaaaaa"), pdf("bbbbbbbb")]); await both(); await on("pc"); await db.syncRows.put({ d: "files", id: "file:aaaaaaaa", hlc: "1", hash: "", dirty: 0, keep: { here: false } } as never); await db.myFiles.bulkDelete(["aaaaaaaa", "bbbbbbbb"]);
    const k = `cloud.books.gdrive.`, row = (await db.kv.toArray()).find((r) => r.key.startsWith(k) && r.key.endsWith(".map"))!, m = row.value as Record<string, object>; await setKV(row.key, { ...m, bbbbbbbb: { ...m.bbbbbbbb, gone: true } }); await both(); await on("phone"); expect(await db.myFiles.count()).toBe(2);
  });
  it("a note from a computer that was closed before it could name its file arrives once, on every device", async () => {
    let now = Date.now(); vi.spyOn(Date, "now").mockImplementation(() => now); const up = cloud.upload.bind(cloud); cloud.upload = async (...a) => { const n = (await up(...a))!; cloud.nodes.get(n.id)!.mod = now; return { ...n, mod: now }; };
    for (const w of ["phone", "office", "pc"]) { await on(w); await sync(); }
    await on("office"); const n = await note(GENERAL, "פתק מהיר", "מהמשרד"), write = p.write; p.write = async (name, ...x) => { if (name === "havruta-books.json") throw new Error("closed"); return write(name, ...x); }; expect((await syncNow(p)).booksError).toBeTruthy(); p.write = write; expect(cloud.all()).toEqual(["פתק מהיר.md"]);
    for (let i = 0; i < 4; i++) { for (const w of ["pc", "phone"]) { await on(w); await sync(); now += 5000; } now += 130_000; }
    for (const w of ["pc", "phone"]) { await on(w); expect((await db.notes.toArray()).filter((x) => !x.deleted).map((x) => x.id)).toEqual([n.id]); } expect(cloud.all()).toEqual(["פתק מהיר.md"]);
  });
  it("a second copy that such a computer left behind is not a note of its own, until it changes; and a file no device knows is one note on all of them", async () => {
    await note(GENERAL, "n", "same"); await sync(); const id = cloud.put("n (2).md", "same"); await both(); expect(await db.notes.count()).toBe(1);
    cloud.nodes.get(id)!.data = new Blob(["changed"]); cloud.nodes.get(id)!.ver = ++clock; cloud.put("x.md", "new"); await on("pc"); await syncBooks(p); await on("phone"); json.delete("havruta-books.json"); await syncBooks(p); const ids = async () => (await db.notes.toArray()).filter((x) => x.body !== "same").map((x) => x.id).sort(), a = await ids(); await on("pc"); expect(a).toHaveLength(2); expect(await ids()).toEqual(a);
  });
  it("a folder moved onto one that is there joins it, and names that are taken get a number", async () => { cloud.put("A/x/n.md", "1"); cloud.put("B/x/n.md", "2"); const s = cloudStore(cloud); await s.list(); const got = await s.moveDir("A", "B"); expect(got.map(([a, e]) => [a, e.path])).toEqual([["A/x/n.md", "B/x/n (2).md"]]); expect(cloud.all()).toEqual(["B/x/n (2).md", "B/x/n.md"]); });
});
