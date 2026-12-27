import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { mastery, sessionStats } from "../src/study/deck";
import { isDue, newCard } from "../src/study/srs";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";
import { db } from "../src/db/db";
import { demoCards } from "../src/demo/cards";

describe("mastery", () => {
  it("is 0 for nothing and for new cards, 100 at three weeks and beyond", () => {
    expect(mastery([])).toBe(0); expect(mastery([{ interval: 0 }])).toBe(0);
    expect(mastery([{ interval: 21 }, { interval: 200 }])).toBe(100); expect(mastery([{ interval: 0 }, { interval: 21 }])).toBe(50);
  });
});
describe("a session's summary", () => {
  it("counts tries, cards, the ones forgotten once, and what now waits longer", () => {
    const s = sessionStats([{ id: "a", grade: "good", up: true }, { id: "b", grade: "again", up: false }, { id: "c", grade: "hard", up: false }, { id: "b", grade: "good", up: true }]);
    expect(s).toEqual({ tries: 4, cards: 3, accuracy: 75, firstTry: 2, stronger: 2, missed: ["b"] });
    expect(sessionStats([]).accuracy).toBe(0);
  });
});
describe("cards", () => {
  beforeEach(async () => { for (const t of db.tables) await t.clear(); });
  it("the note a card came from travels in the backup", async () => {
    const c = newCard({ courseId: "c", front: "f", back: "b", sourceNoteId: "n1", tags: ["x"] });
    await db.flashcards.put(c); const s = JSON.parse(JSON.stringify(await exportSnapshot())); await db.flashcards.clear(); await importSnapshot(s);
    expect(await db.flashcards.get(c.id)).toMatchObject({ sourceNoteId: "n1", tags: ["x"] });
  });
  it("the demo has decks in different states, in both languages", async () => {
    for (const he of [true, false]) {
      await db.flashcards.clear(); await demoCards(he, (n) => `c${n}`);
      const all = await db.flashcards.toArray(), first = all.filter((c) => c.courseId === "c1");
      expect(all.length).toBeGreaterThanOrEqual(15); expect(first.some((c) => isDue(c))).toBe(true); expect(first.some((c) => !isDue(c))).toBe(true);
      expect(mastery(first)).toBeGreaterThan(5); expect(mastery(first)).toBeLessThan(100);
      expect((await db.reviewLogs.toArray()).every((l) => l.at < Date.now())).toBe(true); expect(all.every((c) => c.tags?.length)).toBe(true);
      expect(all.every((c) => !/[\n\u0007-\u000d](abla|heta|imes)/.test(c.front + c.back))).toBe(true);
    }
  });
});
