import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import type { MyFile } from "../src/notes/myFiles";
import { farFiles, FilesSync, letGo } from "../src/sync/blobs";
import { makeKeys } from "../src/sync/seal";
import { device, MemStore, RAW, settle, type Clock, type Device } from "./syncBench";

type D = Device & { files: FilesSync };
let store: MemStore, clock: Clock, home: D, phone: D;
const DAY = 86_400_000;
async function dev(id: string, name: string): Promise<D> {
  const keys = await makeKeys(RAW, 1), box: { files?: FilesSync } = {};
  const d = await device(store, clock, id, name, { deps: { files: { stamp: () => box.files!.stamp(), merge: (r, o) => box.files!.merge(r, o), agreed: (o) => box.files!.agreed(o) } } });
  box.files = new FilesSync({ db: d.db, store, keys, keyOf: (e) => (e === 1 ? keys.shard : undefined), me: id, now: d.now }); return { ...d, files: box.files };
}
const file = (id: string, text: string, mod: number, name = `${id}.txt`): MyFile => { const blob = new Blob([text], { type: "text/plain" }); return { id, courseId: "c", name, mime: "text/plain", size: blob.size, kind: "text", blob, source: "import", lastModified: mod, addedAt: clock.now }; };
const blobs = () => [...store.files.keys()].filter((k) => k.startsWith("blobs/"));
const text = async (d: D, id: string) => (await d.db.myFiles.get(id))?.blob.text();
beforeEach(async () => { store = new MemStore(); clock = { now: 1_790_000_000_000 }; home = await dev("home", "בית"); phone = await dev("phone", "טלפון"); });

it("a file is listed on the other device at once, and brought when it is opened", async () => {
  await home.db.myFiles.bulkPut([file("file-1", "שלום", 5), file("file-2", "שלום", 6, "עותק.txt")]); await home.sync();
  expect(blobs()).toHaveLength(1); // the same content goes up once
  expect(new TextDecoder().decode(store.files.get(blobs()[0])!.bytes)).not.toContain("שלום");
  store.drain(); await phone.sync(); expect(store.gets.filter((g) => g.startsWith("blobs/"))).toEqual([]); expect(await phone.db.myFiles.count()).toBe(0);
  expect((await farFiles(phone.db)).map((f) => f.name).sort()).toEqual(["file-1.txt", "עותק.txt"]);
  await phone.files.open("file-1"); expect(await text(phone, "file-1")).toBe("שלום"); expect(await farFiles(phone.db)).toHaveLength(1);
  store.drain(); await settle([phone, home], 2); expect(store.drain().filter((p) => p !== "manifest.json")).toEqual([]);
});
it("deleted on one device: gone on the other, and not brought back", async () => {
  await home.db.myFiles.put(file("file-1", "א", 5)); await settle([home, phone]); await phone.files.open("file-1");
  clock.now += DAY; await home.db.myFiles.delete("file-1"); await settle([home, phone], 2);
  expect(await phone.db.myFiles.count()).toBe(0); expect(await farFiles(phone.db)).toEqual([]);
  clock.now += DAY; await settle([home, phone], 2); await home.db.myFiles.put(file("file-2", "ב", 5)); await home.sync(); await home.files.prune(); expect(blobs()).toHaveLength(1); // the deleted one's content is no use to anyone
});
it("written on two devices: both stay", async () => {
  await home.db.myFiles.put(file("file-1", "א", 5)); await settle([home, phone]); await phone.files.open("file-1");
  clock.now += DAY; await home.db.myFiles.put(file("file-1", "מהבית", 50)); await phone.db.myFiles.put(file("file-1", "מהטלפון", 60)); await home.sync(); await phone.sync(); await settle([phone, home], 2);
  expect(await text(phone, "file-1")).toBe("מהבית"); expect(await text(home, "file-1")).toBe("מהבית");
  const [far] = await farFiles(home.db); expect(far.name).toContain("עותק מתנגש"); await home.files.open(far.id); expect(await text(home, far.id)).toBe("מהטלפון");
});
it("written on again: the newer reaches a device that has it, and the old content goes a day later", async () => {
  await home.db.myFiles.put(file("file-1", "א", 5)); await settle([home, phone]); await phone.files.open("file-1");
  clock.now += DAY; await home.db.myFiles.put(file("file-1", "אב", 50)); await settle([home, phone], 2); expect(await text(phone, "file-1")).toBe("אב"); expect(blobs()).toHaveLength(2);
  clock.now += 2 * DAY; await home.db.myFiles.put(file("file-9", "ט", 5)); await settle([home, phone], 2); clock.now += DAY; await home.files.prune(); expect(blobs()).toHaveLength(2);
});
it("an office computer lets go of what isn't open, without deleting it anywhere", async () => {
  await home.db.myFiles.bulkPut([file("file-1", "א", 5), file("file-2", "ב", 5)]); await settle([home, phone]); await phone.files.open("file-1"); await phone.files.open("file-2");
  await phone.db.myFiles.put(file("file-3", "חדש, עוד לא נשלח", 5));
  expect(await letGo(phone.db, (id) => id === "file-2")).toBe(1); expect((await phone.db.myFiles.toCollection().primaryKeys()).sort()).toEqual(["file-2", "file-3"]);
  await settle([phone, home], 2); expect(await home.db.myFiles.count()).toBe(2); expect((await farFiles(phone.db)).map((f) => f.id)).toEqual(["file-1"]);
});

