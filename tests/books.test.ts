import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.stubGlobal("window", globalThis);
vi.mock("../src/study/extract", () => ({ extract: async () => ({ pages: [] }) }));
import Dexie from "dexie";
import { deleteLocalCourse } from "../src/courses/local";
import { db, getKV, setKV } from "../src/db/db";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";
import { canDrop, createBook, dissolveFolder, folderPaths, linkBook, moveThing, newFolder, removeBook, renameFile, renameFolder, whereIs } from "../src/notes/books";
import { DISK_KEY, getDisk, MAP, syncDisk, type Ctx, type DiskMap } from "../src/notes/disk";
import type { MyFile } from "../src/notes/myFiles";
import { bookOf, createNote, GENERAL, linksTo, notesIn, typing } from "../src/notes/tree";
import { newNotebook } from "../src/pdf-studio/newBook";
import { PDFDocument } from "pdf-lib";
import { D } from "./fakeFolder";

let root: D, c: Ctx;
const sync = (o = {}) => syncDisk(c, o), map = () => getKV<DiskMap>(MAP, {}), quiet = async () => expect(await sync()).toMatchObject({ added: 0, updated: 0, written: 0, clashes: 0 });
const note = (book: string, title: string, body = "", folder = "") => db.notebooks.get(book).then((b) => createNote({ courseId: b?.courseId ?? (b ? GENERAL : book), ...(b ? { notebookId: book } : {}), title, body, folder }));
const pdf = (id: string, x: Partial<MyFile> = {}): MyFile => { const b = new Blob([`%PDF-1.7 ${id}`], { type: "application/pdf" }); return { id, courseId: "ds", name: `${id}.pdf`, mime: "application/pdf", kind: "pdf", size: b.size, blob: b, source: "import", addedAt: 1, lastModified: 5, ...x }; };
beforeEach(async () => {
  vi.restoreAllMocks(); await db.delete(); await db.open(); typing.clear(); root = new D("Uni"); await db.courses.put({ id: "ds", fullname: "מבני נתונים", shortname: "ds" } as never);
  c = { root: root as never, since: 0, courses: [{ id: "ds", fullname: "מבני נתונים", name: "מבני נתונים" }] };
});

