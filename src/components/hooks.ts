import { useEffect, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { vault } from "../crypto/vault";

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

type VTDoc = { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
/** Tiny hash router: #/path/segments. With `animate`, moving to another screen cross-fades (View Transitions, where supported). */
export function useRoute(animate = false): string[] {
  const get = () => location.hash.replace(/^#\/?/, "").split(/[?#]/)[0].split("/").filter(Boolean);
  const [r, setR] = useState(get);
  useEffect(() => {
    let cur = get()[0];
    const h = () => {
      const next = get();
      const d = document as unknown as VTDoc;
      const fade = animate && next[0] !== cur && d.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      cur = next[0];
      if (fade) {
        // Moving again before the fade ends skips it, which the browser reports as an error: nothing to do about it.
        const v = d.startViewTransition!(() => flushSync(() => setR(next)));
        v.ready.catch(() => {}); v.finished.catch(() => {});
      }
      else setR(next);
    };
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, [animate]);
  return r;
}

export const go = (path: string) => { location.hash = `#/${path}`; };

/** Part of an address back to text. A broken link ("%zz") gives the text as it is instead of a crash. */
export const fromUrl = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** The name of the page on the screen: in the browser's tab and Back list, and read out by screen readers. `null` leaves it to someone else (a course sets its own). */
export function usePageTitle(name: string | null | undefined, app: string) {
  useEffect(() => { if (name !== null) document.title = name ? `${name} · ${app}` : app; }, [name, app]);
}

/** State that survives leaving the page and coming back, until the tab is closed (filters, open tabs). */
export function useSticky(key: string, init: string): [string, (v: string) => void] {
  const k = `havruta.keep.${key}`;
  const [v, set] = useState(() => { try { return sessionStorage.getItem(k) ?? init; } catch { return init; } });
  return [v, (x) => { set(x); try { sessionStorage.setItem(k, x); } catch { /* only for now */ } }];
}
