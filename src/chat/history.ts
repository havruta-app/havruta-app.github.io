/** Conversations, per place (a course, an assignment, a group…). Kept under "private.", so a backup seals them like grades. */
import { db, getKV, setKV } from "../db/db";
import type { ChatTurn } from "../llm/client";
import type { Jump } from "./sources";

export interface Cite { label: string; go?: Jump }
export interface StoredTurn extends ChatTurn { at: number; cites?: Cite[]; /** Found on the device, without AI. */ local?: boolean; stopped?: boolean }
export interface Conversation { id: string; title: string; at: number; turns: StoredTurn[] }

export const MAX_CHATS = 30, MAX_TURNS = 60;
const key = (scope: string) => `private.chats.${scope}`;
const old = (scope: string) => `ai.chat.${scope}`;

export const titleOf = (turns: StoredTurn[]) => (turns.find((x) => x.role === "user")?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
/** File contents never go to storage, only their names. */
const slim = (t: StoredTurn): StoredTurn => ({ ...t, attachments: t.attachments?.map((a) => ({ name: a.name, mime: a.mime, size: a.size })) });

export async function listChats(scope: string): Promise<Conversation[]> {
  const list = await getKV<Conversation[] | null>(key(scope), null);
  if (list) return list;
  // The single conversation an earlier version kept.
  const before = await getKV<{ turns: StoredTurn[] } | null>(old(scope), null);
  if (!before?.turns?.length) return [];
  const moved = [{ id: crypto.randomUUID(), title: titleOf(before.turns), at: before.turns[before.turns.length - 1].at ?? Date.now(), turns: before.turns.map(slim) }];
  await setKV(key(scope), moved);
  await db.kv.delete(old(scope));
  return moved;
}

export function upsertChat(list: Conversation[], c: Conversation): Conversation[] {
  return [{ ...c, turns: c.turns.slice(-MAX_TURNS).map(slim) }, ...list.filter((x) => x.id !== c.id)].sort((a, b) => b.at - a.at).slice(0, MAX_CHATS);
}
async function edit(scope: string, fn: (l: Conversation[]) => Conversation[]) {
  await listChats(scope); // moves an old conversation first
  await db.transaction("rw", db.kv, async () => { const row = await db.kv.get(key(scope)); await db.kv.put({ key: key(scope), value: fn((row?.value as Conversation[] | undefined) ?? []), updatedAt: Date.now() }); });
}
export const saveChat = (scope: string, c: Conversation) => edit(scope, (l) => upsertChat(l, { ...c, title: l.find((x) => x.id === c.id)?.title ?? c.title }));
export const renameChat = (scope: string, id: string, title: string) => edit(scope, (l) => l.map((x) => (x.id === id ? { ...x, title: title.trim().slice(0, 80) || x.title } : x)));
export const deleteChat = (scope: string, id: string) => edit(scope, (l) => l.filter((x) => x.id !== id));
export const clearChats = (scope: string) => edit(scope, () => []);
