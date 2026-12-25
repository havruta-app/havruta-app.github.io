/** Things that may run in one pane only, such as a live study room. */
import { useContext, useEffect, useSyncExternalStore } from "react";
import { PaneRouteContext } from "./pane";
import { focusPane } from "./workspaceStore";

const owners = new Map<string, string>(), watchers = new Set<() => void>();
const tell = () => watchers.forEach((f) => f());
const watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
/** One pane at a time may hold `key` (a live study room). Returns the other pane's id while it does. */
export function useClaim(key: string): { takenBy: string | null; goThere: () => void } {
  const id = useContext(PaneRouteContext) ?? "";
  const owner = useSyncExternalStore(watch, () => owners.get(key) ?? null);
  useEffect(() => {
    if (!owners.has(key)) { owners.set(key, id); tell(); }
  }, [key, id, owner]);
  useEffect(() => () => { if (owners.get(key) === id) { owners.delete(key); tell(); } }, [key, id]);
  const takenBy = owner !== null && owner !== id ? owner : null;
  return { takenBy, goThere: () => { if (takenBy) focusPane(takenBy); } };
}
