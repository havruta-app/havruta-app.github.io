/** Settings → "Delete all local data": everything Havruta keeps on this device, also outside its database. */
import { isDemo, resetDemo } from "../demo/mode";
import { db, getKV } from "./db";

const LANG = "havruta.lang"; // src/i18n/index.ts
/** `everything`: also the app's own saved files (a shared computer). `removed`: says after the reload that another device did it. */
export async function wipeDevice(o: { everything?: boolean; removed?: boolean } = {}) {
  if (isDemo()) return resetDemo(); // sample data only: this browser's real settings are not the demo's to delete
  // The extension keeps the coming reminders (and, in memory, the key for its checks); a phone has an address for notifications.
  const off = (async () => {
    const [x, push] = await Promise.all([import("../reminders/viaExtension"), import("../reminders/phonePush")]);
    await Promise.all([
      ...(["remind", "watch"] as const).map(async (w) => { if (await getKV(w === "watch" ? x.WATCH_ON : x.EXT_ON, false)) await x.turnOff(w); }),
      getKV(x.PHONE_ON, false).then((on) => (on ? x.dropPhone() : undefined)),
      getKV(push.PUSH_ON, 0).then((on) => (on ? push.phoneOff() : undefined)),
    ]);
  })().catch(() => {});
  await Promise.race([off, new Promise((r) => setTimeout(r, o.removed ? 1500 : 6000))]); // removed from afar: soon matters more
  // The app's own files stay, so it still opens offline; reminders and other saved copies go.
  if ("caches" in globalThis) for (const k of await caches.keys()) if (o.everything || !k.includes("precache")) await caches.delete(k);
  await db.delete();
  const lang = localStorage.getItem(LANG) ?? document.documentElement.lang; // the notice is read after the reload, in the language they worked in
  localStorage.clear(); sessionStorage.clear();
  if (o.removed) { localStorage.setItem("havruta.removed", "1"); if (lang === "he" || lang === "en") localStorage.setItem(LANG, lang); }
  location.reload();
}
