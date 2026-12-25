/**
 * Entering a group's live room: one room at a time, and the whiteboard picks up where it was left.
 * The board is kept on the devices of the people who were in it; merging is safe in any order
 * (see canvas.ts), so everyone ends up with the same drawing.
 */
import { cleanCard, getProfile } from "../profile";
import { db, getKV, setKV, type Group } from "../db/db";
import { identity } from "./nostr";
import { getActiveRoom, leaveActiveRoom, setActiveRoom } from "./activeRoom";
import { mergeCanvas, type Canvas, type Snapshot } from "./canvas";
import { StudyRoom, nostrTransport } from "./rtc";
import { boardKey } from "./boardKey";
import { shareBoard, watchBoard } from "./boardKeep";
import { keepTalk } from "./roomTalk";
import { deviceKey } from "./presence";
import { watchMembers } from "./groupSync";

const SAVE_MS = 1500, SHARE_MS = 45_000, QUICK_MS = 5_000;
export const toSaved = (b: Canvas): Snapshot => ({ els: Object.values(b.els), clearedAt: b.clearedAt, dead: Object.entries(b.dead) });

/** Load the kept board into the room and keep saving it. Returns a function that saves once more and stops. */
export async function keepBoard(room: Pick<StudyRoom, "board" | "subscribeBoard">, groupId: string): Promise<() => void> {
  const saved = await getKV<Snapshot | null>(boardKey(groupId), null);
  if (saved) room.board = mergeCanvas(room.board, saved);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => { clearTimeout(timer); timer = undefined; void setKV(boardKey(groupId), toSaved(room.board)); };
  const off = room.subscribeBoard(() => { timer ??= setTimeout(save, SAVE_MS); });
  return () => { off(); if (timer) save(); };
}

export async function joinRoom(group: Group, name: string): Promise<StudyRoom> {
  if (getActiveRoom()) await leaveActiveRoom();
  const room = new StudyRoom(await nostrTransport(group), name);
  const profile = await getProfile();
  if (profile.share) room.card = cleanCard(profile) ?? undefined;
  room.device = await deviceKey(group.id);
  const pk = await identity().then((i) => i.pk, () => "");
  if (pk) {
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${group.id}:${pk}`));
    room.authorKey = [...new Uint8Array(h).slice(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  const stopSaving = await keepBoard(room, group.id), stopTalk = await keepTalk(room, group);
  // What others drew while I was away, and a copy of what I leave behind (also every few minutes, for a tab that is just closed).
  // While nobody is reached live, copies go out soon and are read as they come, so a drawing still gets across.
  let changed = false, quick: ReturnType<typeof setTimeout> | undefined, theirs = false, stopWatch: (() => void) | undefined, stopped = false;
  const sent = new Map<number, string>(), there = new Set<string>();
  const leaveCopy = () => { clearTimeout(quick); quick = undefined; if (!changed) return; changed = false; void db.groups.get(group.id).then((g) => g && shareBoard(g, room.board, sent)).catch(() => {}); };
  const reached = () => room.view().some((p) => p.status === "connected" || p.status === "relay");
  const offShare = room.subscribeBoard(() => { if (theirs) return; changed = true; if (!reached()) quick ??= setTimeout(leaveCopy, QUICK_MS); });
  void db.groups.get(group.id).then((g) => watchBoard(g ?? group, (c) => {
    if (stopped) return;
    for (const e of c.els ?? []) there.add((e as { id: string }).id);
    room.board = mergeCanvas(room.board, c);
    theirs = true; room.refreshBoard(); theirs = false;
  }, () => { if (Object.values(room.board.els).some((e) => e.kind !== "image" && !there.has(e.id))) changed = true; })) // what I kept and nobody has yet goes out too
    .then((f) => { if (stopped) f(); else stopWatch = f; }).catch(() => {});
  const stopMembers = watchMembers(group.id);
  const every = setInterval(leaveCopy, SHARE_MS), onHide = () => { if (document.hidden) leaveCopy(); };
  document.addEventListener("visibilitychange", onHide);
  const stop = () => { stopped = true; stopWatch?.(); clearInterval(every); document.removeEventListener("visibilitychange", onHide); offShare(); stopSaving(); stopTalk(); stopMembers(); leaveCopy(); };
  await room.start();
  setActiveRoom({ room, groupId: group.id, groupName: group.name, stop });
  return room;
}
