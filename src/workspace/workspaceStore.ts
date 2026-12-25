/**
 * Tabs and split view inside the app (computers and tablets from 1024px).
 * The address bar always shows the pane in use, so Back, refresh and links work as before. Each browser history
 * entry remembers its tab. Kept for this browser tab only (sessionStorage), with addresses but no course or group names.
 */
import { isDemo } from "../demo/mode";
import { setScroll } from "../scroll";

export interface WorkspaceTab {
  id: string; route: string; pinned?: boolean; createdAt: number; lastActiveAt: number;
  /** The history entry whose scroll position belongs to this tab (scroll.ts). */ y?: string;
}
export type PaneName = "primary" | "secondary";
export interface WorkspaceState {
  tabs: WorkspaceTab[];
  activeTabId: string;
  secondaryTabId: string | null;
  focusedPane: PaneName;
  splitRatio: number;
  /** Addresses of the last closed tabs, newest first. */ closed: string[];
}

export const MAX_TABS = 10, KEEP_CLOSED = 5, MIN_RATIO = 0.28, MAX_RATIO = 0.72;
export const STORE_KEY = "havruta_workspace_v1";

// ---------- pure steps (more in actions.ts) ----------

export const clampRatio = (r: number) => (Number.isFinite(r) ? Math.min(MAX_RATIO, Math.max(MIN_RATIO, r)) : 0.5);
/** "#", "" and "#/" are all the home screen. */
export const cleanRoute = (h: string) => (/^#?\/?$/.test(h) ? "#/" : h);
/** Screens that take the whole window and never become a tab: shared items, invitations, the landing page, pairing. */
export const outside = (h: string) => /^#(\/(s|about|join)([/?]|$)|pair=|(?!\/).)/.test(h);

let serial = 0;
export function makeTab(route: string, now = Date.now()): WorkspaceTab {
  const id = `t${now.toString(36)}${(serial++).toString(36)}`;
  return { id, route: cleanRoute(route), createdAt: now, lastActiveAt: now, y: id };
}
export function fresh(route = "#/"): WorkspaceState {
  const t = makeTab(route);
  return { tabs: [t], activeTabId: t.id, secondaryTabId: null, focusedPane: "primary", splitRatio: 0.5, closed: [] };
}
export const focusedId = (s: WorkspaceState) => (s.focusedPane === "secondary" && s.secondaryTabId ? s.secondaryTabId : s.activeTabId);
export const tabOf = (s: WorkspaceState, id: string | null) => s.tabs.find((t) => t.id === id);

/** Shows a tab: where it already is, or in the pane in use. */
export function show(s: WorkspaceState, id: string, now = Date.now()): WorkspaceState {
  if (!tabOf(s, id)) return s;
  const tabs = s.tabs.map((t) => (t.id === id ? { ...t, lastActiveAt: now } : t));
  if (id === s.activeTabId) return { ...s, tabs, focusedPane: "primary" };
  if (id === s.secondaryTabId) return { ...s, tabs, focusedPane: "secondary" };
  return s.focusedPane === "secondary" && s.secondaryTabId ? { ...s, tabs, secondaryTabId: id } : { ...s, tabs, activeTabId: id, focusedPane: "primary" };
}

export function closeSplitIn(s: WorkspaceState, keep: PaneName = "primary"): WorkspaceState {
  if (!s.secondaryTabId) return s;
  return { ...s, activeTabId: keep === "secondary" ? s.secondaryTabId : s.activeTabId, secondaryTabId: null, focusedPane: "primary" };
}

/** What was saved, checked: anything broken gives null, and the app starts with one tab. */
export function parse(raw: string | null): WorkspaceState | null {
  try {
    const s = JSON.parse(raw ?? "null") as WorkspaceState | null;
    if (!s || !Array.isArray(s.tabs)) return null;
    const tabs = s.tabs.filter((t) => t && typeof t.id === "string" && typeof t.route === "string" && t.route.startsWith("#/") && !outside(t.route)).slice(0, MAX_TABS)
      .map((t) => ({ id: t.id, route: t.route, createdAt: +t.createdAt || 0, lastActiveAt: +t.lastActiveAt || 0, ...(t.pinned ? { pinned: true } : {}), ...(typeof t.y === "string" ? { y: t.y } : {}) }));
    const has = (id: unknown) => tabs.some((t) => t.id === id);
    if (!tabs.length || !has(s.activeTabId) || new Set(tabs.map((t) => t.id)).size !== tabs.length) return null;
    const second = s.secondaryTabId !== s.activeTabId && has(s.secondaryTabId) ? s.secondaryTabId : null;
    return { tabs, activeTabId: s.activeTabId, secondaryTabId: second, focusedPane: second && s.focusedPane === "secondary" ? "secondary" : "primary", splitRatio: clampRatio(+s.splitRatio), closed: (Array.isArray(s.closed) ? s.closed : []).filter((x) => typeof x === "string" && x.startsWith("#/")).slice(0, KEEP_CLOSED) };
  } catch { return null; }
}

// ---------- the live state ----------

const inBrowser = typeof window !== "undefined";
const key = () => STORE_KEY + (isDemo() ? "_demo" : "");
let state: WorkspaceState = (inBrowser && parse(sessionStorage.getItem(key()))) || fresh(inBrowser && !outside(location.hash) ? location.hash : "#/");
let enabled = false;
const subs = new Set<() => void>();
export const getState = () => state;
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const isEnabled = () => enabled;
export const isSplit = () => enabled && !!state.secondaryTabId;
/** Moving between tabs and panes also tells the address listeners, but it is not a visit to a new place. */
let quiet = false;
export const isQuiet = () => quiet;
const announce = () => { quiet = true; try { window.dispatchEvent(new HashChangeEvent("hashchange")); } finally { quiet = false; } };

export function put(next: WorkspaceState) {
  if (next === state) return;
  state = next;
  try { sessionStorage.setItem(key(), JSON.stringify(state)); } catch { /* only for now */ }
  subs.forEach((f) => f());
}
type Entry = { tab?: string; y?: string } | null;
const entry = () => history.state as Entry;
export const here = () => cleanRoute(location.hash);
export const setTab = (s: WorkspaceState, id: string, p: Partial<WorkspaceTab>): WorkspaceState => ({ ...s, tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...p } : t)) });