const from = (o: Partial<MyFile>, x: MyFile): MyFile => ({ ...x, ...o });
it("a lot to send is left for beside the sync: the list names only what has arrived", async () => {
  const f = (inline?: number) => new FilesSync({ db: home.db, store, keys: k, keyOf: () => k.shard, me: "home", now: home.now, inline, folders: new Set(["main"]) }), k = await makeKeys(RAW, 1), o = { me: { id: "home", name: "בית" }, now: clock.now, nameOf: () => "", copyTitle: (t: string) => t } as never;
  await home.db.myFiles.bulkPut(["a", "b", "c", "d", "e"].map((x, i) => from({ source: "folder", path: `${x}.txt`, dir: "הרצאות" }, file(`file-${x}`, `${x}`.repeat(20 + i), 5))));
  const a = f(50), first = await a.merge(null, o); expect(a.left).toBe(5); expect(first.out).toEqual({}); expect(blobs()).toEqual([]);
  let now = 0, most = 0; const once = store.putOnce.bind(store); store.putOnce = async (...x) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); await once(...x); now--; };
  let sent = 0; await f(50).send({ sent: () => sent++ }); expect(sent).toBe(5); expect(blobs()).toHaveLength(5); expect(most).toBe(3); // not one by one, and not all at once
  const b = f(50), then = await b.merge(null, o); expect(b.left).toBe(0); expect(Object.keys(then.out)).toHaveLength(5);
  await expect(f().send({ may: async () => { throw new Error("CHECK"); } })).resolves.toBeUndefined(); // nothing left to ask about
});
it("with the notebooks as files in the cloud: only what they leave out goes here", async () => {
  const k = await makeKeys(RAW, 1), f = new FilesSync({ db: home.db, store, keys: k, keyOf: () => k.shard, me: "home", now: home.now, books: true, folders: new Set(["main"]) }), o = { me: { id: "home", name: "בית" }, now: clock.now, nameOf: () => "", copyTitle: (t: string) => t } as never;
  await home.db.myFiles.bulkPut([file("file-page", "דף", 5), from({ source: "folder", path: "a.txt" }, file("file-folder", "הרצאה", 5)), from({ disk: { own: true, size: 1, mod: 1 } }, file("file-own1", "קובץ", 5))]);
  const theirs = { "file:file-other": { hlc: "0000000000001-0000-phone", v: { name: "x", mime: "", size: 1, courseId: "c", addedAt: 1, sha: "a".repeat(64) } } };
  const { out } = await f.merge(theirs, o); expect(Object.keys(out).sort()).toEqual(["file:file-folder", "file:file-other", "file:file-own1"]); expect((await home.db.syncRows.toArray()).map((r) => r.id).sort()).toEqual(["file:file-folder", "file:file-own1"]);
});
it("with the notebooks carrying the files: a file this list once carried is still taken off it, on both", async () => {
  await home.db.myFiles.put(file("file-1", "א", 5)); await settle([home, phone]); await phone.files.open("file-1");
  const k = await makeKeys(RAW, 1), f = (d: D) => new FilesSync({ db: d.db, store, keys: k, keyOf: () => k.shard, me: d === home ? "home" : "phone", now: d.now, books: true }), o = (id: string) => ({ me: { id, name: id }, now: clock.now, nameOf: () => "", copyTitle: (t: string) => t }) as never;
  clock.now += DAY; const list = (await f(home).merge(null, o("home"))).out; // nothing deleted: nothing said
  expect(Object.values(list).some((r) => r.deletedAt)).toBe(false);
  await home.db.myFiles.delete("file-1"); const { out, push } = await f(home).merge({}, o("home")); expect(push).toBe(true); expect(out["file:file-1"].deletedAt).toBeTruthy();
  await f(phone).merge(out, o("phone")); expect(await phone.db.myFiles.count()).toBe(0); expect(await farFiles(phone.db)).toEqual([]);
});
it("a file taken out of a linked folder, or a copy of it deleted on the phone, goes from the others; a folder that was taken off says nothing", async () => {
  const k = await makeKeys(RAW, 1), f = (d: D, on: string[] = []) => new FilesSync({ db: d.db, store, keys: k, keyOf: () => k.shard, me: d === home ? "home" : "phone", now: d.now, folders: new Set(on) }), o = (id: string) => ({ me: { id, name: id }, now: clock.now, nameOf: () => "", copyTitle: (t: string) => t }) as never;
  await home.db.myFiles.bulkPut(["a", "b", "c"].map((x) => from({ source: "folder", path: `${x}.txt` }, file(`file-${x}`, x, 5)))); const go = async (d: D, r: Parameters<FilesSync["merge"]>[0], ...on: string[]) => { const x = f(d, on), { out } = await x.merge(r, o(d === home ? "home" : "phone")); await x.agreed(out); return out; };
  const out = await go(home, null, "main"); await go(phone, out); expect(await farFiles(phone.db)).toHaveLength(3);
  clock.now += 1000; await home.db.myFiles.delete("file-a"); const two = await go(home, out, "main"); await go(phone, two); expect((await farFiles(phone.db)).map((x) => x.id)).toEqual(["file-b", "file-c"]);
  await f(phone).open("file-b"); clock.now += 1000; await phone.db.myFiles.delete("file-b"); const three = await go(phone, two); expect(three["file:file-b"].deletedAt).toBeTruthy(); await go(home, three, "main"); expect(await home.db.myFiles.get("file-b")).toBeTruthy(); // the folder's own file is never touched
  await home.db.myFiles.clear(); const four = await go(home, three); expect(four["file:file-c"].deletedAt).toBeUndefined();
});
it("content nobody needs any more leaves the cloud: not at once, never while another file has the same, and asked for again when it failed", async () => {
  await home.db.myFiles.bulkPut([file("file-1", "same", 5), file("file-2", "same", 5), file("file-3", "other", 5)]); await settle([home, phone]); expect(blobs()).toHaveLength(2);
  await home.db.myFiles.bulkDelete(["file-1", "file-3"]); await home.sync(); await home.files.prune(); expect(blobs()).toHaveLength(2); // another device may be on its way to use it
  clock.now += 20 * 60_000; const real = store.remove.bind(store); store.remove = async () => { throw new Error("Google Drive 500"); }; const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); await home.files.prune(); expect(blobs()).toHaveLength(2); warn.mockRestore(); store.remove = real;
  await home.files.prune(); expect(blobs()).toHaveLength(1); await phone.sync(); expect(await text(phone, "file-2").catch(() => null) ?? (await phone.files.open("file-2")).name).toBeTruthy();
  // Brought back after its content left: it goes up again.
  await home.db.myFiles.put(file("file-3", "other", 5)); await settle([home, phone]); expect(blobs()).toHaveLength(2); await phone.files.open("file-3"); expect(await text(phone, "file-3")).toBe("other");
});
