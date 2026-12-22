/** What can be done with an answer: a note, a line on the formula sheet, flashcards, a quiz. */
import { db } from "../db/db";
import { streamChat } from "../llm/client";
import { studyPrompts } from "../study";
import { newCard, parseJsonArray, toCards, validCards, validQuiz, type ImportedCard, type QuizQ } from "../study/srs";
import type { Cite } from "./history";
import { inProse } from "./sources";

/** The answer as Markdown that stands on its own: [2] becomes a footnote with the source's name. */
export function toMarkdown(text: string, cites: Cite[] = [], sourcesTitle = "Sources"): string {
  const nums: number[] = [];
  inProse(text, (s) => { nums.push(...[...s.matchAll(/\[(\d{1,2})\](?!\()/g)].map((m) => Number(m[1]))); return s; });
  const used = [...new Set(nums)].filter((n) => cites[n - 1]).sort((a, b) => a - b);
  return used.length ? `${text.trim()}\n\n**${sourcesTitle}**\n${used.map((n) => `- [${n}] ${cites[n - 1].label}`).join("\n")}` : text.trim();
}
/** A title for a note: the first heading or bold line, else the question. */
export function noteTitle(text: string, question: string): string {
  const h = text.match(/^#{1,4}\s+(.+)$/m)?.[1] ?? question;
  return h.replace(/[*_`$#[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || question.slice(0, 80);
}
export async function saveNote(courseId: string, title: string, body: string, sheet = false): Promise<string> {
  const now = Date.now(), id = crypto.randomUUID();
  await db.notes.put({ id, courseId, title, body, tags: ["AI"], versions: [], createdAt: now, updatedAt: now, ...(sheet ? { pinToCheatSheet: true } : {}) });
  return id;
}

export type Make = "cards" | "quiz";
/** Turns one answer into cards or questions. A short request that carries only that answer. */
export async function make(kind: "cards", text: string, lang: string, signal?: AbortSignal): Promise<ImportedCard[]>;
export async function make(kind: "quiz", text: string, lang: string, signal?: AbortSignal): Promise<QuizQ[]>;
export async function make(kind: Make, text: string, lang: string, signal?: AbortSignal): Promise<ImportedCard[] | QuizQ[]> {
  let out = "";
  const system = kind === "cards" ? `${studyPrompts.cards(lang, 8)} A card may also be a cloze deletion: then "front" is a full sentence with the hidden part as {{c1::answer}} and "back" is a short remark.` : studyPrompts.quiz(lang, 5);
  await streamChat({ system, context: text, turns: [{ role: "user", text: kind === "cards" ? "Make the flashcards." : "Make the quiz." }], onText: (d) => { out += d; }, signal });
  const raw = parseJsonArray(out);
  return kind === "cards" ? toCards(validCards(raw)) : validQuiz(raw);
}
export async function saveCards(courseId: string, cards: ImportedCard[], source: string) {
  await db.flashcards.bulkPut(cards.map((c) => newCard({ courseId, front: c.front, back: c.back, source: c.source ?? source })));
}
