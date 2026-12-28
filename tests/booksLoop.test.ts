// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as cloud from "../src/cloud";
import { adoptToken, gdrive } from "../src/cloud/gdrive";
import type { CloudProvider } from "../src/cloud/types";
import { vault } from "../src/crypto/vault";
import { db, setKV } from "../src/db/db";
import { createBook, dissolveFolder, newFolder, removeBook } from "../src/notes/books";
import type { MyFile } from "../src/notes/myFiles";
import { createNote, freeTitle, GENERAL } from "../src/notes/tree";
import { halt, resetLeaving, setQuiet, syncV2, useWire } from "../src/sync/run";
import { numbered, numberedFile } from "../src/util/numbered";
import { FakeDrive } from "./fakeDrive";
import { MemStore } from "./syncBench";

let drive: FakeDrive, store: MemStore, p: CloudProvider, now: number, me = "pc";
const kept = new Map<string, Record<string, unknown[]>>();
async function on(who: string) {
  if (who === me) return; const all: Record<string, unknown[]> = {}; for (const t of db.tables) all[t.name] = await t.toArray(); kept.set(me, all); me = who; const next = kept.get(who);
  for (const t of db.tables) { await t.clear(); if (next?.[t.name]?.length) await t.bulkPut(next[t.name] as never[]); }
  if (!next) await fresh(all.kv.filter((r) => (r as { key: string }).key === "vault.meta"));
}
async function fresh(meta: unknown[] = []) { await db.kv.bulkPut(meta as never[]); await setKV("cloud.active", "gdrive"); await setKV("settings.syncBooks", true); await adoptToken({ token: "t", exp: Date.now() + 9e9 }); }
const sync = async () => { const r = await syncV2(p); halt(); if (r.booksError) throw r.booksError; return r; };
const round = async (n = 1, gap = 200_000) => { for (let i = 0; i < n; i++) for (const w of ["pc", "tablet", "office"]) { await on(w); await sync(); now += gap; } };
const live = async () => (await db.notes.toArray()).filter((n) => !n.deleted).map((n) => n.title).sort();
beforeEach(async () => {
  vi.stubGlobal("Blob", NodeBlob); vi.stubGlobal("File", NodeFile); vi.spyOn(console, "warn").mockImplementation(() => {}); now = 1.8e12; vi.spyOn(Date, "now").mockImplementation(() => now++); halt(); setQuiet() /* nothing runs beside the test: the devices share one database here */; useWire({ publish: () => {}, subscribe: () => () => {} }); kept.clear(); me = "pc";
  drive = new FakeDrive(); drive.stub(); store = new MemStore(); p = { ...gdrive, store: async () => store, silentReady: async () => true }; vi.spyOn(cloud.PROVIDERS, "find").mockImplementation((f) => ([p] as CloudProvider[]).filter(f as never)[0]);
  await Promise.all(db.tables.map((t) => t.clear())); vault.lock(); await vault.create("123456"); await fresh();
}, 20_000);
afterEach(() => { halt(); resetLeaving(); vi.restoreAllMocks(); });

vi.mock("../src/db/wipe", () => ({ wipeDevice: vi.fn(async () => {}) }));
const files = () => drive.tree().filter((x) => !x.endsWith("/")), all = ["pc", "tablet", "office"], each = async (f: (w: string) => Promise<void>) => { for (const w of all) { await on(w); await f(w); } };
const pdf = (id: string, x: Partial<MyFile> = {}): MyFile => { const b = new Blob([`%PDF-1.7 ${id}`], { type: "application/pdf" }); return { id, courseId: GENERAL, name: `${id}.pdf`, mime: "application/pdf", kind: "pdf", size: b.size, blob: b, source: "import", addedAt: now, lastModified: 5, ...x }; };
/** The small list of names is lost, as when another device's write covered it. */
const loseList = () => { for (const n of drive.nodes.values()) if (n.name === "havruta-books.json") n.data = new Blob([JSON.stringify({ v: 1, files: {}, books: {} })]); };
const nested = /\(\d+\)\s*\(\d+\)/;
/** What the sync between the devices says of a file, on a device that has nothing else. */
const tombs = async () => (await db.syncRows.where("d").equals("files").toArray()).filter((r) => r.deletedAt).map((r) => r.id);

