// Loaded into the service worker: a click on a deadline reminder opens (or focuses) Havruta at that course.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = (event.notification.data && event.notification.data.url) || "#/";
  const scope = self.registration.scope;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(scope)) {
        await w.focus();
        if (w.navigate) await w.navigate(scope + route);
        return;
      }
    }
    await self.clients.openWindow(scope + route);
  })());
});

// A notification from the student's own computer (its extension), encrypted for this phone. Always shown: iPhones require it.
self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data.json(); } catch { /* unreadable: show the name only */ }
  const text = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const url = /^#\/[^\s]*$/.test(m.url) ? m.url : "#/";
  event.waitUntil(self.registration.showNotification(text(m.title, 120) || "Havruta", { body: text(m.body, 200), icon: "./icon-192.png", badge: "./icon-192.png", tag: `havruta-push-${url}-${text(m.body, 60)}`, data: { url } }));
});

// Android wakes an installed Havruta now and then: show the reminders whose time came (src/reminders/daily.ts leaves them).
self.addEventListener("periodicsync", (event) => {
  if (event.tag !== "havruta-remind") return;
  event.waitUntil((async () => {
    const cache = await caches.open("havruta-remind"), res = await cache.match("./remind.json");
    if (!res) return;
    const items = await res.json(), now = Date.now(), due = new Map();
    for (const r of items) if (r.at <= now && r.due > now) due.set(r.id, r);
    await cache.put("./remind.json", new Response(JSON.stringify(items.filter((r) => r.at > now))));
    for (const r of [...due.values()].slice(0, 5)) await self.registration.showNotification(r.title, { body: r.body, icon: "./icon-192.png", tag: `havruta-${r.id}`, data: { url: r.route } });
  })());
});

// Versions before 23 December 2026 had an outside video link in the demo data. A device that still keeps
// such a copy is moved to this version at once and its open pages reload, one time: the old copy is then gone.
let replaceNow = false;
async function hasBadDemo() {
  try {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        if (!/\/assets\/[^/]*\.js/.test(req.url)) continue;
        const res = await cache.match(req);
        if (res && /HavrutaDemo|demo\.invalid/.test(await res.clone().text()) && /youtube\.com\/watch\?v=/.test(await res.text())) return true;
      }
    }
  } catch { /* can't read the old copy: update the usual way */ }
  return false;
}
self.addEventListener("activate", (event) => {
  if (!replaceNow) return;
  event.waitUntil((async () => {
    await self.clients.claim();
    const wins = await self.clients.matchAll({ type: "window" });
    // Not awaited: a page can only load once this version has finished activating.
    for (const w of wins) if (w.navigate) w.navigate(w.url).catch(() => {});
  })());
});

// Updating without stranding anyone. A new version normally waits until the person presses
// "Refresh" in the app. But pages from before that banner existed (and any page that can't show it)
// never ask, so the new version would wait forever. On install, ask every open page whether it can
// show the banner ("ping"); current pages answer "pong". If none answers in 2 seconds, take over now,
// as the old version did (old pages reload themselves when the new version takes control).
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    if (await hasBadDemo()) { replaceNow = true; await self.skipWaiting(); return; }
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!wins.length) { await self.skipWaiting(); return; }
    const answered = await new Promise((resolve) => {
      const onMsg = (e) => {
        if (e.data && e.data.type === "HAVRUTA_PONG") { clearTimeout(timer); self.removeEventListener("message", onMsg); resolve(true); }
      };
      const timer = setTimeout(() => { self.removeEventListener("message", onMsg); resolve(false); }, 2000);
      self.addEventListener("message", onMsg);
      for (const w of wins) w.postMessage({ type: "HAVRUTA_PING" });
    });
    if (!answered) await self.skipWaiting();
  })());
});

// A page that just opened found this version already waiting. Take over at once if it is the only
// Havruta window; with more windows open, wait for the banner so no other tab reloads mid-work.
self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "HAVRUTA_FRESH") return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => (wins.length <= 1 ? self.skipWaiting() : undefined)));
});
