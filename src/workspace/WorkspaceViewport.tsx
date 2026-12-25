/** The screen, or two screens side by side with a divider to drag. Only what is on the screen is mounted. */
import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PaneRouteContext } from "./pane";
import type { PaneView, View } from "./useView";
import { focusPane, getState } from "./workspaceStore";

const PaneHead = lazy(() => import("./WorkspaceTabBar").then((m) => ({ default: m.PaneHead })));
const Divider = lazy(() => import("./WorkspaceTabBar").then((m) => ({ default: m.Divider })));

export function WorkspaceViewport({ view: { split, panes }, children }: { view: View; children: (p: PaneView) => ReactNode }) {
  const grid = useRef<HTMLDivElement>(null);
  /** Which wide-screen styles each pane is too narrow for (paneStyles.ts). */
  const [sizes, setSizes] = useState<Record<string, string>>({});
  useEffect(() => { if (!split) { setSizes({}); dispatchEvent(new Event("havruta:panes")); } }, [split]);
  const { splitRatio, focusedPane } = getState();
  return (
    <div ref={grid} className={split ? "ws-grid" : undefined} style={split ? ({ "--a": `${splitRatio}fr`, "--b": `${1 - splitRatio}fr` } as CSSProperties) : undefined}>
      {panes.map((p) => {
        const use = () => { if (split) focusPane(p.id); };
        return (
          <PaneRouteContext key={p.id} value={p.id}>
            <section data-pane={p.id} {...(split && { "data-side": p.side, "data-split-pane": true, "data-pane-in-use": p.side === focusedPane || undefined })} className={sizes[p.id]}
              onPointerDownCapture={use} onKeyDownCapture={(e) => e.altKey || use()}>
              {split && <Suspense fallback={<div className="h-8" />}><PaneHead id={p.id} side={p.side} /></Suspense>}
              <div className={split ? "ws-page" : undefined}>{children(p)}</div>
            </section>
          </PaneRouteContext>
        );
      })}
      {split && <Suspense fallback={null}><Divider grid={grid} ids={panes.map((p) => p.id).join()} onSizes={setSizes} /></Suspense>}
    </div>
  );
}
