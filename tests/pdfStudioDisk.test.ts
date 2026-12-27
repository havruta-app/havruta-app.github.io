import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
const saved = new Map<string, string>();
vi.stubGlobal("window", globalThis); vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {} }); vi.stubGlobal("addEventListener", () => {}); vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) });
vi.mock("../src/study/pdfjs", () => ({ openPdf: async (b: Uint8Array) => ({ destroy: async () => {}, promise: (async () => { const d = await PDFDocument.load(b); return { numPages: d.getPageCount(), getPage: async (i: number) => ({ getViewport: () => { const s = d.getPage(i - 1).getSize(); return { width: s.width, height: s.height }; } }) }; })() }) }));
vi.mock("../src/study/extract", () => ({ extract: async () => ({ pages: [] }) }));
import { syncPdfs, PDFS_INDEX, PDFS_ON } from "../src/cloud/pdfs";
import { FILES_ON, syncFiles } from "../src/cloud/files";
import type { CloudPdf, CloudProvider } from "../src/cloud/types";
import { db, setKV } from "../src/db/db";
import { DISK_KEY } from "../src/notes/disk";
import { LINKS_KEY, scanFolder } from "../src/notes/folderLink";
import type { MyFile } from "../src/notes/myFiles";
import { listDisk, openFromDisk, putOnDisk, writeWaiting } from "../src/pdf-studio/disk";
import { readPdf } from "../src/pdf-studio/engine/pdfFile";
import { setObjs, type Doc, type Ink } from "../src/pdf-studio/engine/model";
import { Session } from "../src/pdf-studio/session";

let clock = 1000;
class F { kind = "file" as const; mtime = ++clock; bytes: Uint8Array; constructor(public name: string, b: Uint8Array = new Uint8Array()) { this.bytes = b; }
  async getFile() { return new File([this.bytes as BlobPart], this.name, { lastModified: this.mtime }); }
  async createWritable() { let next: Uint8Array = new Uint8Array(); return { write: async (b: Blob) => { next = new Uint8Array(await b.arrayBuffer()); }, close: async () => { this.bytes = next; this.mtime = ++clock; }, abort: async () => {} }; }
  edit(b: Uint8Array) { this.bytes = b; this.mtime = ++clock; } }
class D { kind = "directory" as const; kids = new Map<string, D | F>(); perm = "granted"; answer = "granted"; constructor(public name: string) {}
  async *values() { yield* [...this.kids.values()]; }
  private miss() { return Object.assign(new Error("missing"), { name: "NotFoundError" }); }
  async getDirectoryHandle(n: string, o?: { create?: boolean }) { let d = this.kids.get(n); if (!d && o?.create) this.kids.set(n, (d = new D(n))); if (!(d instanceof D)) throw this.miss(); return d; }
  async getFileHandle(n: string, o?: { create?: boolean }) { let f = this.kids.get(n); if (!f && o?.create) this.kids.set(n, (f = new F(n))); if (!(f instanceof F)) throw this.miss(); return f; }
  async queryPermission(o: { mode: string }) { return o.mode === "read" ? "granted" : this.perm; } async requestPermission() { return (this.perm = this.answer); }
  put(path: string, b: Uint8Array) { const p = path.split("/"), name = p.pop()!; let d: D = this; for (const x of p) { if (!d.kids.has(x)) d.kids.set(x, new D(x)); d = d.kids.get(x) as D; } const f = new F(name, b); d.kids.set(name, f); return f; }
  all(pre = ""): string[] { return [...this.kids.values()].flatMap((k) => (k instanceof D ? k.all(`${pre}${k.name}/`) : [pre + k.name])).sort(); }
  at(path: string) { return path.split("/").reduce<D | F>((d, x) => (d as D).kids.get(x)!, this) as F; } }

