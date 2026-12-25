/**
 * The controls of tabs and split view. With one tab there are only two small buttons in the header;
 * the tab bar appears with the second tab. Also the heading of each pane, the divider, and the keyboard and mouse shortcuts.
 */
import "./workspace.css";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";
import { toneVars } from "../components/ui/palette";
import { isTyping } from "../lib/keys";
import { useLooks } from "./look";
import { NEW_TAB, closeOtherTabs, closeTab, duplicateTab, onFull, openTab, pinTab, reopenTab, reorderTabs, setRatio, swapPanes, toggleSplitView } from "./actions";
import { fitPanes } from "./paneStyles";
import { MAX_RATIO, MAX_TABS, MIN_RATIO, clampRatio, closeSplit, focusedId, getState, isEnabled, outside, showTab, subscribe, type PaneName } from "./workspaceStore";

if (typeof document !== "undefined") fitPanes();

export const useWorkspace = () => useSyncExternalStore(subscribe, getState);
const iconBtn = "ws-btn", tiny = "ws-btn ws-tiny";

/** What Ctrl, Alt or the middle button on a link, and the Alt shortcuts, should do. Null: not ours. */
export function clickMeans(e: Pick<MouseEvent, "button" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): "tab" | "split" | null {
  if (e.button === 1) return "tab";
  if (e.button !== 0) return null;
  if (e.ctrlKey || e.metaKey) return "tab";
  return e.altKey && !e.shiftKey ? "split" : null;
}

function useShortcuts() {
  const { t } = useTranslation();
  useEffect(() => { onFull(() => toast(t("workspace.full", { count: MAX_TABS }))); }, [t]);
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]'), href = link?.getAttribute("href");
      const means = clickMeans(e);
      if (!means || !href?.startsWith("#/") || outside(href) || link?.target === "_blank" || !isEnabled()) return;
      e.preventDefault(); e.stopPropagation();
      // Like in a browser: a new tab opens behind this one, and Shift goes to it.
      openTab(href, means === "split" ? { inSplit: true } : { activate: e.shiftKey });
    };
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat || !isEnabled() || isTyping(e.target) || document.querySelector('[aria-modal="true"]')) return;
      const n = /^Digit([1-9])$/.exec(e.code)?.[1], s = getState();
      const act = n ? s.tabs[+n - 1] && (() => showTab(s.tabs[+n - 1].id))
        : e.shiftKey ? (e.code === "KeyT" ? reopenTab : null)
        : ({ KeyT: () => openTab(NEW_TAB), KeyW: () => closeTab(focusedId(getState())), Backslash: () => toggleSplitView() } as Record<string, () => void>)[e.code];
      if (act) { e.preventDefault(); act(); }
    };
    document.addEventListener("click", click, true); document.addEventListener("auxclick", click, true); window.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", click, true); document.removeEventListener("auxclick", click, true); window.removeEventListener("keydown", key); };
  }, []);
}

function Controls({ open }: { open: boolean }) {
  const { t } = useTranslation(), split = !!useWorkspace().secondaryTabId;
  const tip = (label: string, keys?: string) => ({ title: keys ? `${label} (${keys})` : label, "aria-label": label });
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      <button type="button" className={iconBtn} onClick={() => openTab(NEW_TAB)} {...tip(t("workspace.openNew"), "Alt+T")}><AppIcon n="plus" /></button>
      {open && split && <button type="button" className={iconBtn} onClick={swapPanes} {...tip(t("workspace.swap"))}><AppIcon n="swap" /></button>}
      <button type="button" className={iconBtn} aria-pressed={split} onClick={() => toggleSplitView()} {...tip(t(split ? "workspace.unsplit" : "workspace.split"), "Alt+\\")}><AppIcon n="split" /></button>
    </span>
  );
}

export default function WorkspaceTabBar({ part }: { part: "buttons" | "bar" }) {
  return part === "bar" ? <Bar /> : <Buttons />;
}
function Buttons() {
  useShortcuts();
  const s = useWorkspace();
  return s.tabs.length > 1 || s.secondaryTabId ? null : <Controls open={false} />;
}

