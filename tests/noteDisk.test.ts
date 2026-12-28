// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, getKV } from "../src/db/db";
import { settle, syncDisk, type Ctx, type DiskMap } from "../src/notes/disk";
import { fileNameOf, GENERAL, giveFile, mdFile, openFiles, splitFile, typing } from "../src/notes/tree";

/** A folder in memory with the parts of the File System Access API that are used. */
let clock = 1000;
class F { kind = "file" as const; mtime = ++clock; constructor(public name: string, public text = "") {}
  async getFile() { return new File([this.text], this.name, { lastModified: this.mtime }); }
  async createWritable() { let next = ""; return { write: async (s: string | Blob) => { next += typeof s === "string" ? s : await s.text(); }, close: async () => { this.text = next; this.mtime = ++clock; } }; }
  edit(text: string) { this.text = text; this.mtime = ++clock; } }
class D { kind = "directory" as const; kids = new Map<string, D | F>(); constructor(public name: string) {}
  async *values() { yield* [...this.kids.values()]; }
  private miss() { return Object.assign(new Error("missing"), { name: "NotFoundError" }); }
  async getDirectoryHandle(n: string, o?: { create?: boolean }) { let d = this.kids.get(n); if (!d && o?.create) this.kids.set(n, (d = new D(n))); if (!(d instanceof D)) throw this.miss(); return d; }
  async getFileHandle(n: string, o?: { create?: boolean }) { let f = this.kids.get(n); if (!f && o?.create) this.kids.set(n, (f = new F(n))); if (!(f instanceof F)) throw this.miss(); return f; }
  async removeEntry(n: string) { this.kids.delete(n); }
  put(path: string, text: string) { const p = path.split("/"), name = p.pop()!; let d: D = this; for (const x of p) { if (!d.kids.has(x)) d.kids.set(x, new D(x)); d = d.kids.get(x) as D; } const f = new F(name, text); d.kids.set(name, f); return f; }
  all(pre = ""): string[] { return [...this.kids.values()].flatMap((k) => (k instanceof D ? k.all(`${pre}${k.name}/`) : [pre + k.name])).sort(); }
  at(path: string) { return path.split("/").reduce<D | F>((d, x) => (d as D).kids.get(x)!, this) as F; } }

let root: D, c: Ctx;
const notes = async () => (await db.notes.toArray()).filter((n) => !n.deleted);
const one = async (title: string) => (await notes()).find((n) => n.title === title)!;
const map = () => getKV<DiskMap>("cloud.notesdisk.map", {});
const type = async (title: string, body: string) => db.notes.update((await one(title)).id, { body, updatedAt: Date.now() });
beforeEach(async () => { await db.notes.clear(); await db.kv.clear(); await db.myFiles.clear(); await db.notebooks.clear(); typing.clear(); root = new D("Notes"); c = { root: root as never, since: 0, courses: [{ id: "ds", fullname: "מבני נתונים", name: "מבני נתונים" }] }; });

