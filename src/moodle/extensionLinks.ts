/**
 * Where the browser extension is installed from. The only place in the app with these addresses.
 */
import { extensionOutdated } from "./extension";

export const CHROME_WEB_STORE_URL = "https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo";
export const EDGE_ADDONS_URL: string = "https://microsoftedge.microsoft.com/addons/detail/iaeccconmecafdjdhommklnacieoopig";
export const FIREFOX_ADDONS_URL: string = "https://addons.mozilla.org/addon/havruta-moodle-connector/";
/** The version live in each store. Raise it once that store approves an update: features that need a newer one say so until then. */
export const STORE_VERSIONS: Record<Store["id"], string> = { chrome: "0.12.1", edge: "0.12.1", firefox: "0.12.1" };
/** The first version that works where Moodle gives the key only right after a login (Haifa): it logs in again by itself. */
export const RELOGIN_VERSION = "0.12.0";
/** The first version that does so also for a student who is not logged in to Moodle. For 0.12.0 the connect screen asks for that login first. */
export const LOGIN_FIRST_FIXED = "0.12.1";

/** The test copy of the site. The stores' extension answers only the live site, so here a test version is offered instead. */
export const isTestSite = (host = typeof location === "undefined" ? "" : location.hostname) => host === "havruta-dev.pages.dev";
export const manualZip = (firefox: boolean, test = isTestSite()) => `./havruta-extension${test ? "-test" : ""}${firefox ? "-firefox" : ""}.zip`;

/** "other": Safari and phones, where the extension can't be installed. */
export type BrowserFamily = "chromium" | "edge" | "firefox" | "other";

export function browserFamily(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints ?? 0): BrowserFamily {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "other";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Edg\//.test(ua)) return "edge";
  return /Chrom(e|ium)\//.test(ua) ? "chromium" : "other";
}

export type Store = { id: "chrome" | "edge" | "firefox"; url: string };

/** The one-click store for this browser, or null where the extension can't be installed from one (phones, Safari, the test site). */
export function storeFor(family: BrowserFamily, urls = { chrome: CHROME_WEB_STORE_URL, edge: EDGE_ADDONS_URL, firefox: FIREFOX_ADDONS_URL }): Store | null {
  if (isTestSite()) return null;
  if (family === "firefox") return urls.firefox ? { id: "firefox", url: urls.firefox } : null;
  if (family === "edge" && urls.edge) return { id: "edge", url: urls.edge };
  return family === "other" ? null : { id: "chrome", url: urls.chrome };
}

/** What this browser's store gives. On a phone we can't know which computer it will be, so the first store counts. */
export const storeVersion = (family = browserFamily()) => STORE_VERSIONS[storeFor(family)?.id ?? "chrome"];

/** Does the version in the store have what this feature needs? */
export const storeHas = (needs: string, store = storeVersion()) => isTestSite() || !extensionOutdated(store, needs);
