/** What the app shows now: the address, and the pane or two panes it is drawn in. Everything changes in one step. */
import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { segments } from "../components/hooks";
import { focusedId, getState, hashOf, isEnabled, isQuiet, isSplit, outside } from "./workspaceStore";

export interface PaneView { id: string; route: string[]; side: "primary" | "secondary" }
export interface View { route: string[]; panes: PaneView[]; split: boolean }

function read(): View {
  const s = getState(), route = segments(location.hash);
  if (!isSplit() || outside(location.hash)) return { route, split: false, panes: [{ id: outside(location.hash) ? "whole" : focusedId(s), route, side: "primary" }] };
  // Drawn in the order of the tabs, so swapping sides never moves (and reloads) a page.
  const panes = s.tabs.filter((t) => t.id === s.activeTabId || t.id === s.secondaryTabId)
    .map((t): PaneView => ({ id: t.id, route: segments(hashOf(t.id)), side: t.id === s.activeTabId ? "primary" : "secondary" }));
  return { route, split: true, panes };
}

type VTDoc = { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
/** Moving to another screen cross-fades (View Transitions, where supported); switching tabs and panes is immediate. */
export function useView(): View {
  const [view, setView] = useState(read);
  // Before the paint: a refresh into split view is announced while the app is still being drawn.
  useLayoutEffect(() => {
    let cur = segments(location.hash)[0];
    const h = () => {
      const next = read(), d = document as unknown as VTDoc;
      const fade = !isQuiet() && !(isEnabled() && next.split) && next.route[0] !== cur && d.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      cur = next.route[0];
      if (!fade) { setView(next); return; }
      // Moving again before the fade ends skips it, which the browser reports as an error: nothing to do about it.
      const v = d.startViewTransition!(() => flushSync(() => setView(read())));
      v.ready.catch(() => {}); v.finished.catch(() => {});
    };
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return view;
}
