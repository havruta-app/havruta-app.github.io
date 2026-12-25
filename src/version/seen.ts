import { vault } from "../crypto/vault";
import { isDemo } from "../demo/mode";

/**
 * "What's new" is tied to the release number in package.json, not to the build: an ordinary deploy keeps
 * the number and shows nothing. Raise it together with a new entry in releases.ts.
 */
export const RELEASE = __RELEASE__;
const KEY = "havruta.seenVersion";

/** a > b, for "2.10.0" style numbers. */
export function newer(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/** The release this person last saw ("0" = used Havruta before releases were noted), or null when there is nothing to tell. */
export async function unseenSince(): Promise<string | null> {
  if (isDemo()) return null;
  try {
    const seen = localStorage.getItem(KEY);
    if (seen) return newer(RELEASE, seen) ? seen : null;
    if (await vault.exists()) return "0";
    markSeen(); // a new Havruta: everything is new, so nothing is
  } catch { /* storage is blocked: stay quiet */ }
  return null;
}
export function markSeen() { try { localStorage.setItem(KEY, RELEASE); } catch { /* storage is blocked */ } }
