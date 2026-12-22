/**
 * Where a page was scrolled to. A new page opens at its top; Back, Forward and a refresh return to the same place.
 * Pages load their data after they appear, so returning waits until the page is long enough, and stops the moment the person scrolls.
 */
const STORE = "havruta.scroll", KEEP = 60;

export function rememberScroll() {
  if (!("scrollRestoration" in history)) return;
  history.scrollRestoration = "manual";
  let pos: Record<string, number> = {};
  try { pos = JSON.parse(sessionStorage.getItem(STORE) ?? "{}") as Record<string, number>; } catch { /* start clean */ }
  const page = () => location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean).join("/");
  const mine = () => (history.state as { y?: string } | null)?.y;
  const mark = () => { const y = Math.random().toString(36).slice(2, 10); try { history.replaceState({ ...(history.state as object | null), y }, ""); } catch { /* too many changes in a row (Safari) */ } return y; };
  let at = mine() ?? mark(), was = page(), waiting = 0;

  /** The page now on the screen (App writes it after drawing, once unlocked), or the landing page, which says so itself. */
  const drawn = () => document.documentElement.dataset.page === page() || document.documentElement.dataset.landing === "1";
  let held = false; // positions the page was pushed to while loading are not where the person was
  const stop = () => { clearInterval(waiting); waiting = 0; };
  for (const e of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(e, () => { if (waiting && !drawn()) return; stop(); held = false; }, { passive: true, capture: true });
  const back = (y: number) => {
    stop();
    if (!y) { scrollTo(0, 0); return; }
    held = true;
    let until = 0;
    waiting = window.setInterval(() => {
      if (!drawn()) return; // the old page is still up, or the lock screen is
      until ||= Date.now() + 4000;
      const reach = document.documentElement.scrollHeight - innerHeight;
      if (reach >= y - 2 || Date.now() > until) { scrollTo(0, Math.min(y, Math.max(0, reach))); stop(); }
    }, 60);
  };
  addEventListener("scroll", () => { if (!waiting && !held) pos[at] = Math.round(scrollY); }, { passive: true });
  addEventListener("pagehide", () => { try { sessionStorage.setItem(STORE, JSON.stringify(Object.fromEntries(Object.entries(pos).slice(-KEEP)))); } catch { /* not remembered */ } });
  addEventListener("hashchange", () => {
    const known = mine(), now = page();
    stop(); held = false;
    if (known && known !== at) { at = known; was = now; back(pos[known] ?? 0); return; }
    const y = pos[at] ?? 0;
    at = mark();
    if (now !== was) scrollTo(0, 0); else pos[at] = y; // another tab of the same page stays where it is
    was = now;
  });
  if (pos[at]) back(pos[at]);
}