describe("three devices, the sync and the notebooks as files in Google Drive", () => {
  it("one note is one file, whoever syncs first and however many times, also when the list of names is lost", async () => {
    await round(); await on("office"); const n = await createNote({ courseId: GENERAL, title: "פתק חדש", body: "שלום" }); await sync(); expect(files()).toEqual(["פתק חדש.md"]);
    for (let i = 0; i < 5; i++) { if (i % 2) loseList(); await round(1, i === 2 ? 5000 : 400_000); expect(files()).toEqual(["פתק חדש.md"]); }
    await each(async () => expect((await db.notes.toArray()).map((x) => x.id)).toEqual([n.id]));
  }, 60_000);
  it("the note reaches another device before its file is up: that device doesn't put a second one there", async () => {
    await round(); await on("pc"); await createNote({ courseId: GENERAL, title: "n", body: "x" }); drive.before = (w) => { if (w.startsWith("POST /upload")) throw new Error("offline"); }; await expect(sync()).rejects.toThrow("offline"); drive.before = undefined;
    await on("tablet"); await sync(); expect(await live()).toEqual(["n"]); expect(files()).toEqual([]); await on("pc"); await sync(); expect(files()).toEqual(["n.md"]);
    // Its device never comes back: after a while another one does it.
    await createNote({ courseId: GENERAL, title: "m", body: "y" }); drive.before = (w) => { if (w.startsWith("POST /upload")) throw new Error("offline"); }; await sync().catch(() => {}); drive.before = undefined; await on("tablet"); await sync(); now += 700_000; await sync(); await round(2); expect(files()).toEqual(["m.md", "n.md"]);
  }, 60_000);
  it("two devices that did put it there at the same moment: one stays, the same on all, and no word is lost", async () => {
    const n = await createNote({ courseId: GENERAL, title: "n", body: "one" }); await round(); const at = drive.at("n.md")!; for (const t of ["one", "one", "other words"]) drive.add(at.up, "n.md", new Blob([t]), { havrutaId: n.id }); expect(files()).toHaveLength(4);
    await round(2); expect(files()).toEqual(["n.md"]); expect(await drive.at("n.md")!.data!.text()).toBe("one"); expect(drive.nodes.get(at.id)!.trashed).toBeUndefined();
    await each(async () => { expect(await live()).toEqual(["n"]); expect((await db.notes.get(n.id))!.body).toBe("one"); }); expect((await db.notes.get(n.id))!.versions.map((v) => v.body)).toContain("other words");
  }, 60_000);
  it("three notes of one name are three files, and the number never grows", async () => {
    await round(); for (const w of all) { await on(w); await createNote({ courseId: GENERAL, title: "פתק חדש", body: w }); }
    for (let i = 0; i < 6; i++) { await round(); if (i < 4) loseList(); } expect(files()).toEqual(["פתק חדש (2).md", "פתק חדש (3).md", "פתק חדש.md"]); await each(async () => expect(await live()).toEqual(["פתק חדש", "פתק חדש", "פתק חדש"]));
    await on("pc"); const l = await db.notes.toArray(), first = l.find((x) => x.body === "pc")!; await db.notes.update(first.id, { deleted: true, updatedAt: now }); await round(2); expect((await Promise.all(files().map((f) => drive.at(f)!.data!.text()))).sort()).toEqual(["office", "tablet"]); await each(async () => expect(await live()).toHaveLength(2));
    await db.notes.toCollection().modify({ deleted: true, updatedAt: now }); await round(3); expect(files()).toEqual([]); await each(async () => expect(await live()).toEqual([]));
  }, 60_000);
  it("leaving a device after sending what waits: the note is there once", async () => {
    await round(); await on("office"); await createNote({ courseId: GENERAL, title: "מהיר", body: "" }); const { leaveDevice } = await import("../src/sync/devices"); await leaveDevice({ flush: true }); expect(files()).toEqual(["מהיר.md"]);
    await vault.unlock("123456"); for (let i = 0; i < 4; i++) for (const w of ["pc", "tablet"]) { await on(w); await adoptToken({ token: "t", exp: Date.now() + 9e9 }); await sync(); now += 200_000; expect(await live()).toEqual(["מהיר"]); } expect(files()).toEqual(["מהיר.md"]);
  }, 60_000);
});

