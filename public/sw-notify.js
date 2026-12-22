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

// Updating without stranding anyone. A new version normally waits until the person presses
// "Refresh" in the app. But pages from before that banner existed (and any page that can't show it)
// never ask, so the new version would wait forever. On install, ask every open page whether it can
// show the banner ("ping"); current pages answer "pong". If none answers in 2 seconds, take over now,
// as the old version did (old pages reload themselves when the new version takes control).
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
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