describe("the notebook in a folder on the computer", () => {
  it("text written here while the file is being read is never replaced: both stay, and the student chooses", async () => {
    const f = root.put("א.md", "מקור"); await syncDisk(c); f.edit("מהקובץ");
    const plain = f.getFile.bind(f); let once = true;
    f.getFile = async () => { const x = await plain(), text = x.text.bind(x); x.text = async () => { if (once) { once = false; await type("א", "מהמחברת"); } return text(); }; return x; };
    await syncDisk(c); expect([(await one("א")).body, f.text]).toEqual(["מהמחברת", "מהקובץ"]);
    expect((await syncDisk(c)).clashes).toBe(1); expect([(await one("א")).body, f.text]).toEqual(["מהמחברת", "מהקובץ"]);
    // The same moment while choosing: the newest text is the one kept among the versions.
    once = true; const was = type; f.getFile = async () => { const x = await plain(), text = x.text.bind(x); x.text = async () => { if (once) { once = false; await was("א", "מהמחברת ועוד"); } return text(); }; return x; };
    await settle(c, (await one("א")).id, "disk"); const n = await one("א"); expect([n.body, n.versions.at(-1)!.body]).toEqual(["מהקובץ", "מהמחברת ועוד"]);
  });
  it("files become notes in their course and folder, and keep what other apps wrote on top", async () => {
    root.put("מבני נתונים/הרצאות/ערימות.md", "---\ntags: [a]\n---\n\n# ערימה\r\nטקסט"); root.put("אישי/קניות.txt", "חלב"); root.put(".obsidian/x.md", "no"); root.put("pic.png", "x");
    expect(await syncDisk(c)).toMatchObject({ added: 3, written: 0 });
    expect(await one("ערימות")).toMatchObject({ courseId: "ds", folder: "הרצאות", body: "# ערימה\nטקסט" });
    const [mine] = await db.notebooks.toArray(); expect(mine.title).toBe("אישי"); // a new folder at the top is a new notebook
    expect(await one("קניות")).toMatchObject({ courseId: GENERAL, notebookId: mine.id, body: "חלב" }); expect((await one("קניות")).folder).toBeUndefined();
    expect(await syncDisk(c)).toMatchObject({ added: 0, updated: 0, written: 0, clashes: 0 });
    await type("ערימות", "# ערימה\nחדש"); await syncDisk(c);
    expect(root.at("מבני נתונים/הרצאות/ערימות.md").text).toBe("---\r\ntags: [a]\r\n---\r\n\r\n# ערימה\r\nחדש");
  });
  it("new notes are written as files, older ones only when asked", async () => {
    c.since = 100; const n = (id: string, title: string, createdAt: number, p = {}) => ({ id, courseId: "ds", title, body: "x", tags: [], versions: [], createdAt, updatedAt: 1, ...p });
    await db.notes.bulkPut([n("a", "ישן", 50), n("b", "מה? א/ב", 200, { folder: "ש1" }), n("c", "ריק", 200, { body: " " }), n("d", "כללי", 200, { courseId: GENERAL })]);
    await syncDisk(c); expect(root.all()).toEqual(["כללי.md", "מבני נתונים/ריק.md", "מבני נתונים/ש1/מה_ א_ב.md"].sort());
    await syncDisk(c, { all: true }); expect(root.all()).toContain("מבני נתונים/ישן.md"); expect(root.all()).toHaveLength(4);
  });
  it("a change on one side goes to the other, and the old text stays among the versions", async () => {
    const f = root.put("א.md", "one"); await syncDisk(c);
    f.edit("two"); await syncDisk(c); const n = await one("א"); expect(n.body).toBe("two"); expect(n.versions.at(-1)?.body).toBe("one");
    await type("א", "three"); await syncDisk(c, { only: n.id }); expect(f.text).toBe("three");
  });
  it("both changed: nothing is overwritten until the student chooses, and nothing is lost after", async () => {
    for (const keep of ["mine", "disk"] as const) {
      await db.notes.clear(); await db.kv.clear(); const f = root.put("א.md", "one"); await syncDisk(c);
      f.edit("outside"); await type("א", "inside"); const id = (await one("א")).id;
      expect((await syncDisk(c, { only: id })).clashes).toBe(1); expect((await syncDisk(c)).clashes).toBe(1);
      expect(f.text).toBe("outside"); expect((await one("א")).body).toBe("inside"); expect((await map())[id].clash).toBe(true);
      await settle(c, id, keep); const won = keep === "mine" ? "inside" : "outside", n = await one("א");
      expect([f.text, n.body]).toEqual([won, won]); expect(n.versions.at(-1)?.body).toBe(keep === "mine" ? "outside" : "inside");
      expect(await syncDisk(c)).toMatchObject({ clashes: 0, written: 0, updated: 0 });
    }
  });
  it("text being typed right now is not replaced from the folder", async () => {
    const f = root.put("א.md", "one"); await syncDisk(c); const n = await one("א"); typing.add(n.id); f.edit("two");
    expect((await syncDisk(c)).clashes).toBe(1); expect((await one("א")).body).toBe("one");
  });
  it("a file changed between reading and writing is left alone", async () => {
    const f = root.put("א.md", "one"); await syncDisk(c); await type("א", "mine");
    const real = f.getFile.bind(f); let n = 0; f.getFile = async () => { if (++n === 2) f.edit("someone else"); return real(); };
    await syncDisk(c); expect(f.text).toBe("someone else");
    f.getFile = real; expect((await syncDisk(c)).clashes).toBe(1);
  });
  it("renaming follows both ways; deleting never does", async () => {
    root.put("א.md", "text"); await syncDisk(c); const id = (await one("א")).id;
    await db.notes.update(id, { title: "ב", courseId: "ds", folder: "ש" }); await syncDisk(c); expect(root.all()).toEqual(["מבני נתונים/ש/ב.md"]);
    (root.at("מבני נתונים/ש") as unknown as D).kids.clear(); root.put("ג.md", "text"); await syncDisk(c);
    expect(await db.notes.get(id)).toMatchObject({ title: "ג", courseId: GENERAL }); expect(await notes()).toHaveLength(1);
    await db.notes.update(id, { deleted: true }); await syncDisk(c); expect(root.all()).toEqual(["ג.md"]); expect(await notes()).toHaveLength(0);
    await db.notes.update(id, { deleted: false }); await root.removeEntry("ג.md"); await syncDisk(c); await syncDisk(c);
    expect(await notes()).toHaveLength(1); expect(root.all()).toEqual([]); expect((await map())[id].off).toBe(true);
  });
  it("two notes with one name get two files, and a note that came through the cloud is not doubled", async () => {
    const n = (id: string, title: string, body: string) => ({ id, courseId: GENERAL, title, body, tags: [], versions: [], createdAt: 5, updatedAt: 1 });
    await db.notes.bulkPut([n("a", "Same", "1"), n("b", "same", "2")]); await syncDisk(c); expect(root.all()).toHaveLength(2);
    await db.kv.clear(); await syncDisk(c); expect((await notes()).length).toBeLessThanOrEqual(3);
    await db.notes.clear(); await db.kv.clear(); root = new D("x"); c.root = root as never; root.put("t.md", "new"); await db.notes.put(n("a", "t", "old"));
    expect((await syncDisk(c)).clashes).toBe(1); expect(await notes()).toHaveLength(1); expect(root.at("t.md").text).toBe("new");
  });
});