describe("notebooks and folders", () => {
  it("a course has its own notebook without a row, and more can be made with a course or without", async () => {
    await note("ds", "ישן"); const mine = await createBook({ title: " יומן " }), more = await createBook({ title: "תרגולים", courseId: "ds" }); await note(mine.id, "א"); await note(more.id, "ב");
    expect((await notesIn("ds")).map((n) => n.title)).toEqual(["ישן"]); expect((await notesIn(mine.id)).map((n) => [n.title, n.courseId])).toEqual([["א", GENERAL]]); expect((await notesIn(more.id))[0].courseId).toBe("ds"); expect(mine.title).toBe("יומן");
    await linkBook(mine.id, "ds"); expect((await notesIn(mine.id))[0].courseId).toBe("ds"); await linkBook(mine.id, undefined); expect((await notesIn(mine.id))[0].courseId).toBe(GENERAL);
  });
  it("removing one keeps what is in it in the general notebook, or takes it too when asked", async () => {
    const a = await createBook({ title: "א/ב" }), n = await note(a.id, "x", "t", "1/2"); await db.myFiles.put(pdf("aaaaaaaa", { courseId: GENERAL, notebookId: a.id })); await removeBook(a.id, "א/ב", true);
    expect(await db.notes.get(n.id)).toMatchObject({ courseId: GENERAL, folder: "א-ב/1/2" }); expect(bookOf((await db.notes.get(n.id))!)).toBe(GENERAL); expect((await db.myFiles.get("aaaaaaaa"))!.dir).toBe("א-ב");
    const b = await createBook({ title: "ב" }), m = await note(b.id, "y"); await removeBook(b.id, "ב", false); expect((await db.notes.get(m.id))!.deleted).toBe(true);
  });
  it("a personal course that is deleted leaves its extra notebooks, with what is in them", async () => {
    await db.courses.put({ id: "local:x", fullname: "אישי", shortname: "x" } as never); const b = await createBook({ title: "שלי", courseId: "local:x" }); const mine = await createNote({ courseId: "local:x", notebookId: b.id, title: "נשאר", body: "1" }), its = await createNote({ courseId: "local:x", title: "של הקורס", body: "2" });
    await deleteLocalCourse("local:x"); expect((await db.notes.get(mine.id))!).toMatchObject({ courseId: GENERAL, notebookId: b.id }); expect((await db.notes.get(mine.id))!.deleted).toBeFalsy(); expect((await db.notes.get(its.id))!.deleted).toBe(true); expect((await db.notebooks.get(b.id))!.courseId).toBeUndefined();
  });
  it("things are dropped into folders, up to the top and into other notebooks; a folder never into itself", async () => {
    const b = await createBook({ title: "B" }), n = await note("ds", "n", "x", "A/In"), top = await note("ds", "t"); await db.myFiles.put(pdf("aaaaaaaa", { dir: "A" })); await newFolder("ds", "A", "Empty"); await newFolder("ds", "", "C");
    const A = { kind: "folder" as const, book: "ds", path: "A" };
    for (const to of ["A", "A/In", "A/In/x", ""]) expect(canDrop(A, "ds", to)).toBe(false); expect(canDrop(A, "ds", "C")).toBe(true); expect(canDrop(A, b.id, "")).toBe(true); expect(canDrop({ kind: "folder", book: "ds", path: "AB" }, "ds", "A")).toBe(true);
    await moveThing(A, "ds", "A/In"); expect((await db.notes.get(n.id))!.folder).toBe("A/In"); // refused
    await moveThing({ kind: "note", id: top.id, book: "ds", folder: "" }, "ds", "C"); expect((await db.notes.get(top.id))!.folder).toBe("C");
    await moveThing(A, "ds", "C"); expect(await folderPaths("ds")).toEqual(["C", "C/A", "C/A/Empty", "C/A/In"]); expect((await db.myFiles.get("aaaaaaaa"))!.dir).toBe("C/A");
    await newFolder(b.id, "", "A"); await moveThing({ kind: "folder", book: "ds", path: "C/A" }, b.id, ""); // a name that is taken gets a number
    expect(await folderPaths("ds")).toEqual(["C"]); expect(await folderPaths(b.id)).toEqual(["A", "A (2)", "A (2)/Empty", "A (2)/In"]); expect(await db.notes.get(n.id)).toMatchObject({ notebookId: b.id, courseId: GENERAL, folder: "A (2)/In" }); expect(await whereIs("aaaaaaaa")).toEqual({ kind: "file", book: b.id });
    await moveThing({ kind: "file", id: "aaaaaaaa", book: b.id, folder: "A (2)" }, b.id, ""); expect((await db.myFiles.get("aaaaaaaa"))!.dir).toBeUndefined();
    await dissolveFolder(b.id, "A (2)"); expect((await db.notes.get(n.id))!.folder).toBe("In");
  });
  it("too deep, or from a linked folder: refused and nothing moves", async () => {
    await note("ds", "n", "", "1/2/3/4"); await newFolder("ds", "a/b", "c"); await expect(moveThing({ kind: "folder", book: "ds", path: "1" }, "ds", "a/b/c")).rejects.toThrow("DEEP");
    await db.myFiles.put(pdf("aaaaaaaa", { source: "folder", dir: "L" })); await expect(moveThing({ kind: "file", id: "aaaaaaaa", book: "ds", folder: "L" }, "ds", "")).rejects.toThrow("LINKED"); await expect(renameFolder("ds", "L", "M")).rejects.toThrow("LINKED");
  });
  it("a database from before notebooks opens as it was: every note, folder, tag and card link", async () => {
    await db.delete(); const old = new Dexie(db.name); old.version(14).stores({ notes: "id, courseId, updatedAt", myFiles: "id, courseId, addedAt, path", kv: "key", flashcards: "id, courseId, due" }); await old.open();
    const n = { id: "n1", courseId: "ds", title: "א", body: "[[ב]]", tags: ["t"], folder: "L/1", versions: [{ at: 1, body: "v" }], createdAt: 1, updatedAt: 1 }, f = { ...pdf("aaaaaaaa"), blob: undefined };
    await old.table("notes").bulkPut([n, { ...n, id: "n2", title: "ב", body: "" }]); await old.table("myFiles").put(f); await old.table("kv").put({ key: "notes.folders", value: { ds: ["E"] }, updatedAt: 1 }); await old.table("flashcards").put({ id: "c", courseId: "ds", due: 1, sourceNoteId: "n1" }); old.close();
    await db.open(); expect(db.verno).toBe(16); expect(await db.notes.get("n1")).toEqual(n); expect((await db.myFiles.get("aaaaaaaa"))!.name).toBe(f.name); expect((await notesIn("ds")).length).toBe(2); expect(await folderPaths("ds")).toEqual(["E", "L", "L/1"]);
    const all = await db.notes.toArray(); expect(linksTo(all, all[1]).map((x) => x.id)).toEqual(["n1"]); expect((await db.flashcards.get("c"))!.sourceNoteId).toBe("n1"); expect(await db.notebooks.count()).toBe(0);
  });
  it("notebooks travel with the backup, and an older backup without them is accepted", async () => {
    const b = await createBook({ title: "B", cover: "grid" }); await note(b.id, "n"); const s = JSON.parse(JSON.stringify(await exportSnapshot())); await db.notebooks.clear(); await db.notes.clear();
    await importSnapshot(s); expect((await notesIn(b.id)).map((n) => n.title)).toEqual(["n"]); expect((await db.notebooks.get(b.id))!.cover).toBe("grid");
    await db.notebooks.update(b.id, { title: "newer", updatedAt: Date.now() + 5 }); await importSnapshot(s); expect((await db.notebooks.get(b.id))!.title).toBe("newer");
    const { notebooks: _n, sha256: _s, ...old } = s; await importSnapshot(old as never); expect(await db.notebooks.count()).toBe(1);
  });
});

