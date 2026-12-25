/** Is a live queue open while its screen is not shown? By itself, because the app frame asks and must stay small. */
import { useSyncExternalStore } from "react";

let open: string | null = null, shown = 0;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
export function setOpenQueue(courseId: string | null) { if (courseId !== open) { open = courseId; tell(); } }
/** The queue's own screen is visible. Returns "not any more". */
export function queueShown() { shown++; tell(); return () => { shown--; tell(); }; }
const away = () => (shown ? null : open);
export const useQueueAway = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, away);