describe("deleted in Havruta", () => {
  it("a note, a PDF, a page and a folder go to the trash of the cloud, and no device brings them back", async () => {
    const b = await createBook({ title: "יומן" }); await newFolder(b.id, "", "שבוע 1"); const n = await createNote({ courseId: GENERAL, notebookId: b.id, folder: "שבוע 1", title: "n", body: "x" }); await db.myFiles.bulkPut([pdf("aaaaaaaa", { notebookId: b.id, dir: "שבוע 1" }), pdf("bbbbbbbb", { paper: "lines" })]);
    await round(2); expect(drive.tree()).toEqual(["bbbbbbbb.pdf", "יומן/", "יומן/שבוע 1/", "יומן/שבוע 1/aaaaaaaa.pdf", "יומן/שבוע 1/n.md"].sort()); await on("office"); expect(await db.myFiles.count()).toBe(2);
    await db.notes.update(n.id, { deleted: true, updatedAt: now }); await db.myFiles.bulkDelete(["aaaaaaaa", "bbbbbbbb"]); await sync(); expect(files()).toEqual([]); expect(await tombs()).toEqual(["file:aaaaaaaa", "file:bbbbbbbb"]); expect(drive.trash()).toEqual(["aaaaaaaa.pdf", "bbbbbbbb.pdf", "n.md"]);
    await dissolveFolder(b.id, "שבוע 1"); await sync(); expect(drive.tree()).toEqual(["יומן/"]); await removeBook(b.id, "יומן", false); await sync(); expect(drive.tree()).toEqual([]);
    loseList(); await round(3); await each(async () => { expect(await live()).toEqual([]); expect(await db.myFiles.count()).toBe(0); expect(await db.notebooks.filter((x) => !x.deleted).count()).toBe(0); expect(await tombs()).toEqual(["file:aaaaaaaa", "file:bbbbbbbb"]); }); expect(drive.tree()).toEqual([]);
  }, 60_000);
  it("a file left behind there goes too, also when only the sync remembers it was deleted", async () => {
    const n = await createNote({ courseId: GENERAL, title: "n", body: "x" }); await db.myFiles.put(pdf("aaaaaaaa")); await round(2); const up = drive.at("n.md")!.up; await on("pc"); await db.notes.update(n.id, { deleted: true, updatedAt: now }); await db.myFiles.delete("aaaaaaaa"); await round(2); expect(files()).toEqual([]);
    loseList(); drive.add(up, "n.md", new Blob(["x"]), { havrutaId: n.id }); drive.add(up, "aaaaaaaa.pdf", new Blob(["%PDF-1.7 aaaaaaaa"], { type: "application/pdf" }), { havrutaId: "aaaaaaaa" }); now += 9e6;
    await on("new"); await sync(); expect(files()).toEqual([]); expect(await live()).toEqual([]); expect(await db.myFiles.count()).toBe(0); await round(2); expect(files()).toEqual([]);
  }, 60_000);
  it("the copies of older versions, with no mark on them and no list: they go with the note they were copies of", async () => {
    const n = await createNote({ courseId: GENERAL, title: "פתק חדש", body: "שלום" }); await round(2); const up = drive.at("פתק חדש.md")!; up.props = undefined; for (const x of ["פתק חדש (2).md", "פתק חדש (2) (2).md", "פתק חדש (3) (2) (2).md"]) drive.add(up.up, x, new Blob(["שלום"])); loseList(); now += 9e6;
    await round(2); expect(files()).toEqual(["פתק חדש.md"]); expect(up.props).toEqual({ havrutaId: n.id }); await each(async () => expect(await live()).toEqual(["פתק חדש"])); for (const x of ["פתק חדש (2).md", "פתק חדש (4) (2).md"]) drive.add(up.up, x, new Blob(["שלום"])); now += 9e6;
    await db.notes.update(n.id, { deleted: true, updatedAt: now }); await round(2); expect(files()).toEqual([]); await each(async () => expect(await live()).toEqual([]));
  }, 60_000);
  it("undo brings the file back, once; and what was written elsewhere since stays", async () => {
    const n = await createNote({ courseId: GENERAL, title: "n", body: "x" }), f = pdf("aaaaaaaa"); await db.myFiles.put(f); await round(2); await on("pc"); await db.notes.update(n.id, { deleted: true, updatedAt: now }); await db.myFiles.delete("aaaaaaaa"); await sync(); await on("tablet"); await sync(); expect(files()).toEqual([]);
    await on("pc"); await db.notes.update(n.id, { deleted: false, updatedAt: now }); await db.myFiles.put(f); await sync(); await round(2); expect(files()).toEqual(["aaaaaaaa.pdf", "n.md"]); await each(async () => { expect(await live()).toEqual(["n"]); expect(await db.myFiles.count()).toBe(1); });
    await on("tablet"); await db.notes.update(n.id, { body: "x, and more", updatedAt: now }); await on("pc"); await db.notes.update(n.id, { deleted: true, updatedAt: now }); await sync(); expect(files()).toEqual(["aaaaaaaa.pdf"]); await round(2); expect(files()).toEqual(["aaaaaaaa.pdf", "n.md"]); expect(await drive.at("n.md")!.data!.text()).toBe("x, and more"); await each(async () => expect(await live()).toEqual(["n"]));
  }, 60_000);
  it("one that can't be taken away now is tried again, and doesn't hold up the rest", async () => {
    const n = await createNote({ courseId: GENERAL, title: "n", body: "x" }); await round(); await on("pc"); await db.notes.update(n.id, { deleted: true, updatedAt: now }); await createNote({ courseId: GENERAL, title: "m", body: "y" }); const id = drive.at("n.md")!.id; let bad = true; const real = drive.fetch.bind(drive);
    vi.stubGlobal("fetch", async (u: string, o: RequestInit = {}) => { if (String(o.body).includes("trashed") && String(u).includes(id) && bad) return { ok: false, status: 403, headers: new Headers(), text: async () => "", json: async () => ({}), clone() { return this; } }; return real(u, o); });
    await sync(); expect(files()).toEqual(["m.md", "n.md"]); bad = false; await round(1); expect(files()).toEqual(["m.md"]);
  }, 60_000);
});

it("a number is never put after a number", () => {
  const has = new Set<string>(["פתק חדש"]), out: string[] = []; for (let i = 0; i < 5; i++) { const t = numbered(out.at(-1) ?? "פתק חדש", (x) => has.has(x)); has.add(t); out.push(t); } expect(out).toEqual([2, 3, 4, 5, 6].map((i) => `פתק חדש (${i})`));
  const taken = (...l: string[]) => (x: string) => l.includes(x); expect(numbered("a (2) (2)", taken("a (2) (2)"))).toBe("a (3)"); expect(numbered("a (3) (2)", taken("a (3) (2)", "a (3)"))).toBe("a (4)"); expect(numbered("Exam (2024)", taken("Exam (2024)"))).toBe("Exam (2024) (2)"); expect(numberedFile("a (2).md", taken("a (2).md"))).toBe("a (3).md");
  expect(freeTitle("a (2)", ["a", "a (2)"])).toBe("a (3)"); for (const t of out) expect(t).not.toMatch(nested);
});