const pdf = async (n = 2, tag = "") => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([400, 500]).drawRectangle({ x: 10, y: 10, width: 20 + i, height: 9 }); d.setSubject(tag); return d.save(); };
const blob = (b: Uint8Array) => new Blob([b as BlobPart], { type: "application/pdf" });
const file = (id: string, b: Uint8Array, x: Partial<MyFile> = {}): MyFile => ({ id, courseId: "ds", name: `${id}.pdf`, mime: "application/pdf", kind: "pdf", size: b.length, blob: blob(b), source: "import", addedAt: 1, lastModified: 5, ...x });
let ink = 0;
const line = (): Ink => ({ id: `ink${++ink}`, k: "ink", pen: "ball", c: "#112233", w: 2, pts: [10, 10, 0.5, 60, 60, 0.5, 90, 40, 0.5] });
const draw = (s: Session) => s.edit(setObjs(s.doc, s.doc.pages[0].id, (l) => [...l, line()]));
const ready = async (id: string, load?: () => Promise<Blob>) => { const s = new Session({ id, name: "הרצאה 1.pdf", courseId: "ds", load }); await vi.waitFor(() => { if (!s.view.ready && !s.view.error) throw new Error("wait"); }); expect(s.view.error).toBeNull(); return s; };
const marks = (d: Doc | null) => d?.pages.reduce((n, p) => n + p.objs.length, 0) ?? 0;
const inside = async (b: Uint8Array) => marks((await readPdf(b)).doc);

let root: D, links: unknown[];
beforeEach(async () => {
  vi.restoreAllMocks(); await db.delete(); await db.open(); root = new D("Uni"); links = [];
  // A stand-in folder has functions, which the database can't keep: its rows are answered here.
  const real = db.kv.get.bind(db.kv);
  vi.spyOn(db.kv, "get").mockImplementation(((k: string) => (k === DISK_KEY ? Promise.resolve(root ? { key: k, value: { name: "Uni", handle: root, since: 0 } } : undefined) : k === LINKS_KEY ? Promise.resolve({ key: k, value: links }) : real(k))) as never);
  await db.courses.put({ id: "ds", fullname: "מבני נתונים", shortname: "ds" } as never);
});

describe("a PDF from the folder is saved in place", () => {
  it("is listed, opened, written on, and the same file on the disk holds the marks", async () => {
    root.put("מבני נתונים/סיכום.pdf", await pdf()); root.put("אחר/x.pdf", await pdf()); root.put("מבני נתונים/a.md", new Uint8Array([1]));
    const list = await listDisk("ds"); expect(list!.map((x) => x.path)).toEqual(["מבני נתונים/סיכום.pdf"]);
    const id = await openFromDisk(list![0]); expect(await listDisk("ds")).toEqual([]);
    const s = await ready(id); draw(s); await s.flush();
    expect(s.view.save).toBe("saved"); expect(s.view.disk).toBe("מבני נתונים/סיכום.pdf"); expect(await inside(root.at("מבני נתונים/סיכום.pdf").bytes)).toBe(1);
    draw(s); await s.flush(); expect(await inside(root.at("מבני נתונים/סיכום.pdf").bytes)).toBe(2); expect(root.all()).toHaveLength(3); s.close();
    const again = await ready(id); expect(marks(again.doc)).toBe(2); again.close();
  });
  it("a file changed in another program is never overwritten: the student chooses", async () => {
    for (const how of ["copy", "mine", "theirs"] as const) {
      root = new D("Uni"); await db.myFiles.clear(); const f = root.put("מבני נתונים/א.pdf", await pdf()), id = await openFromDisk((await listDisk("ds"))![0]), s = await ready(id);
      const outside = await pdf(4, "Samsung Notes"); draw(s); f.edit(outside); await s.flush();
      expect(s.view.save).toBe("clash"); expect(s.onDisk).toBe(true); expect(f.bytes).toEqual(outside);
      draw(s); await s.flush(); expect(f.bytes).toEqual(outside); // and also not after more strokes
      const got = await s.settle(how);
      if (how === "mine") { expect(await inside(f.bytes)).toBe(2); expect(s.view.save).toBe("saved"); }
      else { expect(f.bytes).toEqual(outside); expect(s.doc.pages).toHaveLength(4); expect(marks(s.doc)).toBe(0); }
      expect(root.all()).toEqual(how === "copy" ? ["מבני נתונים/א (2).pdf", "מבני נתונים/א.pdf"] : ["מבני נתונים/א.pdf"]);
      if (how === "copy") { expect(got).not.toBe(id); expect(await inside(root.at("מבני נתונים/א (2).pdf").bytes)).toBe(2); }
      s.close();
    }
  });
  it("only the file changed: it is simply read again", async () => {
    const f = root.put("מבני נתונים/א.pdf", await pdf()), id = await openFromDisk((await listDisk("ds"))![0]), s = await ready(id);
    f.edit(await pdf(3)); await s.refresh(true); await vi.waitFor(() => expect(s.doc.pages).toHaveLength(3)); s.close();
  });
  it("without permission the marks stay here, and go in when it is given", async () => {
    const f = root.put("מבני נתונים/א.pdf", await pdf()), id = await openFromDisk((await listDisk("ds"))![0]), s = await ready(id); root.perm = "prompt";
    draw(s); await s.flush(); expect(s.view.save).toBe("ask"); expect(await inside(f.bytes)).toBe(0); expect((await db.myFiles.get(id))!.disk!.wait).toBe(true); expect(await inside(new Uint8Array(await (await db.myFiles.get(id))!.blob.arrayBuffer()))).toBe(1);
    await s.allow(); expect(s.view.save).toBe("saved"); expect(await inside(f.bytes)).toBe(1); expect((await db.myFiles.get(id))!.disk!.wait).toBeUndefined(); s.close();
  });
  it("a linked summaries folder: saved in place, and reading it again brings nothing back", async () => {
    root = null as never; const dir = new D("Samsung"), f = dir.put("מבני נתונים/ש1/ב.pdf", await pdf()); links = [{ id: "main", name: "Samsung", handle: dir }];
    const courses = [{ id: "ds", fullname: "מבני נתונים" }]; await scanFolder(courses); const rec = (await db.myFiles.toArray())[0], s = await ready(rec.id);
    dir.perm = "prompt"; draw(s); await s.flush(); expect(s.view.save).toBe("ask"); expect(await scanFolder(courses)).toMatchObject({ updated: 0 }); expect(await inside(new Uint8Array(await (await db.myFiles.get(rec.id))!.blob.arrayBuffer()))).toBe(1);
    await s.allow(); expect(await inside(f.bytes)).toBe(1); expect(await scanFolder(courses)).toMatchObject({ added: 0, updated: 0, removed: 0 }); s.close();
  });
});