describe("what is made here is made in the folder on the computer", () => {
  it("a notebook, nested folders, an empty note and an empty page, each at once and bound to its file", async () => {
    const b = await createBook({ title: "פיזיקה: מכניקה?" }); await sync(); expect(root.all()).toEqual(["פיזיקה_ מכניקה_/"]);
    await newFolder(b.id, "", "שבוע 1"); await newFolder(b.id, "שבוע 1", "תרגול"); await sync(); expect(root.all()).toEqual(["פיזיקה_ מכניקה_/שבוע 1/תרגול/"]);
    const n = await note(b.id, "פתק חדש", "", "שבוע 1/תרגול"); await sync({ only: n.id }); const at = "פיזיקה_ מכניקה_/שבוע 1/תרגול/פתק חדש.md"; expect(root.all()).toEqual([at]); expect((await map())[n.id]).toMatchObject({ path: at, hash: expect.any(String) });
    await db.notes.update(n.id, { body: "שלום" }); await sync({ only: n.id }); expect(root.at(at).text).toBe("שלום"); expect(root.all()).toHaveLength(1); await quiet();
  });
  it("a new page of every paper is a real PDF in its folder, and saving goes to the same file", async () => {
    const real = db.kv.get.bind(db.kv); vi.spyOn(db.kv, "get").mockImplementation(((k: string) => (k === DISK_KEY ? Promise.resolve({ key: k, value: { name: "Uni", handle: root, since: 0 } }) : real(k))) as never); expect(await getDisk()).toBeTruthy();
    const b = await createBook({ title: "מחברת" }); await newFolder(b.id, "", "דפים");
    for (const paper of ["blank", "lined", "grid"] as const) { const id = await newNotebook(b.id, paper, { tpl: paper }, "דפים"), f = root.at(`מחברת/דפים/${paper}.pdf`); expect((await PDFDocument.load(f.bytes)).getPageCount()).toBe(1); expect((await db.myFiles.get(id))!.disk).toMatchObject({ path: `מחברת/דפים/${paper}.pdf`, size: f.bytes.length, mod: f.mtime }); }
    const { putOnDisk } = await import("../src/pdf-studio/disk"), rec = (await db.myFiles.toArray())[0], next = pdf("next"); const r = await putOnDisk(rec, next.blob); expect(r.k).toBe("ok"); expect(root.at(rec.disk!.path!).text).toContain("next"); expect(root.all()).toHaveLength(3);
  });
  it("what is older than the connection waits until it is asked for, folders too", async () => {
    const n = await note("ds", "ישן", "x", "F"); await newFolder("ds", "", "ריקה"); c.since = Date.now() + 1000; c.old = ["ds\nF", "ds\nריקה"]; expect(await sync()).toMatchObject({ written: 0, older: 2 }); expect(root.all()).toEqual([]);
    await sync({ all: true }); expect(root.all()).toEqual(["מבני נתונים/F/ישן.md", "מבני נתונים/ריקה/"]); expect((await map())[n.id].off).toBeUndefined(); await quiet();
  });
  it("two notebooks of one name get two folders", async () => { const a = await createBook({ title: "A" }), b = await createBook({ title: "a" }); await note(a.id, "1"); await note(b.id, "2"); await sync(); expect(root.all()).toHaveLength(2); expect(root.kids.size).toBe(2); await quiet(); expect((await db.notebooks.toArray()).length).toBe(2); });
});