/** Off on phones, before unlocking and on whole-window screens: then only the address counts. */
export function setEnabled(on: boolean) {
  if (on === enabled) return;
  enabled = on;
  // Back from a whole-window screen can land on an entry of another tab.
  const id = entry()?.tab;
  if (on && id && id !== focusedId(state)) state = show(state, id);
  if (on && !outside(location.hash)) stamp();
  subs.forEach((f) => f());
  announce();
}
/** The address on the screen belongs to the tab in use. */
function stamp() {
  const id = focusedId(state), t = tabOf(state, id);
  if (t && t.route !== here()) put(setTab(state, id, { route: here(), lastActiveAt: Date.now() }));
  if (entry()?.tab !== id) try { history.replaceState({ ...entry(), tab: id }, ""); } catch { /* too many changes in a row (Safari) */ }
}

/** Applies a change and brings the address bar along. `push`: Back returns to where the person was. */
export function apply(next: WorkspaceState, push = true) {
  if (next === state) return;
  const was = focusedId(state), split = state.secondaryTabId;
  // Leaving a tab: remember its exact address and place on the page.
  if (tabOf(next, was) && !outside(location.hash)) next = setTab(next, was, { route: here(), y: entry()?.y });
  const id = focusedId(next), tab = tabOf(next, id)!;
  put(next);
  if (id !== was || tab.route !== here()) {
    const stay = split && next.secondaryTabId && (id === split || id === next.activeTabId) && !!pane(id);
    if (stay && tab.y) setScroll(tab.y, pane(id)!.scrollTop); // it is on the screen already: stays where it is
    const data = { tab: id, ...(tab.y ? { y: tab.y } : {}) };
    try { if (push && !stay) history.pushState(data, "", tab.route); else history.replaceState(data, "", tab.route); } catch { location.hash = tab.route; }
  }
  announce();
}
export const pane = (id: string) => document.querySelector<HTMLElement>(`[data-pane="${id}"]`);

export const showTab = (id: string) => { if (id !== focusedId(state)) apply(show(state, id)); };
export const closeSplit = (keep: PaneName = "primary") => apply(closeSplitIn(state, keep), false);
export const focusPane = (id: string) => { if (id !== focusedId(state) && (id === state.activeTabId || id === state.secondaryTabId)) apply(show(state, id)); };
/** An address changed by the page itself (a tab inside a course, a closed dialog), in whichever pane it is. */
export function replaceIn(id: string | null, hash: string) {
  if (!enabled || !id || id === focusedId(state)) history.replaceState(history.state, "", hash);
  if (enabled && id && tabOf(state, id)) put(setTab(state, id, { route: cleanRoute(hash) }));
}
export const hashOf = (id: string | null) => (enabled && id && id !== focusedId(state) ? tabOf(state, id)?.route ?? location.hash : location.hash);

if (inBrowser) {
  // Back or Forward into another tab. Two tabs can show the same address, and then only this event comes.
  let last = here();
  addEventListener("popstate", () => {
    if (!enabled || outside(location.hash)) return;
    const id = entry()?.tab;
    if (!id || id === focusedId(state) || !tabOf(state, id)) return;
    put(setTab(show(setTab(state, focusedId(state), { route: last }), id), id, { route: here() }));
    if (here() === last) announce();
  });
  addEventListener("hashchange", () => {
    if (enabled && !quiet && !outside(location.hash)) stamp();
    last = here();
  });
}
