/** The pair link waiting in this tab (#pair=…). Tiny and dependency-free: it is read at startup. */
const PENDING = "havruta.pair";

/** Keep a pasted pair link for this tab (same as opening it from the QR). */
export function storePairLink(text: string): boolean {
  const m = text.match(/#pair=([\w-]+)/);
  if (!m) return false;
  sessionStorage.setItem(PENDING, JSON.stringify({ blob: m[1], tries: 0 }));
  return true;
}

/** On load: move a #pair= link into this tab's session and clean the address bar. */
export function capturePairLink(): boolean {
  const m = location.hash.match(/^#pair=([\w-]+)/);
  if (!m) return false;
  sessionStorage.setItem(PENDING, JSON.stringify({ blob: m[1], tries: 0 }));
  history.replaceState(null, "", location.pathname + location.search + "#/");
  return true;
}

export function pendingPair(): { blob: string; tries: number } | null {
  try { return JSON.parse(sessionStorage.getItem(PENDING) ?? "null"); } catch { return null; }
}
export function notePairTry() {
  const p = pendingPair();
  if (!p) return 0;
  if (p.tries + 1 >= 5) { clearPair(); return 5; }
  sessionStorage.setItem(PENDING, JSON.stringify({ ...p, tries: p.tries + 1 }));
  return p.tries + 1;
}
export const clearPair = () => sessionStorage.removeItem(PENDING);
