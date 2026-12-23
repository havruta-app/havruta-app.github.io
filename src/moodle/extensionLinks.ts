/**
 * Where the browser extension is installed from. The only place in the app with these addresses.
 * When a store approves the extension, put its address here: the buttons appear by themselves.
 */
import { extensionOutdated } from "./extension";

export const CHROME_WEB_STORE_URL = "https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo";
/** In review. Until then Edge installs from the Chrome Web Store. */
export const EDGE_ADDONS_URL: string = "";
/** Not submitted yet. */
export const FIREFOX_ADDONS_URL: string = "";
/** The version live in the stores. Raise it once an update is approved: features that need a newer one say so until then. */
export const STORE_VERSION = "0.6.0";

export const MANUAL_ZIP = { chromium: "./havruta-extension.zip", firefox: "./havruta-extension-firefox.zip" };

/** "other": Safari and phones, where the extension can't be installed. */
export type BrowserFamily = "chromium" | "edge" | "firefox" | "other";

export function browserFamily(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints ?? 0): BrowserFamily {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "other";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Edg\//.test(ua)) return "edge";
  return /Chrom(e|ium)\//.test(ua) ? "chromium" : "other";
}

export type Store = { id: "chrome" | "edge" | "firefox"; url: string };

/** The one-click store for this browser, or null when there is none yet. */
export function storeFor(family: BrowserFamily, urls = { chrome: CHROME_WEB_STORE_URL, edge: EDGE_ADDONS_URL, firefox: FIREFOX_ADDONS_URL }): Store | null {
  if (family === "firefox") return urls.firefox ? { id: "firefox", url: urls.firefox } : null;
  if (family === "edge" && urls.edge) return { id: "edge", url: urls.edge };
  return family === "other" ? null : { id: "chrome", url: urls.chrome };
}

/** Does the version in the store have what this feature needs? */
export const storeHas = (needs: string, store = STORE_VERSION) => !extensionOutdated(store, needs);