describe("moving and renaming here moves it there", () => {
  it("a file and a whole folder, with what Havruta does not know in it", async () => {
    const b = await createBook({ title: "B" }), n = await note("ds", "n", "text", "A/In"), t = await note("ds", "t", "top"); await db.myFiles.put(pdf("aaaaaaaa", { dir: "A" })); await newFolder("ds", "A", "Empty"); await sync();
    root.put("מבני נתונים/A/In/קוד.py", "print()"); root.put("מבני נתונים/A/In/.hidden", "h"); await sync();
    await moveThing({ kind: "note", id: t.id, book: "ds", folder: "" }, "ds", "A"); await sync(); expect(root.at("מבני נתונים/A/t.md").text).toBe("top");
    await moveThing({ kind: "folder", book: "ds", path: "A" }, b.id, ""); await sync();
    expect(root.all()).toEqual(["B/A/Empty/", "B/A/In/.hidden", "B/A/In/n.md", "B/A/In/קוד.py", "B/A/aaaaaaaa.pdf", "B/A/t.md", "מבני נתונים/"].sort());
    expect((await map())[n.id].path).toBe("B/A/In/n.md"); expect((await db.myFiles.get("aaaaaaaa"))!.disk!.path).toBe("B/A/aaaaaaaa.pdf"); await quiet();
    await db.notes.update(n.id, { body: "after" }); await sync({ only: n.id }); expect(root.at("B/A/In/n.md").text).toBe("after");
  });
  it("new names of a notebook, a folder and a file; a taken name gets a number", async () => {
    const b = await createBook({ title: "B" }), n = await note(b.id, "n", "x", "F"); await db.myFiles.put(pdf("aaaaaaaa", { courseId: GENERAL, notebookId: b.id, dir: "F" })); await sync();
    await db.notebooks.update(b.id, { title: "C", updatedAt: Date.now() }); await renameFolder(b.id, "F", "G"); await db.notes.update(n.id, { title: "m" }); await renameFile({ id: "aaaaaaaa", name: "aaaaaaaa.pdf" }, "סיכום"); await sync();
    expect(root.all()).toEqual(["C/G/m.md", "C/G/סיכום.pdf"].sort()); await quiet();
    root.put("C/G/k.md", "other"); await db.notes.update(n.id, { title: "k" }); await sync({ only: n.id }); expect(root.all()).toEqual(["C/G/k (2).md", "C/G/k.md", "C/G/סיכום.pdf"].sort()); expect(root.at("C/G/k.md").text).toBe("other");
  });
  it("uses the browser's own move when there is one, and copies when it fails", async () => {
    const n = await note("ds", "n", "text"); await sync(); const f = root.at("מבני נתונים/n.md") as unknown as { move?: unknown; mtime: number }, t = f.mtime;
    f.move = vi.fn(async (to: D, name: string) => { const src = root.dir("מבני נתונים"); const x = src.kids.get("n.md")!; src.kids.delete("n.md"); x.name = name; to.kids.set(name, x); });
    await moveThing({ kind: "note", id: n.id, book: "ds", folder: "" }, "ds", "F"); await sync(); expect(f.move).toHaveBeenCalledOnce(); expect((root.at("מבני נתונים/F/n.md") as unknown as { mtime: number }).mtime).toBe(t);
    f.move = async () => { throw new Error("no"); }; await moveThing({ kind: "note", id: n.id, book: "ds", folder: "F" }, "ds", ""); await sync(); expect(root.all()).toEqual(["מבני נתונים/n.md"]); await quiet();
  });
  it("a folder taken away here goes when it is empty; one with other files in it stays", async () => {
    await note("ds", "n", "x", "F"); await sync(); await dissolveFolder("ds", "F"); await sync(); expect(root.all()).toEqual(["מבני נתונים/n.md"]);
    await newFolder("ds", "", "G"); await sync(); root.put("מבני נתונים/G/קוד.py", "1"); await dissolveFolder("ds", "G"); await sync(); expect(root.all()).toContain("מבני נתונים/G/קוד.py"); await quiet();
  });
  it("nothing in the folder is deleted because something was deleted here", async () => {
    const n = await note("ds", "n", "x"); await db.myFiles.put(pdf("aaaaaaaa")); await sync(); await db.notes.update(n.id, { deleted: true }); await db.myFiles.delete("aaaaaaaa"); await sync(); await quiet(); expect(root.all()).toHaveLength(2); expect(await db.myFiles.count()).toBe(0);
  });
});

