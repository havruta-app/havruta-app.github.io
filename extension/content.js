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
    if (d?.type === "havruta:ping-extension") announce();
    // A submitted file for the grading screen: streamed in parts through a port, nothing is kept.
    if (d?.type === "havruta:fetch-file" && typeof d.url === "string" && typeof d.requestId === "string") {
      const send = (m) => window.postMessage({ type: "havruta:file-part", requestId: d.requestId, ...m }, location.origin);
      let port;
      try { port = chrome.runtime.connect({ name: "havruta:file" }); } catch { return send({ error: "EXTENSION_ERROR" }); }
      ports.set(d.requestId, port);
      port.onMessage.addListener((m) => { send(m); if (m.done || m.error) { ports.delete(d.requestId); port.disconnect(); } });
      port.onDisconnect.addListener(() => { if (ports.delete(d.requestId)) send({ error: "EXTENSION_ERROR" }); });
      port.postMessage({ url: d.url });
    }
    if (d?.type === "havruta:fetch-file-cancel") { const p = ports.get(d.requestId); ports.delete(d.requestId); p?.disconnect(); }
    if ((d?.type === "havruta:request-token" || d?.type === "havruta:request-access") && typeof d.siteUrl === "string" && typeof d.requestId === "string") {
      chrome.runtime.sendMessage({ type: d.type, siteUrl: d.siteUrl, requestId: d.requestId }, (res) => {
        if (!res?.ok) window.postMessage({ type: "havruta:token-result", requestId: d.requestId, ok: false, error: res?.error ?? "EXTENSION_ERROR" }, location.origin);
      });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "havruta:token-result") window.postMessage(msg, location.origin);
  });

  announce();
})();
