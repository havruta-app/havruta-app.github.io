/** Everything the tab bar, the shortcuts and quick search do with tabs. Loaded with them, not with the first screen. */
import {
  KEEP_CLOSED, MAX_TABS, apply, clampRatio, cleanRoute, closeSplit, focusedId, fresh, getState, here, makeTab, outside, put, setTab, show, tabOf, type WorkspaceState,
  isEnabled,
} from "./workspaceStore";

export const NEW_TAB = "#/new";

// ---------- pure steps (tests/workspace.test.ts) ----------

export interface OpenOptions { activate?: boolean; inSplit?: boolean; duplicate?: boolean }
/** `null`: there is no room for another tab. */
export function open(s: WorkspaceState, route: string, { activate = true, inSplit = false, duplicate = false }: OpenOptions = {}): WorkspaceState | null {
  route = cleanRoute(route);
  let tab = duplicate ? undefined : s.tabs.find((t) => t.route === route && !(inSplit && t.id === s.activeTabId));
  if (!tab) {
    if (s.tabs.length >= MAX_TABS) return null;
    tab = makeTab(route);
    const at = s.tabs.findIndex((t) => t.id === focusedId(s)) + 1;
    s = { ...s, tabs: [...s.tabs.slice(0, at), tab, ...s.tabs.slice(at)] };
  }
  if (inSplit) return { ...s, secondaryTabId: tab.id, focusedPane: "secondary" };
  return activate ? show(s, tab.id) : s;
}

export function close(s: WorkspaceState, id: string): WorkspaceState {
  const at = s.tabs.findIndex((t) => t.id === id);
  if (at < 0) return s;
  const closed = s.tabs[at].route === NEW_TAB ? s.closed : [s.tabs[at].route, ...s.closed].slice(0, KEEP_CLOSED);
  if (s.tabs.length === 1) return { ...fresh(), splitRatio: s.splitRatio, closed };
  const next = { ...s, closed, tabs: s.tabs.filter((t) => t.id !== id) };
  if (id === s.secondaryTabId) return { ...next, secondaryTabId: null, focusedPane: "primary" };
  if (id !== s.activeTabId) return next;
  if (s.secondaryTabId) return { ...next, activeTabId: s.secondaryTabId, secondaryTabId: null, focusedPane: "primary" };
  return { ...next, activeTabId: next.tabs[Math.min(at, next.tabs.length - 1)].id };
}

export function closeOthers(s: WorkspaceState, id: string): WorkspaceState {
  const keep = s.tabs.filter((t) => t.id === id || t.pinned), gone = s.tabs.filter((t) => !keep.includes(t) && t.route !== NEW_TAB);
  if (!tabOf(s, id)) return s;
  return { ...s, tabs: keep, activeTabId: id, secondaryTabId: null, focusedPane: "primary", closed: [...gone.map((t) => t.route).reverse(), ...s.closed].slice(0, KEEP_CLOSED) };
}

export const swap = (s: WorkspaceState): WorkspaceState => (!s.secondaryTabId ? s : { ...s, activeTabId: s.secondaryTabId, secondaryTabId: s.activeTabId, focusedPane: s.focusedPane === "primary" ? "secondary" : "primary" });

export function reorder(s: WorkspaceState, from: number, to: number): WorkspaceState {
  if (from === to || !s.tabs[from] || !s.tabs[to]) return s;
  const tabs = [...s.tabs];
  tabs.splice(to, 0, ...tabs.splice(from, 1));
  return { ...s, tabs };
}

// ---------- on the live state ----------

let full: () => void = () => {};
/** Called when there is no room for another tab. */
export const onFull = (f: () => void) => { full = f; };
const go = (next: WorkspaceState | null) => (next ? apply(next) : full());

export const openTab = (route: string, o?: OpenOptions) => { if (!outside(route)) go(open(getState(), route, o)); };
/** The tab in use may have moved a moment ago, before the store heard of it: what is remembered is where it really is. */
const upToDate = () => { const s = getState(), id = focusedId(s); return outside(location.hash) || tabOf(s, id)?.route === here() ? s : setTab(s, id, { route: here() }); };
export const closeTab = (id: string) => apply(close(upToDate(), id), false);
export const closeOtherTabs = (id: string) => apply(closeOthers(upToDate(), id), false);
/** Next to what is on the screen now, where there is room for two; on a phone, in its place. */
export const openBeside = (route: string) => { if (isEnabled()) openTab(route, { inSplit: true }); else location.hash = route; };
export const swapPanes = () => apply(swap(getState()));
export const reorderTabs = (from: number, to: number) => put(reorder(getState(), from, to));
export const duplicateTab = (id: string) => { const t = tabOf(getState(), id); if (t) openTab(id === focusedId(getState()) ? here() : t.route, { duplicate: true }); };
export const pinTab = (id: string) => { const t = tabOf(getState(), id); if (t) put(setTab(getState(), id, { pinned: !t.pinned })); };
export const setRatio = (r: number) => put({ ...getState(), splitRatio: clampRatio(r) });
export const navigateFocusedPane = (route: string) => { location.hash = route; };
export function reopenTab() {
  const [route, ...rest] = getState().closed;
  if (route && getState().tabs.length < MAX_TABS) put({ ...getState(), closed: rest });
  if (route) openTab(route, { duplicate: true });
}
/** Splits with an address, an open tab, or a page of shortcuts. Splitting again goes back to one pane. */
export function toggleSplitView(target?: string) {
  if (!target && getState().secondaryTabId) { closeSplit(); return; }
  const tab = target && tabOf(getState(), target);
  if (!tab) { openTab(target ?? NEW_TAB, { inSplit: true }); return; }
  if (getState().tabs.length === 1) { duplicateInSplit(tab.route); return; }
  // The tab already on the main side moves over, and its neighbour takes its place.
  const main = tab.id === getState().activeTabId ? getState().secondaryTabId ?? getState().tabs[(getState().tabs.indexOf(tab) + 1) % getState().tabs.length].id : getState().activeTabId;
  apply({ ...getState(), activeTabId: main, secondaryTabId: tab.id, focusedPane: "secondary" });
}
const duplicateInSplit = (route: string) => openTab(route, { inSplit: true, duplicate: true });

