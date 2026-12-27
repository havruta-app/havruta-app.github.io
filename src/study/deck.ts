/** What the deck screen and the end of a session count. Pure, so it can be tested without a screen. */
import type { Card, Grade } from "./srs";

/** A card that waits three weeks between reviews counts as mastered. */
export const MASTERED_DAYS = 21;
const strength = (c: Pick<Card, "interval">) => Math.min(1, Math.max(0, c.interval) / MASTERED_DAYS);

/** 0–100: how far the deck is on the way there, card by card. A deck nobody answered yet is 0. */
export const mastery = (cards: Pick<Card, "interval">[]) => (cards.length ? Math.round((cards.reduce((a, c) => a + strength(c), 0) / cards.length) * 100) : 0);

/** One grade in a session. `up`: the card now waits longer than before (never in cram, which leaves the schedule alone). */
export interface Answer { id: string; grade: Grade; up: boolean }

export function sessionStats(answers: Answer[]) {
  const ids = new Set(answers.map((a) => a.id)), missed = new Set(answers.filter((a) => a.grade === "again").map((a) => a.id));
  const last = new Map(answers.map((a) => [a.id, a]));
  const knew = answers.filter((a) => a.grade !== "again").length;
  return {
    tries: answers.length, cards: ids.size, accuracy: answers.length ? Math.round((knew / answers.length) * 100) : 0,
    firstTry: ids.size - missed.size, stronger: [...last.values()].filter((a) => a.up).length, missed: [...missed],
  };
}

/** "Heap: a tree where…", "BFS - …", "x :: y" or a heading with text under it, as a question and its answer. */
export function splitTerm(text: string): { front: string; back: string } | null {
  const s = text.trim(), h = s.match(/^#{1,4}\s+([^\n]+)\n+([\s\S]+)$/);
  if (h) return { front: h[1].trim(), back: h[2].trim() };
  const m = s.match(/^((?:\$[^$\n]+\$|[^\n:$]){2,60}?)\s*(?:::|:(?=\s)|\s[-–—](?=\s))\s*([\s\S]+)$/);
  return m && m[1].split(/\s+/).length <= 7 ? { front: m[1].replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim(), back: m[2].trim() } : null;
}