function Bar() {
  const { t } = useTranslation(), s = useWorkspace(), look = useLooks(), now = focusedId(s);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const dragged = useRef(-1), strip = useRef<HTMLUListElement>(null);
  useEffect(() => { strip.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [now]);
  return (
    <div className="ws-tabs flex h-9 items-center gap-1 px-3" data-tabs>
      <ul ref={strip} aria-label={t("workspace.tabs")} className="flex min-w-0 items-center gap-1 overflow-x-auto">
        {s.tabs.map((tab, i) => {
          const l = look(tab.route), on = tab.id === now, up = on || tab.id === s.activeTabId || tab.id === s.secondaryTabId;
          return (
            <li key={tab.id} draggable data-on={on || undefined} data-up={up || undefined} className="ws-tab group" style={l.tone && toneVars(l.tone)}
              onDragStart={(e) => { dragged.current = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", l.title); }}
              onDragOver={(e) => { if (dragged.current < 0) return; e.preventDefault(); if (dragged.current !== i) { reorderTabs(dragged.current, i); dragged.current = i; } }}
              onDragEnd={() => { dragged.current = -1; }} onDrop={(e) => e.preventDefault()}
              onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(tab.id); } }}
              onContextMenu={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ id: tab.id, x: e.clientX || r.x, y: r.bottom + 4 }); }}>
              <button type="button" aria-current={on ? "page" : undefined} title={l.title} onClick={() => showTab(tab.id)} className="flex h-full min-w-0 flex-1 items-center gap-1.5 ps-2 text-start text-xs">
                {l.tone ? <span className="ws-dot" aria-hidden /> : <AppIcon n={l.icon} className="shrink-0" />}
                {tab.pinned ? <AppIcon n="pin" className="shrink-0" /> : null}<span className="truncate"><bdi>{l.title}</bdi></span>
                {s.secondaryTabId && up && <span className="sr-only">{t("workspace.onScreen")}</span>}
              </button>
              {tab.pinned ? <span className="w-2.5" /> : <button type="button" className={`${tiny} ws-x me-1`} onClick={() => closeTab(tab.id)} title={t("workspace.close")} aria-label={t("workspace.closeNamed", { name: l.title })}><AppIcon n="x" /></button>}
            </li>
          );
        })}
      </ul>
      <Controls open />
      {menu && <TabMenu at={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

function TabMenu({ at, onClose }: { at: { id: string; x: number; y: number }; onClose: () => void }) {
  const { t, i18n } = useTranslation(), s = useWorkspace(), box = useRef<HTMLDivElement>(null);
  const back = useRef(document.activeElement as HTMLElement | null);
  const tab = s.tabs.find((x) => x.id === at.id);
  useLayoutEffect(() => { box.current?.querySelector("button")?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    addEventListener("pointerdown", away, true); addEventListener("resize", onClose);
    return () => { removeEventListener("pointerdown", away, true); removeEventListener("resize", onClose); };
  }, [onClose]);
  if (!tab) return null;
  const items: [string, string, () => void][] = [
    ["split", "workspace.toSplit", () => toggleSplitView(at.id)],
    ["copy", "workspace.duplicate", () => duplicateTab(at.id)],
    ["pin", tab.pinned ? "workspace.unpin" : "workspace.pin", () => pinTab(at.id)],
    ["x", "workspace.close", () => closeTab(at.id)],
    ...(s.tabs.length > 1 ? [["minus", "workspace.closeOthers", () => closeOtherTabs(at.id)] as [string, string, () => void]] : []),
  ];
  const keys = (e: React.KeyboardEvent) => {
    const all = [...box.current!.querySelectorAll("button")], i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === "ArrowDown" ? (i + 1) % all.length : e.key === "ArrowUp" ? (i - 1 + all.length) % all.length : -1;
    if (to >= 0) { e.preventDefault(); all[to].focus(); }
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); onClose(); back.current?.focus(); }
  };
  const start = Math.max(8, Math.min(i18n.dir() === "rtl" ? innerWidth - at.x : at.x, innerWidth - 232));
  return (
    <div ref={box} role="menu" data-own-esc aria-label={t("workspace.menu")} onKeyDown={keys} className="fixed z-40 w-56 animate-pop rounded-2xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200" style={{ top: at.y, insetInlineStart: start }}>
      {items.map(([icon, label, run]) => (
        <button key={label} role="menuitem" type="button" onClick={() => { onClose(); run(); }} className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-3 text-start text-sm text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100"><AppIcon n={icon} /> {t(label)}</button>
      ))}
    </div>
  );
}

