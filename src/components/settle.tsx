/**
 * Shown once, whole. The cards of the home screen each read their own data, so drawn as they come they push each
 * other around. `Settle` keeps them laid out but unseen, with quiet placeholders on top, until every card has said it
 * is ready (`useHold`) and nothing has moved for a moment. It never waits longer than LIMIT.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const LIMIT = 2500;
const Holds = createContext<{ add(): () => void } | null>(null);

/** While `busy` is true, the surrounding `Settle` stays closed. Outside one it does nothing. */
export function useHold(busy: boolean) {
  const g = useContext(Holds);
  useLayoutEffect(() => (busy && g ? g.add() : undefined), [busy, g]);
}
/** For `<Suspense fallback={<Hold />}>`: waits for the code of a card, then for the card itself. */
export function Hold() { useHold(true); return null; }

let shownBefore = false; // coming back to the screen later: only wait for the data

export function Settle({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), held = useRef(0), look = useRef(() => {});
  const [gate] = useState(() => ({ add() { held.current++; look.current(); let on = true; return () => { if (on) { on = false; held.current--; look.current(); } }; } }));
  useEffect(() => {
    if (open) return;
    let id = 0;
    const show = () => { shownBefore = true; setOpen(true); };
    look.current = () => { clearTimeout(id); if (!held.current) id = window.setTimeout(() => { if (!held.current) show(); }, shownBefore ? 0 : 110); };
    const mo = new MutationObserver(() => look.current()), late = setTimeout(show, LIMIT);
    mo.observe(box.current!, { childList: true, subtree: true });
    look.current();
    return () => { look.current = () => {}; mo.disconnect(); clearTimeout(id); clearTimeout(late); };
  }, [open]);
  return (
    <div className="relative" aria-busy={!open || undefined} data-settled={open || undefined}>
      {!open && <div aria-hidden className="settle-wait dash-cols absolute inset-x-0 top-0">{[["h-72", "h-40"], ["h-60", "h-48"], ["h-52", "h-60"]].map((c, i) => <div key={i}>{c.map((h) => <div key={h} className={`${h} animate-pulse rounded-2xl bg-slate-100`} />)}</div>)}</div>}
      <div ref={box} className={`${className} ${open ? "" : "invisible min-h-dvh"}`}><Holds.Provider value={gate}>{children}</Holds.Provider></div>
    </div>
  );
}
