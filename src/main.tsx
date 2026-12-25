import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import i18n from "i18next";
import { i18nCore, i18nReady, retryingTexts, setLanguage } from "./i18n";
import { vault } from "./crypto/vault";
import { linkTabs } from "./sync/tabs";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { startServiceWorker } from "./pwa/update";
import { handleOAuthReturn } from "./cloud/pkce";
import { isMsalReturn } from "./cloud/msalReturn";
import { captureConsole } from "./diag/debugLog";
import { watchLook } from "./theme";
import { rememberScroll } from "./scroll";
import { applyDemoParam, isDemo } from "./demo/mode";

// After an update, a tab opened earlier may ask for a file the new version no longer has.
// Reload once to pick up the new version instead of showing a misleading error.
window.addEventListener("vite:preloadError", (e) => {
  // Offline, a reload would land on the browser's "no internet" page: keep the app and let the error card show.
  if (!navigator.onLine || retryingTexts()) return;
  // Never throw away what someone is typing.
  const at = document.activeElement;
  if ((at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) && at.value) return;
  const last = +(sessionStorage.getItem("havruta.reloadedForUpdate") ?? 0);
  if (Date.now() - last < 60_000) return; // reloaded a moment ago: let the error show instead of looping
  sessionStorage.setItem("havruta.reloadedForUpdate", String(Date.now()));
  e.preventDefault();
  location.reload();
});

captureConsole();
watchLook();

// An OAuth popup that just came back: hand the result to the main window and close.
if (isMsalReturn()) {
  import("@azure/msal-browser/redirect-bridge").then((m) => m.broadcastResponseToMainFrame()).catch((e) => console.error(e));
} else if (!applyDemoParam() && !handleOAuthReturn()) {
  rememberScroll();
  // Mobile debug console, only when the link asks for it (?debug=1): a separate file, never loaded otherwise.
  if (/[?&]debug=1\b/.test(location.search + location.hash)) void import("eruda").then((m) => m.default.init()).catch(() => {});
  startServiceWorker();
  void import("./sync/outbox").then((m) => m.startOutbox()).catch(() => {});
  // Several open tabs act as one: lock together, switch language together.
  void i18nReady.then(() => linkTabs({
    isUnlocked: vault.isUnlocked, subscribeVault: vault.subscribe, lockVault: () => { if (!isDemo()) vault.lock(); }, // the demo has no password to come back with
   
    currentLang: () => i18n.language, onLangChange: (fn) => i18n.on("languageChanged", fn), setLang: setLanguage,
  }));
  setTimeout(() => { void import("./fonts-extra.css"); void import("./print.css"); }, 1500);
  void import("./cloud").then((m) => m.startAutoSync());
  // Demo mode opens its own vault and sample data before the first screen.
  const demoReady = isDemo() ? i18nReady.then(() => import("./demo/seed")).then((m) => m.startDemo(localStorage.getItem("havruta.lang") ?? "he")).catch((e) => console.error("demo", e)) : Promise.resolve();
  void Promise.all([i18nCore, demoReady]).then(() => createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ErrorBoundary><App /></ErrorBoundary>
    </StrictMode>,
  ));
}
