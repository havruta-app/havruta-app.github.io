/** Dragging things between folders and notebooks. One thing at a time, also from one half of a split screen to the other. */
import { useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { canDrop, Linked, moveThing, type Thing } from "../../notes/books";
import { moveFolder } from "../../notes/tree";
import { toast } from "../fx";

let held: Thing | null = null; const subs = new Set<() => void>();
const hold = (x: Thing | null) => { held = x; subs.forEach((f) => f()); };
export const useHeld = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => held);

/** Moves it, says so, and offers the way back. */
export function useMove() {
  const { t } = useTranslation();
  return async (x: Thing, book: string, folder: string, name: string) => {
    try {
      const at = await moveThing(x, book, folder); if (at === null) return false;
      const back = async () => { if (x.kind === "folder") await moveFolder(book, at, x.path, x.book); else await moveThing({ ...x, book, folder }, x.book, x.folder); };
      toast(t("notes.moved", { name }), 7000, { label: t("dnd.undo"), run: () => void back().catch(() => {}) }); return true;
    } catch (e) { toast(t(e instanceof Linked ? "books.linked" : (e as Error).message === "DEEP" ? "books.deep" : "books.failed"), 6000); return false; }
  };
}
export const drag = (x: Thing, name: string) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => { e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", name); setTimeout(() => hold(x)); }, // after the browser took its picture of the row
  onDragEnd: () => hold(null),
});
/** Places to drop on: a folder, the top of the notebook, another notebook. `onFiles`: files from the computer. */
export function useDrop(o: { nameOf: (book: string) => string; onFiles?: (files: File[], book: string, folder: string) => void; onHover?: (key: string) => void }) {
  const [over, setOver] = useState(""), wait = useRef<{ key: string; id: number }>({ key: "", id: 0 }), move = useMove();
  const leave = () => { clearTimeout(wait.current.id); wait.current.key = ""; setOver(""); };
  const target = (book: string, folder: string) => {
    const key = `${book}\n${folder}`, fits = (e: DragEvent) => (held ? canDrop(held, book, folder) : !!o.onFiles && e.dataTransfer.types.includes("Files"));
    return {
      "data-over": over === key || undefined,
      onDragOver: (e: DragEvent) => { e.stopPropagation(); const files = !held && e.dataTransfer.types.includes("Files"); if (files) e.preventDefault(); if (!fits(e)) { if (over) leave(); return; } e.preventDefault(); e.dataTransfer.dropEffect = held ? "move" : "copy"; if (over !== key) setOver(key); if (wait.current.key !== key) { clearTimeout(wait.current.id); wait.current = { key, id: window.setTimeout(() => o.onHover?.(key), 650) }; } },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) leave(); },
      onDrop: (e: DragEvent) => { if (!fits(e)) return; e.preventDefault(); e.stopPropagation(); leave(); const x = held; hold(null); if (x) void move(x, book, folder, folder ? folder.split("/").pop()! : o.nameOf(book)); else if (e.dataTransfer.files.length) o.onFiles?.([...e.dataTransfer.files], book, folder); },
    };
  };
  return { target, over };
}