describe("files without a connected folder", () => {
  it("names are safe on every system", () => {
    for (const [a, b] of [["a/b:c*?", "a_b_c__"], ["..\\..\\x", "_.._x"], ["CON", "_CON"], ["  . ", "note"], ["", "note"], ["שיעור 1. ", "שיעור 1"], ["a\nb\u0000", "a_b_"]]) expect(fileNameOf(a)).toBe(b);
    expect(fileNameOf("x".repeat(300))).toHaveLength(80);
  });
  it("properties on top are set aside, a line at the top is not", () => { expect(splitFile("---\na: 1\n---\nb").body).toBe("b"); expect(splitFile("---\nשלום\n---\nb").body).toBe("---\nשלום\n---\nb"); });
  it("opens .md and .txt, and says what it could not", async () => {
    const r = await openFiles([new File(["# a"], "a.md"), new File(["b"], "a.txt"), new File(["x"], "a.pdf"), new File(["\u0000"], "bin.txt")], "ds");
    expect(r.made.map((n) => n.title)).toEqual(["a", "a (2)"]); expect(r.bad).toEqual(["a.pdf", "bin.txt"]);
  });
  it("shares where the phone can, else .txt, else a download", async () => {
    const nav = navigator as unknown as Record<string, unknown>, touch = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({ matches })), share = vi.fn(async () => {});
    nav.share = share; nav.canShare = (x: { files: File[] }) => x.files[0].name.endsWith(".md");
    touch(true); expect(mdFile("t", "b")).toMatchObject({ share: true }); expect(await giveFile("t", "b")).toBe("shared"); expect(share).toHaveBeenCalledOnce();
    nav.canShare = (x: { files: File[] }) => x.files[0].name.endsWith(".txt"); expect(mdFile("t", "b").file.name).toBe("t.txt");
    nav.canShare = () => false; expect(mdFile("t", "b")).toMatchObject({ share: false }); expect(mdFile("t", "b").file.name).toBe("t.md");
    touch(false); nav.canShare = () => true; expect(mdFile("t", "b").share).toBe(false);
    touch(true); nav.share = async () => { throw Object.assign(new Error(), { name: "AbortError" }); }; expect(await giveFile("t", "b")).toBe("cancelled");
    vi.unstubAllGlobals(); delete nav.share; delete nav.canShare;
  });
});
