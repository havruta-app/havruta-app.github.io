import { useEffect, useState, useSyncExternalStore } from "react";
import { vault } from "../crypto/vault";
import { useInUse } from "../workspace/pane";

export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}

export function useUnlocked() {
  return useSyncExternalStore(vault.subscribe, vault.isUnlocked);
}

/** #/path/segments of an address. */
export const segments = (hash: string) => hash.replace(/^#\/?/, "").split(/[?#]/)[0].split("/").filter(Boolean);
/** Tiny hash router: the address of the pane in use. */
export function useRoute(): string[] {
  const [r, setR] = useState(() => segments(location.hash));
  useEffect(() => {
    const h = () => setR(segments(location.hash));
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return r;
}

export const go = (path: string) => { location.hash = `#/${path}`; };

/** Part of an address back to text. A broken link ("%zz") gives the text as it is instead of a crash. */
export const fromUrl = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** The name of the page on the screen: in the browser's tab and Back list, and read out by screen readers. `null` leaves it to someone else (a course sets its own). */
export function usePageTitle(name: string | null | undefined, app: string) {
  const inUse = useInUse(); // in split view the pane in use names the page
  useEffect(() => { if (name !== null && inUse) document.title = name ? `${name} · ${app}` : app; }, [name, app, inUse]);
}

/** State that survives leaving the page and coming back, until the tab is closed (filters, open tabs). */
export function useSticky(key: string, init: string): [string, (v: string) => void] {
  const k = `havruta.keep.${key}`;
  const [v, set] = useState(() => { try { return sessionStorage.getItem(k) ?? init; } catch { return init; } });
  return [v, (x) => { set(x); try { sessionStorage.setItem(k, x); } catch { /* only for now */ } }];
}