describe("what is done in the folder is done here", () => {
  it("new folders and files at any depth appear in their notebook, also empty folders", async () => {
    root.put("מבני נתונים/ש1/הרצאות/a.md", "A"); root.put("מבני נתונים/ש1/ציור.pdf", "%PDF-1.4 x"); root.put("מבני נתונים/לא.pdf", "<html>"); root.dir("מבני נתונים/ריקה/עוד"); root.dir("יומן"); root.dir("סמסטר א");
    await sync(); const nb = await db.notebooks.toArray(); expect(nb.map((b) => b.title).sort()).toEqual(["יומן", "סמסטר א"]); expect(await folderPaths("ds")).toEqual(["ריקה", "ריקה/עוד", "ש1", "ש1/הרצאות"].sort());
    expect((await db.myFiles.toArray()).map((f) => [f.name, f.courseId, f.dir, f.disk?.path])).toEqual([["ציור.pdf", "ds", "ש1", "מבני נתונים/ש1/ציור.pdf"]]); await quiet(); expect(await db.notebooks.count()).toBe(2);
  });
  it("a folder that only holds the courses' folders is not a notebook", async () => { root.put("2026/מבני נתונים/a.md", "A"); await sync(); expect(await db.notebooks.count()).toBe(0); expect((await notesIn("ds"))[0].folder).toBeUndefined(); const n = await note("ds", "new", "b", "X"); await sync({ only: n.id }); expect(root.all()).toContain("2026/מבני נתונים/X/new.md"); });
  it("a file or a folder moved or renamed there keeps its identity, with nothing doubled", async () => {
    const b = await createBook({ title: "B" }), n = await note("ds", "n", "text", "F/In"), k = await note("ds", "k", "more", "F"), blank = await note("ds", "ריק", "", "F"); await db.myFiles.put(pdf("aaaaaaaa", { dir: "F/In", edited: 9 })); await db.flashcards.put({ id: "c", courseId: "ds", sourceNoteId: n.id } as never); await sync();
    root.shift("מבני נתונים/F", "מבני נתונים/G"); await sync(); expect(await db.notes.get(n.id)).toMatchObject({ folder: "G/In", title: "n" }); expect(await db.myFiles.get("aaaaaaaa")).toMatchObject({ dir: "G/In", disk: { path: "מבני נתונים/G/In/aaaaaaaa.pdf" } }); await quiet();
    root.shift("מבני נתונים/G/In", "B/In2"); await sync(); expect(await db.notes.get(n.id)).toMatchObject({ notebookId: b.id, folder: "In2" }); expect(await db.myFiles.get("aaaaaaaa")).toMatchObject({ notebookId: b.id, dir: "In2" });
    root.shift("B/In2/n.md", "B/renamed.md"); root.shift("B/In2/aaaaaaaa.pdf", "מבני נתונים/G/new.pdf"); root.shift("מבני נתונים/G/ריק.md", "מבני נתונים/ריק.md"); await sync();
    expect(await db.notes.get(n.id)).toMatchObject({ title: "renamed", notebookId: b.id }); expect((await db.notes.get(n.id))!.folder).toBeUndefined(); expect(await db.myFiles.get("aaaaaaaa")).toMatchObject({ name: "new.pdf", courseId: "ds", dir: "G", edited: 9 }); expect((await db.notes.get(blank.id))!.folder).toBeUndefined();
    expect(await db.notes.count()).toBe(3); expect(await db.myFiles.count()).toBe(1); expect((await db.notes.get(k.id))!.folder).toBe("G"); await quiet();
  });
  it("a notebook's folder renamed there renames the notebook, and an empty one too", async () => {
    const b = await createBook({ title: "B", color: "rose" }); await note(b.id, "n", "x"); await newFolder(b.id, "", "E"); await sync(); root.shift("B", "חדש"); root.shift("חדש/E", "חדש/E2"); await sync();
    expect(await db.notebooks.toArray()).toMatchObject([{ id: b.id, title: "חדש", color: "rose" }]); expect(await folderPaths(b.id)).toEqual(["E2"]); await quiet();
  });
  it("changed only there: it is read. Changed on both sides: the student chooses", async () => {
    const n = await note("ds", "n", "one"); await db.myFiles.put(pdf("aaaaaaaa")); await sync(); root.at("מבני נתונים/n.md").edit("two"); root.at("מבני נתונים/aaaaaaaa.pdf").edit("%PDF-1.7 other"); await sync();
    expect((await db.notes.get(n.id))!.body).toBe("two"); expect(await (await db.myFiles.get("aaaaaaaa"))!.blob.text()).toBe("%PDF-1.7 other"); await quiet();
    root.at("מבני נתונים/aaaaaaaa.pdf").edit("%PDF-1.7 there"); const f = (await db.myFiles.get("aaaaaaaa"))!, b = new Blob(["%PDF-1.7 here!!"]); await db.myFiles.put({ ...f, blob: b, size: b.size, lastModified: 99, disk: { ...f.disk!, wait: true } });
    expect((await sync()).clashes).toBe(1); expect(root.at("מבני נתונים/aaaaaaaa.pdf").text).toBe("%PDF-1.7 there"); expect(await (await db.myFiles.get("aaaaaaaa"))!.blob.text()).toBe("%PDF-1.7 here!!");
  });
  it("deleted there: it stays here, and an empty folder goes", async () => {
    const n = await note("ds", "n", "x", "F"); await newFolder("ds", "", "E"); await sync(); root.dir("מבני נתונים/F").kids.clear(); root.dir("מבני נתונים").kids.clear(); await sync(); await sync();
    expect((await db.notes.get(n.id))!.deleted).toBeUndefined(); expect((await map())[n.id].off).toBe(true); expect(await folderPaths("ds")).toEqual(["F"]); expect(root.all()).toEqual(["מבני נתונים/"]);
    const m = await note("ds", "m", "y", "F"); await sync({ only: m.id }); expect(root.all()).toEqual(["מבני נתונים/F/m.md"]);
  });
  it("switching quickly between notes: a file read late never lands in the note being written, or in another one", async () => {
    const a = await note("ds", "a", "A"), b = await note("ds", "b", "B"); await sync(); const slow = root.at("מבני נתונים/a.md"); slow.edit("A from the folder"); const real = slow.getFile.bind(slow);
    slow.getFile = async () => { const f = await real(), text = f.text.bind(f), bytes = f.arrayBuffer.bind(f); f.text = async () => { await db.notes.update(a.id, { body: "A typed", updatedAt: Date.now() }); typing.add(b.id); return text(); }; f.arrayBuffer = bytes; return f; };
    await sync(); expect((await db.notes.get(a.id))!.body).toBe("A typed"); expect((await db.notes.get(b.id))!.body).toBe("B"); slow.getFile = real; expect((await sync()).clashes).toBe(1); expect(slow.text).toBe("A from the folder"); expect(root.at("מבני נתונים/b.md").text).toBe("B");
  });
  it("a move while a reading runs is not lost", async () => {
    const n = await note("ds", "n", "x", "F"); await sync(); const run = sync(); await renameFolder("ds", "F", "G"); await run; await sync(); await sync(); expect(root.all()).toEqual(["מבני נתונים/G/n.md"]); expect((await db.notes.get(n.id))!.folder).toBe("G"); await quiet();
  });
  it("the list of an older version is taken as it is, and folders of the general notebook stay folders", async () => {
    root.put("אישי/k.md", "milk"); await db.notes.put({ id: "k", courseId: GENERAL, folder: "אישי", title: "k", body: "milk", tags: [], versions: [], createdAt: 1, updatedAt: 1 }); const f = await root.at("אישי/k.md").getFile(), { hash } = await import("../src/notes/disk");
    await setKV(MAP, { k: { path: "אישי/k.md", mtime: f.lastModified, size: f.size, hash: hash("milk"), title: "k", courseId: GENERAL, folder: "אישי" } }); root.put("אישי/new.md", "n"); await sync(); expect(await db.notebooks.count()).toBe(0); expect((await db.notes.toArray()).map((n) => n.folder)).toEqual(["אישי", "אישי"]); await quiet();
  });
});
