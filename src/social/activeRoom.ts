/**
 * The study room you're in, kept at the app level so leaving the group page doesn't hang up:
 * the call keeps going and its cameras float in a small window until you go back or leave.
 */
import { useSyncExternalStore } from "react";
import type { StudyRoom } from "./rtc";

export interface ActiveRoom { room: StudyRoom; groupId: string; groupName: string; /** saves the board and stops watching it */ stop?: () => void }
let current: ActiveRoom | null = null;
let floating = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const getActiveRoom = () => current;
export function setActiveRoom(a: ActiveRoom | null) { current = a; if (!a) floating = false; emit(); }
export async function leaveActiveRoom() { const a = current; a?.stop?.(); setActiveRoom(null); await a?.room.leave(); }
export const isFloating = () => floating;
export function setFloating(on: boolean) { floating = on; emit(); }

export const useActiveRoom = () => useSyncExternalStore(subscribe, getActiveRoom);
export const useFloating = () => useSyncExternalStore(subscribe, isFloating);
