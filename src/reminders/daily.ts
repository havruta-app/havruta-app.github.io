/**
 * An extra on Android: Chrome may wake an installed Havruta now and then. The coming reminders wait for it in this
 * device's cache (sw-notify.js reads them). Chrome decides when, so nothing is promised.
 */
import { getKV } from "../db/db";
import { isDemo } from "../demo/mode";

let last = "";
export async function leaveForDaily() {
  const reg = await navigator.serviceWorker?.getRegistration() as (ServiceWorkerRegistration & { periodicSync?: { register(tag: string, o: { minInterval: number }): Promise<void> } }) | undefined;
  if (!reg?.periodicSync || isDemo()) return;
  const on = await getKV("reminders.enabled", false);
  const items = on ? (await (await import("./viaExtension")).comingReminders()).items.slice(0, 60) : [];
  const body = JSON.stringify(items);
  if (body === last) return;
  await (await caches.open("havruta-remind")).put("./remind.json", new Response(body, { headers: { "content-type": "application/json" } }));
  last = body;
  if (on) await reg.periodicSync.register("havruta-remind", { minInterval: 6 * 3600_000 }).catch(() => {}); // only once installed
}
