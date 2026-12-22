// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db } from "../src/db/db";
import { putAside, recoverNotes } from "../src/notes/rescue";
import { saveNote } from "../src/notes/save";

const note = (updatedAt: number, id = "n") => ({ id, courseId: "c", title: "t", body: "old", tags: [], versions: [], createdAt: 1, updatedAt });
const bodies = async () => { const n = (await db.notes.get("n"))!; return [n.body, ...n.versions.map((v) => v.body)]; };
beforeEach(async () => { localStorage.clear(); await db.notes.clear(); });

it("brings back what was typed before a refresh, once, for every note", async () => {
  await db.notes.bulkPut([note(10), note(10, "m")]);
  putAside({ id: "n", title: "t", body: "new", at: 20 }); putAside({ id: "m", title: "t", body: "new2", at: 20 });
  expect(await recoverNotes()).toBe(2);
  expect((await db.notes.get("n"))!.body).toBe("new"); expect((await db.notes.get("m"))!.body).toBe("new2");
  expect(await recoverNotes()).toBe(0);
});
it("keeps a newer note and files the rescued text as an earlier version; junk is dropped", async () => {
  await db.notes.put(note(30)); putAside({ id: "n", title: "t", body: "new", at: 20 });
  localStorage.setItem("havruta.note.rescue.x", "{broken");
  await recoverNotes();
  expect(await bodies()).toEqual(["old", "new"]);
  expect(Object.keys(localStorage)).toEqual([]);
});
it("an editor that is behind never loses text that arrived meanwhile", async () => {
  await db.notes.put({ ...note(10), body: "from the cloud" });
  expect(await saveNote("n", { title: "renamed", body: "old", base: "old", baseTitle: "t" })).toBe("from the cloud"); // only the title was edited
  expect(await bodies()).toEqual(["from the cloud"]);
  await saveNote("n", { title: "renamed", body: "old and typed", base: "old", baseTitle: "t" });
  expect(await bodies()).toEqual(["old and typed", "from the cloud"]);
  await db.notes.update("n", { title: "named elsewhere" });
  await saveNote("n", { title: "t", body: "old and typed!", base: "old and typed", baseTitle: "t" });
  expect((await db.notes.get("n"))!.title).toBe("named elsewhere");
  expect(await saveNote("n", { title: "named elsewhere", body: "old and typed!", base: "old and typed!", baseTitle: "named elsewhere" })).toBeNull();
});
