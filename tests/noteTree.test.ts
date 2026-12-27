// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db, getKV } from "../src/db/db";
import { newCard } from "../src/study/srs";
import { addFolder, buildTree, cleanFolder, duplicateNote, GENERAL, linksTo, moveFolder, noteHref, renameLinks, resolveLink } from "../src/notes/tree";

const n = (id: string, courseId: string, title: string, body = "", p = {}) => ({ id, courseId, title, body, tags: [], versions: [], createdAt: 1, updatedAt: 1, ...p });
beforeEach(async () => { await db.notes.clear(); await db.kv.clear(); });

it("a link means the note of the same course, then a general one, then any other", () => {
  const all = [n("a", "x", "גרף"), n("b", "y", "גרף"), n("g", GENERAL, "כללי"), n("c", "y", "רק כאן")];
  expect(resolveLink(all, "y", " גרף ")?.id).toBe("b"); expect(resolveLink(all, "x", "כללי")?.id).toBe("g"); expect(resolveLink(all, "x", "רק כאן")?.id).toBe("c"); expect(resolveLink(all, "x", "אין")).toBeUndefined();
});
it("backlinks come from every course, but only from links that really lead here", () => {
  const all = [n("a", "x", "T"), n("b", "y", "T"), n("1", "x", "1", "ראו [[t]]"), n("2", "y", "2", "[[T]]"), n("3", "z", "3", "[[T]] ו-`[[`"), n("4", "x", "4", "[[T]]", { deleted: true })];
  expect(linksTo(all, all[0]).map((x) => x.id)).toEqual(["1", "3"]); expect(linksTo(all, all[1]).map((x) => x.id)).toEqual(["2"]);
});
it("links follow a note that got a new name", async () => {
  await db.notes.bulkPut([n("a", "x", "חדש"), n("1", "x", "1", "[[ישן]] ו-[[אחר]]"), n("b", "y", "ישן"), n("2", "y", "2", "[[ישן]]")]);
  expect(await renameLinks("a", "ישן", "חדש")).toBe(1); expect((await db.notes.get("1"))!.body).toBe("[[חדש]] ו-[[אחר]]"); expect((await db.notes.get("2"))!.body).toBe("[[ישן]]");
});
it("folders: clean paths, a tree, moving and removing without losing notes", async () => {
  expect(cleanFolder(" a //../b/ ")).toBe("a/b");
  await db.notes.bulkPut([n("a", "x", "a", "", { folder: "L/1" }), n("b", "x", "b"), n("c", "x", "c", "", { folder: "Lab" })]); await addFolder("x", "L/2");
  const tree = buildTree(await db.notes.toArray(), (await getKV<Record<string, string[]>>("notes.folders", {})).x);
  expect(tree.folders.map((f) => [f.name, f.count])).toEqual([["L", 1], ["Lab", 1]]); expect(tree.folders[0].folders.map((f) => f.name)).toEqual(["1", "2"]);
  await moveFolder("x", "L", "M"); expect((await db.notes.get("a"))!.folder).toBe("M/1"); expect((await db.notes.get("c"))!.folder).toBe("Lab");
  await moveFolder("x", "M/1", ""); expect((await db.notes.get("a"))!.folder).toBe("M"); await moveFolder("x", "M", "M/x"); expect((await db.notes.get("a"))!.folder).toBe("M");
});
it("a copy gets a free name, and a card remembers its note", async () => {
  await db.notes.bulkPut([n("a", "x", "a", "body"), n("b", "x", "a (2)")]); expect(await duplicateNote("a")).toMatchObject({ title: "a (3)", body: "body", courseId: "x" });
  expect(newCard({ courseId: "x", front: "f", back: "b", sourceNoteId: "a" }).sourceNoteId).toBe("a");
  expect(noteHref({ id: "a", courseId: GENERAL })).toBe("#/notes?note=a"); expect(noteHref({ id: "a", courseId: "m:1" })).toBe("#/course/m%3A1?tab=notes&note=a");
});
