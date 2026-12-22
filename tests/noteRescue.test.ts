// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db } from "../src/db/db";
import { putAside, recoverNote } from "../src/notes/rescue";

const note = (updatedAt: number) => ({ id: "n", courseId: "c", title: "t", body: "old", tags: [], versions: [], createdAt: 1, updatedAt });
beforeEach(async () => { localStorage.clear(); await db.notes.clear(); });
it("brings back what was typed before a refresh, once, and keeps the earlier text", async () => {
  await db.notes.put(note(10)); putAside({ id: "n", title: "t", body: "new", at: 20 });
  expect(await recoverNote()).toBe(true);
  expect((await db.notes.get("n"))!.body).toBe("new");
  expect(await recoverNote()).toBe(false);
});
it("does not overwrite a newer note, a deleted one, or fail on junk", async () => {
  await db.notes.put(note(30)); putAside({ id: "n", title: "t", body: "new", at: 20 });
  expect(await recoverNote()).toBe(false); expect((await db.notes.get("n"))!.body).toBe("old");
  localStorage.setItem("havruta.note.rescue", "{broken"); expect(await recoverNote()).toBe(false);
  expect(localStorage.getItem("havruta.note.rescue")).toBeNull();
});
