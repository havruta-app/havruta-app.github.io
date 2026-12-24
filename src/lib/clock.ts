/**
 * The real time, for devices whose clock is wrong: message relays refuse live messages that look more than a minute old.
 * The hour comes from the site's own answer (its Date header); nothing is asked of anyone else.
 */
let skew = 0, askedAt = 0, asking: Promise<void> | undefined;
const EVERY = 30 * 60_000, SMALL = 15_000;

export function readSkew(date: string | null, sent: number, got: number): number {
  const at = date ? Date.parse(date) : NaN;
  if (!Number.isFinite(at)) return 0;
  const off = at + 500 - (sent + got) / 2; // the header has whole seconds
  return Math.abs(off) < SMALL ? 0 : off;
}
export async function checkClock(): Promise<void> {
  if (askedAt && Math.abs(performance.now() - askedAt) < EVERY) return;
  asking ??= (async () => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 3000);
    try {
      const sent = Date.now(), res = await fetch(`${location.origin}${location.pathname}?clock=${sent}`, { method: "HEAD", cache: "no-store", signal: stop.signal });
      if (res.ok) { skew = readSkew(res.headers.get("date"), sent, Date.now()); askedAt = performance.now() || 1; }
    } catch { /* offline: this device's clock */ } finally { clearTimeout(timer); asking = undefined; }
  })();
  return asking;
}
export const realNow = () => Date.now() + skew;
export const realSec = () => Math.floor(realNow() / 1000);
