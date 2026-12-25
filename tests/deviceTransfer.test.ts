import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
import { COLORS_AT, COLORS_KEY, db, getKV, LOOK_KEY, setKV } from "../src/db/db";
import { exportSnapshot, importSnapshot, mergeColors } from "../src/db/snapshot";
import { setCourseColor } from "../src/courses/prefs";
import { captureLook } from "../src/cloud/look";
import { FILES_INDEX, FILES_ON, syncFiles } from "../src/cloud/files";
import type { CloudProvider } from "../src/cloud/types";

beforeEach(async () => { store.clear(); await db.delete(); await db.open(); });

describe("course colors between devices", () => {
  it("merges each course by itself, and a later 'automatic' removes the color", () => {
    const pc = { value: { a: "blue", b: "teal" }, at: { a: 10, b: 10 }, updatedAt: 10 };
    const phone = { value: { a: "rose" }, at: { a: 20, b: 5 }, updatedAt: 20 };
    for (const [x, y] of [[pc, phone], [phone, pc]]) expect(mergeColors(x, y).value).toEqual({ a: "rose", b: "teal" });
    expect(mergeColors(pc, { value: {}, at: { a: 30 }, updatedAt: 30 }).value).toEqual({ b: "teal" });
  });
  it("keeps colors saved before times were kept", () => {
    expect(mergeColors({ value: { a: "blue" }, at: {}, updatedAt: 1 }, { value: { b: "teal" }, at: { b: 5 }, updatedAt: 5 }).value).toEqual({ a: "blue", b: "teal" });
  });
  it("travels in the backup without dropping the other device's colors", async () => {
    await setCourseColor("math", "#112233" as never);
    const pc = await exportSnapshot();
    await db.delete(); await db.open();
    await setCourseColor("physics", "teal" as never);
    await importSnapshot(pc);
    expect(await getKV(COLORS_KEY, {})).toEqual({ math: "#112233", physics: "teal" });
    expect(Object.keys(await getKV(COLORS_AT, {})).sort()).toEqual(["math", "physics"]);
  });
});

describe("language and theme", () => {
  it("a new device takes them, a device that differs keeps its own until something changes", async () => {
    store.set("havruta.theme", "dark");
    await captureLook(100);
    const first = await exportSnapshot();
    await db.delete(); await db.open(); store.clear();
    await captureLook(200);
    await importSnapshot(first);
    expect((await getKV<any>(LOOK_KEY, {})).theme.v).toBe("dark");

    await db.delete(); await db.open(); store.set("havruta.theme", "light");
    await captureLook(300);
    await importSnapshot(first);
    expect((await getKV<any>(LOOK_KEY, {})).theme.v).toBe("light");
    store.set("havruta.theme", "dark"); await captureLook(400);
    expect((await getKV<any>(LOOK_KEY, {})).theme).toEqual({ v: "dark", at: 400 });
  });
});

function cloud() {
  const json = new Map<string, unknown>(), blobs = new Map<string, Blob>();
  const p = { id: "folder", name: "Mem", blobs, json,
    read: async (n: string) => (json.has(n) ? { data: structuredClone(json.get(n)), etag: "1" } : null),
    write: async (n: string, d: unknown) => void json.set(n, structuredClone(d)),
    putFile: async (n: string, b: Blob) => void blobs.set(n, b), getFile: async (n: string) => blobs.get(n) ?? null, removeFile: async (n: string) => void blobs.delete(n) };
  return p as unknown as CloudProvider & { blobs: typeof blobs; json: typeof json };
}
const file = (id: string, extra = {}) => ({ id, courseId: "c1", name: `${id}.txt`, mime: "text/plain", size: 2, kind: "text" as const, blob: new Blob(["hi"]), source: "import" as const, addedAt: 1, ...extra });
/** Switch to another device: a clean database, or one saved before. */
const other = async (rows: any[] = [], had: string[] = []) => { await db.delete(); await db.open(); await setKV(FILES_ON, true); await db.myFiles.bulkPut(rows); await setKV("cloud.files.folder", had); };

describe("the student's own files", () => {
  it("does nothing until it is turned on", async () => {
    const c = cloud();
    await db.myFiles.put(file("aaaaaaaa"));
    expect(await syncFiles(c)).toEqual({ up: 0, down: 0, gone: 0, skipped: 0 });
    expect(c.blobs.size).toBe(0);
  });
  it("goes up, arrives on another device, and a deletion follows", async () => {
    const c = cloud();
    await other([file("aaaaaaaa"), file("bbbbbbbb", { source: "folder" }), file("cccccccc", { size: 30 * 1024 * 1024 })]);
    expect(await syncFiles(c, 10)).toMatchObject({ up: 1, skipped: 1 });
    await other();
    expect(await syncFiles(c, 20)).toMatchObject({ down: 1, up: 0 });
    expect(await db.myFiles.get("aaaaaaaa")).toMatchObject({ name: "aaaaaaaa.txt", courseId: "c1", text: "hi" });
    await db.myFiles.delete("aaaaaaaa");
    await syncFiles(c, 30);
    expect(c.blobs.size).toBe(0);
    expect((c.json.get(FILES_INDEX) as any).aaaaaaaa).toEqual({ at: 30, deleted: true });
    await other([file("aaaaaaaa")], ["aaaaaaaa"]);
    expect(await syncFiles(c, 40)).toMatchObject({ gone: 1, up: 0 });
    expect(await db.myFiles.count()).toBe(0);
  });
  it("a device whose browser data was cleared deletes nothing", async () => {
    const c = cloud();
    await other([file("aaaaaaaa")]); await syncFiles(c, 10);
    await other(); await syncFiles(c, 20);
    expect(c.blobs.size).toBe(1);
  });
  it("a linked folder reaches the phone when asked, follows changes, and the phone never touches it", async () => {
    const c = cloud(), dir = { name: "n", kind: "directory", values: async function* () {}, queryPermission: async () => "prompt" };
    const { LINKS_KEY } = await import("../src/notes/folderLink");
    const doc = (extra = {}) => file("dddddddd", { source: "folder", path: "a/d.txt", dir: "a", lastModified: 5, ...extra });
    let phone = true;
    // A stand-in folder can't be stored in the database with its functions, so its row is answered here.
    const real = db.kv.get.bind(db.kv), spy = vi.spyOn(db.kv, "get").mockImplementation(((k: string) => (k === LINKS_KEY ? Promise.resolve({ key: k, value: [{ id: "main", name: "n", handle: dir, phone }] }) : real(k))) as any);
    try {
      await other([doc()]);
      expect(await syncFiles(c, 10)).toMatchObject({ up: 1 });
      phone = false; await other();
      expect(await syncFiles(c, 20)).toMatchObject({ down: 1 });
      expect(await db.myFiles.get("dddddddd")).toMatchObject({ source: "import", dir: "a", lastModified: 5 });
      // Deleted on the phone: the folder's file stays, and does not come back by itself.
      await db.myFiles.delete("dddddddd"); await syncFiles(c, 30);
      phone = true; await other([doc()], ["dddddddd"]);
      expect(await syncFiles(c, 40)).toMatchObject({ up: 0, gone: 0 });
      expect(await db.myFiles.count()).toBe(1);
      // Changed in the folder: goes again.
      await other([doc({ lastModified: 9 })], []);
      expect(await syncFiles(c, 50)).toMatchObject({ up: 1 });
      // The phone had the earlier copy and gets the new one.
      phone = false; await other([file("dddddddd", { lastModified: 5 })], ["dddddddd"]);
      expect(await syncFiles(c, 60)).toMatchObject({ down: 1 });
      expect((await db.myFiles.get("dddddddd"))!.lastModified).toBe(9);
      // Switched off on the computer: the copies leave the cloud, the folder's file stays.
      await other([doc({ lastModified: 9 })], ["dddddddd"]);
      await syncFiles(c, 70);
      expect(c.blobs.size).toBe(0); expect(await db.myFiles.count()).toBe(1);
      phone = true; expect(await syncFiles(c, 80)).toMatchObject({ up: 1 }); // and on again
    } finally { spy.mockRestore(); }
  });
});
