// Bridge between the Havruta web app and the extension. Runs only on Havruta pages.
(() => {
  // Injected again into already-open tabs right after install: run once per page.
  if (globalThis.__havrutaBridge) return;
  globalThis.__havrutaBridge = true;
  const version = chrome.runtime.getManifest().version;
  const ports = new Map();
  const announce = () => window.postMessage({ type: "havruta:extension-ready", version }, location.origin);
  document.documentElement.dataset.havrutaExtension = version;

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    // After an update the old copy of this script stays on the page, cut off. It must not answer for the new one.
    if (!chrome.runtime?.id) return;
    if (d?.type === "havruta:ping-extension") announce();
    // A submitted file for the grading screen: streamed in parts through a port, nothing is kept.
    // Session mode (session.js): the extension decides what may be asked and of which site.
    if (d?.type === "havruta:session" && /^MOODLE_SESSION_(AJAX|FETCH_HTML|STATUS|KEEPALIVE|FORGET)$|^MOODLE_TOKEN_RENEW$/.test(d.action) && typeof d.siteUrl === "string" && typeof d.requestId === "string") {
      const send = (m) => window.postMessage({ type: "havruta:session-result", requestId: d.requestId, ...m }, location.origin);
      try {
        chrome.runtime.sendMessage({ type: d.action, siteUrl: d.siteUrl, method: d.method, args: d.args, url: d.url, on: d.on, tab: d.tab === true, interactive: d.interactive === true }, (res) => {
          send(chrome.runtime.lastError || !res ? { ok: false, error: "EXTENSION_ERROR" } : res);
        });
      } catch { send({ ok: false, error: "EXTENSION_ERROR" }); }
    }
    if ((d?.type === "havruta:fetch-file" || d?.type === "MOODLE_SESSION_FETCH_BINARY") && typeof d.url === "string" && typeof d.requestId === "string") {
      const send = (m) => window.postMessage({ type: "havruta:file-part", requestId: d.requestId, ...m }, location.origin);
      let port;
      try { port = chrome.runtime.connect({ name: "havruta:file" }); } catch { return send({ error: "EXTENSION_ERROR" }); }
      ports.set(d.requestId, port);
      port.onMessage.addListener((m) => { send(m); if (m.done || m.error) { ports.delete(d.requestId); port.disconnect(); } });
      port.onDisconnect.addListener(() => { if (ports.delete(d.requestId)) send({ error: "EXTENSION_ERROR" }); });
      port.postMessage(d.type === "MOODLE_SESSION_FETCH_BINARY" ? { url: d.url, siteUrl: String(d.siteUrl ?? ""), interactive: d.interactive === true } : { url: d.url });
    }
    if (d?.type === "havruta:fetch-file-cancel") { const p = ports.get(d.requestId); ports.delete(d.requestId); p?.disconnect(); }
    // Deadlines from a university system the student connected: only titles, dates and links reach the page.
    if ((d?.type === "havruta:portal-fetch" || d?.type === "havruta:portal-disconnect") && typeof d.source === "string" && typeof d.requestId === "string") {
      const send = (m) => window.postMessage({ type: "havruta:portal-result", requestId: d.requestId, ...m }, location.origin);
      try {
        chrome.runtime.sendMessage({ type: d.type, source: d.source, pages: d.pages }, (res) => {
          if (chrome.runtime.lastError || !res) return send({ error: "EXTENSION_ERROR" });
          if (res.error || res.ok) return send(res);
          const read = res.pages.map((p) => { try { return p.error ? p : globalThis.HavrutaPortals.parse(p.text, res.rules, p.url); } catch { return { error: "PARSE" }; } });
          send({ ok: true, items: read.flatMap((r) => r.items ?? []), errors: read.map((r) => r.error ?? null) });
        });
      } catch { send({ error: "EXTENSION_ERROR" }); }
    }
    if (d?.type === "havruta:reminders" && typeof d.requestId === "string") {
      const send = (m) => window.postMessage({ type: "havruta:reminders-result", requestId: d.requestId, ...m }, location.origin);
      try { chrome.runtime.sendMessage({ type: d.type, what: d.what, items: d.items, next: d.next, data: d.data, phone: d.phone, hello: d.hello, test: d.test, now: d.now === true, ask: d.ask === true, off: d.off === true }, (res) => send(chrome.runtime.lastError || !res ? { ok: false, error: "EXTENSION_ERROR" } : res)); }
      catch { send({ ok: false, error: "EXTENSION_ERROR" }); }
    }
    if ((d?.type === "havruta:request-token" || d?.type === "havruta:request-access" || d?.type === "MOODLE_SESSION_LOGIN") && typeof d.siteUrl === "string" && typeof d.requestId === "string") {
      chrome.runtime.sendMessage({ type: d.type, siteUrl: d.siteUrl, requestId: d.requestId, sso: typeof d.sso === "string" ? d.sso : "", portal: d.portal === true, cloud: d.cloud === true }, (res) => {
        if (!res?.ok) window.postMessage({ type: "havruta:token-result", requestId: d.requestId, ok: false, error: res?.error ?? "EXTENSION_ERROR" }, location.origin);
      });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "havruta:token-result" || msg?.type === "havruta:session-event") window.postMessage(msg, location.origin);
  });

  announce();
})();
