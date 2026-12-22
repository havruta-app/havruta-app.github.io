import { registerSW } from "virtual:pwa-register";

/**
 * A new version is installed in the background but takes over only when the person says so,
 * so an update never reloads the page in the middle of writing a post or a call in a study room.
 * Opening or refreshing the page counts as saying so: nothing is in progress yet, so a version that was
 * already waiting takes over right away (unless another Havruta tab is open; see public/sw-notify.js).
 */
let apply: ((reload?: boolean) => Promise<void>) | null = null;
let ready = false;
const listeners = new Set<() => void>();

export function startServiceWorker() {
  // A new version asks open pages whether they can show the "update ready" banner (see public/sw-notify.js).
  navigator.serviceWorker?.addEventListener("message", (e) => {
    if ((e.data as { type?: string } | null)?.type === "HAVRUTA_PING") (e.source as ServiceWorker | null)?.postMessage({ type: "HAVRUTA_PONG" });
  });
  const show = () => { ready = true; listeners.forEach((l) => l()); };
  const waitingAtStart = navigator.serviceWorker?.getRegistration().then((reg) => reg?.waiting, () => undefined) ?? Promise.resolve(undefined);
  apply = registerSW({
    immediate: true,
    onNeedRefresh() {
      void waitingAtStart.then((sw) => {
        if (!sw || navigator.userActivation?.hasBeenActive) return show();
        sw.postMessage({ type: "HAVRUTA_FRESH" }); // takes over and reloads, or stays put if another tab is open
        setTimeout(show, 1500);
      });
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // Look for a new version every hour while the app stays open, and when a phone brings it back to the front.
      let last = Date.now();
      const look = () => { if (navigator.onLine) { last = Date.now(); void reg.update().catch(() => {}); } };
      setInterval(look, 60 * 60_000);
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - last > 10 * 60_000) look(); });
    },
  });
}

export const updateReady = () => ready;
export function onUpdateReady(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export async function applyUpdate() { await apply?.(true); }
