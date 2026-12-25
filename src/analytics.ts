import { isDemo } from "./demo/mode";
/**
 * Optional, privacy-respecting page counts with Cloudflare Web Analytics (no cookies, no user IDs).
 * Loaded only when the build has VITE_CF_ANALYTICS_TOKEN.
 *
 * Havruta routes with the URL fragment (#/course/<id>, #join=…, #pair=…, #/admin), and course IDs
 * contain Moodle user numbers. So the beacon runs with spa:false (one count per visit, no tracking of
 * later route changes), and only when the visit starts on the home screen with no fragment at all.
 * A visit that opens on a deep link, an invite, a pairing link or the admin page is simply not counted.
 */
import { CF_ANALYTICS_TOKEN } from "./config/owner";

/** True only for a starting address that is safe to report: no fragment beyond "#" or "#/". */
export function safeToCount(hash: string): boolean {
  return hash === "" || hash === "#" || hash === "#/";
}

/** The owner's devices are left out of the counts (set when the admin key is on the device, or by hand). */
const NO_COUNT = "havruta.noCount";
export const notCountedHere = () => { try { return localStorage.getItem(NO_COUNT) === "1"; } catch { return false; } };
export const setCountedHere = (counted: boolean) => { try { if (counted) localStorage.removeItem(NO_COUNT); else localStorage.setItem(NO_COUNT, "1"); } catch { /* private mode */ } };

let started = false;
export function startAnalytics(token = CF_ANALYTICS_TOKEN, loc: Pick<Location, "hash"> = location, doc: Document = document): boolean {
  if (started || !token || !/^[0-9a-f]{32}$/i.test(token)) return false;
  if (isDemo()) return false;
  if (notCountedHere()) return false; // the owner's own devices
  try { if (localStorage.getItem("havruta.usage.off") === "1") return false; } catch { /* private mode */ } // the switch in Settings (usage.ts)
  if (!safeToCount(loc.hash)) return false;
  started = true;
  const s = doc.createElement("script");
  s.defer = true;
  s.src = "https://static.cloudflareinsights.com/beacon.min.js";
  s.setAttribute("data-cf-beacon", JSON.stringify({ token, spa: false }));
  doc.head.append(s);
  return true;
}

export const _resetAnalyticsForTests = () => { started = false; };