/** The thin heading of each pane in split view: what it shows, and ways out of the split. */
export function PaneHead({ id, side }: { id: string; side: PaneName }) {
  const { t } = useTranslation(), s = useWorkspace(), look = useLooks();
  const tab = s.tabs.find((x) => x.id === id), l = look(tab?.route ?? "#/");
  return (
    <div className="ws-head" style={l.tone && toneVars(l.tone)}>
      {l.tone ? <span className="ws-dot" aria-hidden /> : <AppIcon n={l.icon} className="shrink-0 text-slate-500" />}
      <span className="min-w-0 flex-1 truncate"><bdi>{l.title}</bdi></span>
      <button type="button" className={tiny} onClick={() => closeSplit(side)} title={t("workspace.expand")} aria-label={t("workspace.expand")}><AppIcon n="expand" /></button>
      <button type="button" className={tiny} onClick={() => closeSplit(side === "primary" ? "secondary" : "primary")} title={t("workspace.closePane")} aria-label={t("workspace.closePane")}><AppIcon n="x" /></button>
    </div>
  );
}

/** The share of the first pane for a pointer at `x`: measured from the right in Hebrew, from the left in English. */
export const ratioAt = (x: number, box: { left: number; right: number }, rtl: boolean) => clampRatio((rtl ? box.right - x : x - box.left) / (box.right - box.left));

const SIZES = [["pn-s", 640], ["pn-m", 768], ["pn-l", 1024], ["pn-x", 1280]] as const;

/** Also tells each pane which wide-screen styles it is too narrow for. */
export function Divider({ grid, ids, onSizes }: { grid: RefObject<HTMLDivElement | null>; ids: string; onSizes: (s: Record<string, string>) => void }) {
  useLayoutEffect(() => {
    const panes = [...grid.current!.querySelectorAll<HTMLElement>("[data-pane]")];
    let was = "";
    const measure = () => {
      const next = Object.fromEntries(panes.map((el) => [el.dataset.pane!, SIZES.filter(([, px]) => el.clientWidth < px).map(([c]) => c).join(" ")]));
      if (JSON.stringify(next) !== was) { was = JSON.stringify(next); onSizes(next); }
      dispatchEvent(new Event("havruta:panes"));
    };
    measure();
    const seen = new ResizeObserver(measure);
    panes.forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, [grid, ids, onSizes]);
  const { t, i18n } = useTranslation(), rtl = i18n.dir() === "rtl", { splitRatio } = useWorkspace();
  const paint = (r: number) => { grid.current?.style.setProperty("--a", `${r}fr`); grid.current?.style.setProperty("--b", `${1 - r}fr`); };
  const set = (r: number) => { paint(clampRatio(r)); setRatio(r); };
  const at = (x: number) => ratioAt(x, grid.current!.getBoundingClientRect(), rtl);
  const held = useRef(false);
  return (
    <div role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t("workspace.divider")} title={t("workspace.divider")} aria-valuenow={Math.round(splitRatio * 100)} aria-valuemin={MIN_RATIO * 100} aria-valuemax={MAX_RATIO * 100} className="ws-divider"
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); held.current = true; e.currentTarget.dataset.held = ""; }}
      onPointerMove={(e) => { if (held.current) paint(at(e.clientX)); }}
      onPointerUp={(e) => { if (!held.current) return; held.current = false; delete e.currentTarget.dataset.held; set(at(e.clientX)); }}
      onPointerCancel={(e) => { held.current = false; delete e.currentTarget.dataset.held; paint(splitRatio); }}
      onDoubleClick={() => set(0.5)}
      onKeyDown={(e) => {
        // The arrows move the divider the way they point.
        const step = e.key === "ArrowLeft" ? -0.02 : e.key === "ArrowRight" ? 0.02 : 0;
        if (step) { e.preventDefault(); set(splitRatio + (rtl ? -step : step)); }
        if (e.key === "Enter") { e.preventDefault(); set(0.5); }
      }} />
  );
}
