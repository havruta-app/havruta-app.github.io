import { addTombstone, db } from "../db/db";

/** Deletes a card here and, through the cloud, on the student's other devices. */
export const deleteCard = (id: string) => db.transaction("rw", [db.flashcards, db.kv], async () => { await db.flashcards.delete(id); await addTombstone("flashcards", id); });
