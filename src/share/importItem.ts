/** Save a shared cheat sheet, deck or quiz into one of my courses. Personal review history starts fresh. */
import { db } from "../db/db";
import { newCard, toCards } from "../study/srs";
import { saveQuiz } from "../study/quizzes";
import type { SharedItem } from "./payload";

export async function importShared(item: SharedItem, courseId: string, now = Date.now()): Promise<{ tab: "notes" | "study"; count: number }> {
  if (item.t === "deck") {
    const cards = toCards(item.cards.map((c) => ({ front: c.f, back: c.b, source: c.src }))).filter((c) => c.front);
    await db.flashcards.bulkPut(cards.map((c) => newCard({ courseId, front: c.front, back: c.back, source: c.source }, now)));
    return { tab: "study", count: cards.length };
  }
  if (item.t === "quiz") {
    await saveQuiz(courseId, { title: item.title || item.course || "Quiz", qs: item.qs });
    return { tab: "study", count: item.qs.length };
  }
  if (item.t !== "cheatsheet") throw new Error("NOT_IMPORTABLE"); // opened in its own viewer, not saved to a course
  const notes = item.groups.flatMap((g) => g.notes.map((n, i) => ({
    id: crypto.randomUUID(), courseId, title: n.title || `${item.title} ${i + 1}`.trim(), body: n.body, tags: [], unit: g.unit || undefined,
    pinToCheatSheet: true, versions: [], createdAt: now, updatedAt: now,
  })));
  await db.notes.bulkPut(notes);
  return { tab: "notes", count: notes.length };
}
