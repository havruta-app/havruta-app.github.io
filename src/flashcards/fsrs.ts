/** One answer to a flashcard. */
export interface ReviewLog {
  id: string; cardId: string; deckId: string;
  /** 1 again · 2 hard · 3 good · 4 easy */
  rating: 1 | 2 | 3 | 4;
  at: number; elapsedDays: number; scheduledDays: number; state: "new" | "learning" | "review"; responseMs: number;
}