describe("a course file from Moodle", () => {
  it("becomes the student's copy with the first mark, also in the folder under the course; the original is not touched", async () => {
    const moodle = await pdf(); root.put("מבני נתונים/הרצאה 1.pdf", await pdf(1)); // another file has that name already
    const s = await ready("moodle-x1", async () => blob(moodle)); expect(await db.myFiles.count()).toBe(0); expect(s.view.rec).toBe(false);
    draw(s); await s.flush(); expect(await db.myFiles.get("moodle-x1")).toMatchObject({ courseId: "ds", name: "הרצאה 1.pdf", disk: { path: "מבני נתונים/הרצאה 1 (2).pdf" } });
    expect(await inside(root.at("מבני נתונים/הרצאה 1 (2).pdf").bytes)).toBe(1); expect(await inside(moodle)).toBe(0); s.close();
  });
  it("names that a computer refuses are made safe, and a new course gets its folder", async () => {
    await db.courses.put({ id: "bio", fullname: "ביולוגיה: מבוא / א", shortname: "b" } as never);
    const b = await pdf(), r = await putOnDisk(file("q", b, { courseId: "bio", name: "מה? שיעור 1/2.pdf", edited: 1 }), blob(b)); expect(r.k).toBe("ok");
    expect(root.all()).toHaveLength(1); expect(root.all()[0]).not.toMatch(/[?:*"<>|]/); expect(root.all()[0].split("/")).toHaveLength(2);
  });
  it("on a phone there is no folder: everything is kept on the device, and written when a folder is connected later", async () => {
    root = null as never; const moodle = await pdf(), s = await ready("moodle-x2", async () => blob(moodle)); draw(s); await s.keep();
    expect(s.view.save).toBe("kept"); s.close(); // the tab was closed before the file was made
    const again = await ready("moodle-x2"); expect(marks(again.doc)).toBe(1); await again.flush(); expect(again.view.save).toBe("saved"); expect(again.view.disk).toBe(""); again.close();
    root = new D("Uni"); expect(await writeWaiting()).toBe(1); expect(root.all()).toEqual(["מבני נתונים/הרצאה 1.pdf"]); expect(await writeWaiting()).toBe(0);
  });
});

describe("what is left behind", () => {
  it("marks of a deleted file and clean pages nobody needs are cleared, waiting marks never", async () => {
    root = null as never; const { keepBase, keepDraft, draftDone, tidy, waiting } = await import("../src/pdf-studio/store"), b = await pdf(), doc: Doc = { v: 1, pages: [{ id: "p", src: 0, w: 400, h: 500, rot: 0, objs: [line()] }] };
    for (const id of ["gone0000", "done0000", "wait0000"]) { await keepBase(id, b, {}); await keepDraft(id, doc, "s"); } await db.myFiles.bulkPut([file("done0000", b), file("wait0000", b)]); await draftDone("done0000", "s");
    await tidy(); expect((await db.pdfDrafts.toCollection().primaryKeys()).sort()).toEqual(["done0000", "wait0000"]); await tidy(Date.now() + 2 * 86_400_000);
    expect(await db.pdfDrafts.toCollection().primaryKeys()).toEqual(["wait0000"]); expect(await db.pdfParts.count()).toBe(1); expect(marks((await waiting("wait0000"))!.doc)).toBe(1);
  });
  it("marks survive when another window cleared the clean pages", async () => {
    root = null as never; const s = await ready("moodle-x3", async () => blob(await pdf())); draw(s); await s.flush(); await db.pdfParts.clear(); draw(s); await s.keep(); s.close(); const again = await ready("moodle-x3"); expect(marks(again.doc)).toBe(2); again.close();
  });
});

/** A cloud that keeps real files, and the small lists. */
function cloud() {
  const files = new Map<string, { b: Blob; rev: number }>(), json = new Map<string, unknown>(), blobs = new Map<string, Blob>(); let n = 0;
  const see = (path: string): CloudPdf => { const f = files.get(path)!; return { path, ref: path, rev: String(f.rev), size: f.b.size, mod: 1e6 + f.rev }; };
  return { files, json, id: "gdrive", name: "Mem", put: (path: string, b: Uint8Array) => files.set(path, { b: blob(b), rev: ++n }),
    read: async (k: string) => (json.has(k) ? { data: structuredClone(json.get(k)), etag: "1" } : null), write: async (k: string, d: unknown) => { json.set(k, structuredClone(d)); },
    listPdfs: async () => [...files.keys()].map(see), putPdf: async (path: string, b: Blob, ref?: string) => { files.set(ref ?? path, { b, rev: ++n }); return see(ref ?? path); }, getPdf: async (ref: string) => files.get(ref)?.b ?? null,
    putFile: async (k: string, b: Blob) => void blobs.set(k, b), getFile: async (k: string) => blobs.get(k) ?? null, removeFile: async (k: string) => void blobs.delete(k) } as unknown as CloudProvider & { files: typeof files; json: typeof json; put(path: string, b: Uint8Array): void };
}
const device = async (rows: MyFile[] = [], on = PDFS_ON) => { await db.delete(); await db.open(); await setKV(on, true); await db.courses.put({ id: "ds", fullname: "מבני נתונים", shortname: "ds" } as never); await db.myFiles.bulkPut(rows); };

describe("real PDFs in the student's cloud", () => {
  beforeEach(() => { root = null as never; });
  it("does nothing until it is turned on", async () => { const c = cloud(); await db.myFiles.put(file("aaaaaaaa", await pdf(), { edited: 5 })); expect(await syncPdfs(c)).toBeNull(); expect(c.files.size).toBe(0); });
  it("what was written on goes up under its course, and arrives on another device as the same file", async () => {
    const c = cloud(), b = await pdf(); await device([file("aaaaaaaa", b, { edited: 5, name: "סיכום?.pdf" }), file("bbbbbbbb", b)]);
    expect(await syncPdfs(c)).toMatchObject({ up: 1, down: 0, count: 1, bytes: b.length }); expect([...c.files.keys()]).toEqual(["מבני נתונים/סיכום_.pdf"]);
    expect(await syncPdfs(c)).toMatchObject({ up: 0, down: 0 });
    await device(); expect(await syncPdfs(c)).toMatchObject({ up: 0, down: 1 }); expect(await db.myFiles.get("aaaaaaaa")).toMatchObject({ courseId: "ds", size: b.length, kind: "pdf" }); expect(await syncPdfs(c)).toMatchObject({ up: 0, down: 0 });
  });
  it("a change there comes back, a change here goes up, and both together are both kept", async () => {
    const c = cloud(), at = "מבני נתונים/aaaaaaaa.pdf"; await device([file("aaaaaaaa", await pdf(), { edited: 5 })]); await syncPdfs(c);
    c.put(at, await pdf(3)); expect(await syncPdfs(c)).toMatchObject({ up: 0, down: 1, copies: 0 }); expect((await db.myFiles.get("aaaaaaaa"))!.size).toBe(c.files.get(at)!.b.size);
    const mine = await pdf(5); await db.myFiles.put({ ...(await db.myFiles.get("aaaaaaaa"))!, blob: blob(mine), size: mine.length, lastModified: 9e6, edited: 9e6 }); expect(await syncPdfs(c)).toMatchObject({ up: 1, down: 0 }); expect(c.files.get(at)!.b.size).toBe(mine.length);
    const here = await pdf(6), there = await pdf(7); c.put(at, there); await db.myFiles.put({ ...(await db.myFiles.get("aaaaaaaa"))!, blob: blob(here), size: here.length, lastModified: 9.1e6, edited: 9.1e6 });
    expect(await syncPdfs(c)).toMatchObject({ copies: 1 }); expect((await db.myFiles.toArray()).map((f) => f.size).sort()).toEqual([here.length, there.length].sort()); expect([...c.files.values()].map((f) => f.b.size).sort()).toEqual([here.length, there.length].sort());
    expect(await syncPdfs(c)).toMatchObject({ up: 0, down: 0, copies: 0 });
  });
  it("a file put in the folder from another app is brought in once; one deleted here is not deleted there and does not return", async () => {
    const c = cloud(); await device(); c.put("מבני נתונים/מהטאבלט.pdf", await pdf()); c.put("מבני נתונים/לא באמת.pdf", new TextEncoder().encode("<html>"));
    expect(await syncPdfs(c)).toMatchObject({ down: 1 }); const [f] = await db.myFiles.toArray(); expect(f).toMatchObject({ courseId: "ds", name: "מהטאבלט.pdf" }); expect(await syncPdfs(c)).toMatchObject({ down: 0 });
    await db.myFiles.delete(f.id); expect(await syncPdfs(c)).toMatchObject({ down: 0 }); expect(c.files.size).toBe(2); expect(await db.myFiles.count()).toBe(0);
  });
  it("a list that somebody damaged can't point outside the folder", async () => { const c = cloud(); await device(); c.json.set(PDFS_INDEX, { aaaaaaaa: { path: "../../x.pdf", courseId: "ds", at: 1 }, "b/../": { path: "a/b.pdf", courseId: "ds", at: 1 } }); expect(await syncPdfs(c)).toMatchObject({ down: 0 }); });
});

describe("the general copy of files, when one was written on", () => {
  beforeEach(() => { root = null as never; });
  const change = async (id: string, n: number, at: number) => { const b = await pdf(n); await db.myFiles.put({ ...(await db.myFiles.get(id))!, blob: blob(b), size: b.length, lastModified: at, edited: at }); return b.length; };
  it("goes up again, and two devices that both wrote keep both", async () => {
    const c = cloud(); await device([file("aaaaaaaa", await pdf())], FILES_ON); expect(await syncFiles(c, 10)).toMatchObject({ up: 1 });
    await change("aaaaaaaa", 3, 100); expect(await syncFiles(c, 20)).toMatchObject({ up: 1, down: 0 }); expect(await syncFiles(c, 21)).toMatchObject({ up: 0, down: 0 });
    const laptop = await db.myFiles.toArray(), kv = await db.kv.toArray();
    await device([], FILES_ON); await syncFiles(c, 30); const phone = await change("aaaaaaaa", 4, 200); expect(await syncFiles(c, 40)).toMatchObject({ up: 1 });
    await device(laptop, FILES_ON); await db.kv.bulkPut(kv); const mine = await change("aaaaaaaa", 5, 300); await syncFiles(c, 50);
    expect((await db.myFiles.get("aaaaaaaa"))!.size).toBe(phone); expect((await db.myFiles.toArray()).map((f) => f.size).sort()).toEqual([phone, mine].sort());
    expect(await syncFiles(c, 60)).toMatchObject({ up: 1, down: 0 }); expect(await syncFiles(c, 70)).toMatchObject({ up: 0, down: 0 });
  });
});
