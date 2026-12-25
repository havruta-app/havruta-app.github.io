/**
 * A piece of the app failed to load. Two things cause it, both around an update:
 * - The browser keeps a web page under the name of a code file: some hosts answer "here is the home page" for a file that
 *   is missing for a moment. Every visit then fails on the same file, until that copy is removed.
 * - The page is from before the update and its files are gone: the new version has to take over first.
 * Reloading alone fixes neither, and each reload asks for the password again. So: repair, then reload one time.
 */
const KEY = "havruta.healed", PAUSE = 10 * 60_000;

export const isLoadError = (e: unknown) => /imported module|module script failed|preload css|javascript mime/i.test(String((e as Error)?.message ?? e));

/** Removes every kept code or style file that is really a web page. */
export async function dropBadFiles(store: CacheStorage | undefined = globalThis.caches): Promise<number> {
  let dropped = 0;
  for (const name of (await store?.keys()) ?? []) {
    const cache = await store!.open(name);
    for (const req of await cache.keys()) {
      if (!/\/assets\/[^?]+\.(m?js|css)(\?|$)/.test(req.url)) continue;
      const type = (await cache.match(req))?.headers.get("content-type") ?? "";
      if (type.includes("text/html") && await cache.delete(req)) dropped++;
    }
  }
  return dropped;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Lets a newer version take over, if there is one and no other Havruta tab is open (public/sw-notify.js decides). */
async function newestVersion() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return;
  await reg.update().catch(() => {});
  for (let i = 0; i < 40 && reg.installing; i++) await wait(250);
  if (!reg.waiting) return;
  reg.waiting.postMessage({ type: "HAVRUTA_FRESH" });
  for (let i = 0; i < 12 && reg.waiting; i++) await wait(250);
}

let running: Promise<boolean> | undefined;
/** True: repaired, and the page is reloading. False: offline, or it was just tried, so the error should show. */
export function heal(): Promise<boolean> {
  return (running ??= (async () => {
    try {
      if (!navigator.onLine || Date.now() - +(sessionStorage.getItem(KEY) ?? 0) < PAUSE) return false;
      sessionStorage.setItem(KEY, String(Date.now()));
      const work = dropBadFiles().then((n) => (n ? undefined : newestVersion())).catch(() => {});
      await Promise.race([work, wait(12_000)]);
      location.reload();
      return true;
    } catch { return false; }
  })().then((ok) => { if (!ok) running = undefined; return ok; }));
}
