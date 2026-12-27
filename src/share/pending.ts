/**
 * A shared item waiting to be saved: kept in this browser while the student sets up Havruta (or unlocks it),
 * then offered for import. Only the encoded payload is kept, and only for a day.
 */
const KEY = "havruta.pendingShare";
const TTL = 24 * 3600_000;

/** False when this browser can't keep it (site data blocked, see index.html, or no room): then say so instead of losing it. */
export function keepPending(payload: string, now = Date.now()): boolean {
  if ((globalThis as { havrutaNoStore?: boolean }).havrutaNoStore) return false;
  try { localStorage.setItem(KEY, JSON.stringify({ p: payload, at: now })); return true; } catch { return false; }
}
export function pendingPayload(now = Date.now()): string | null {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || "null") as { p?: unknown; at?: unknown } | null;
    if (!j || typeof j.p !== "string" || typeof j.at !== "number") return null;
    if (now - j.at > TTL) { clearPending(); return null; }
    return j.p;
  } catch { return null; }
}
export function clearPending() { try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ } }
