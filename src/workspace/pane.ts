/**
 * The pane a screen is drawn in. In split view two screens are up at once, so a screen asks its own pane for the
 * address instead of the browser: the address bar belongs to the pane in use. Outside a pane it is the plain address.
 */
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { focusedId, getState, hashOf, isEnabled, isQuiet, isSplit, pane as elementOf, replaceIn, subscribe } from "./workspaceStore";

export const PaneRouteContext = createContext<string | null>(null);

export interface Pane {
  id: string | null;
  /** This pane's address, like location.hash. */ hash: () => string;
  /** Changes the address in place, with no new Back step. */ replace: (hash: string) => void;
  /** A new address for this pane (not the other one's, and not a switch between tabs). */ listen: (f: () => void) => () => void;
}
const mine = (id: string | null) => !isEnabled() || !id || id === focusedId(getState());

export function usePane(): Pane {
  const id = useContext(PaneRouteContext);
  return useMemo(() => ({
    id,
    hash: () => hashOf(id),
    replace: (h) => replaceIn(id, h),
    listen: (f) => {
      const on = () => { if (!isQuiet() && mine(id)) f(); };
      addEventListener("hashchange", on);
      return () => removeEventListener("hashchange", on);
    },
  }), [id]);
}

/** False only for the pane that is on the screen but not in use. */
export function useInUse(): boolean {
  const id = useContext(PaneRouteContext);
  return useSyncExternalStore(subscribe, () => mine(id));
}

/** The addresses on the screen now: one, or two in split view. */
export function visibleRoutes(): string[] {
  const s = getState();
  return isSplit() ? [s.activeTabId, s.secondaryTabId].map((id) => hashOf(id)) : [location.hash];
}

/** Is there less room than `px` here? The window's width, or the pane's own in split view. */
export function useNarrow(px: number): boolean {
  const id = useContext(PaneRouteContext);
  const read = () => (id && isSplit() ? (elementOf(id)?.clientWidth || innerWidth / 2) : innerWidth) < px;
  const [narrow, setNarrow] = useState(read);
  useEffect(() => {
    const on = () => setNarrow(read());
    on();
    addEventListener("resize", on); addEventListener("havruta:panes", on);
    return () => { removeEventListener("resize", on); removeEventListener("havruta:panes", on); };
  }, [id, px]); // eslint-disable-line react-hooks/exhaustive-deps
  return narrow;
}
