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
import { heal } from "./pwa/heal";
import { handleOAuthReturn } from "./cloud/pkce";
import { isMsalReturn } from "./cloud/msalReturn";
import { captureConsole } from "./diag/debugLog";
import { watchLook } from "./theme";
import { rememberScroll } from "./scroll";
import { isDemo } from "./demo/mode";

// After an update, a tab opened earlier may ask for a file the new version no longer has: repair and reload once (pwa/heal.ts).
window.addEventListener("vite:preloadError", () => {
  if (retryingTexts()) return;
  // Never throw away what someone is typing.
  const at = document.activeElement;
  if ((at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) && at.value) return;
  void heal();
});

/** Nothing saved on this device yet: the landing page comes first. */
const isFirstVisit = !localStorage.getItem("havruta.seenVersion");

captureConsole();
watchLook();

// An OAuth popup that just came back: hand the result to the main window and close.
if (isMsalReturn()) {
  import("@azure/msal-browser/redirect-bridge").then((m) => m.broadcastResponseToMainFrame()).catch((e) => console.error(e));
} else if (!handleOAuthReturn()) {
  rememberScroll();
  if (localStorage.getItem("havruta.removed")) void import("./sync/RemovedNotice").then((m) => m.showRemoved());
  // Mobile debug console, only when the link asks for it (?debug=1): a separate file, never loaded otherwise.
  if (/[?&]debug=1\b/.test(location.search + location.hash)) void import("eruda").then((m) => m.default.init()).catch(() => {});
  startServiceWorker();
  // Nothing is waiting to be sent or synced on a first visit: these can wait until the landing page is up.
  setTimeout(() => {
    void import("./sync/outbox").then((m) => m.startOutbox()).catch(() => {});
    void import("./cloud").then((m) => m.startAutoSync()).catch(() => {});
  }, isFirstVisit && !isDemo() ? 4000 : 0);
  // Several open tabs act as one: lock together, switch language together.
  void i18nReady.then(() => linkTabs({
    isUnlocked: vault.isUnlocked, subscribeVault: vault.subscribe, lockVault: () => { if (!isDemo()) vault.lock(); }, // the demo has no password to come back with
   
    currentLang: () => i18n.language, onLangChange: (fn) => i18n.on("languageChanged", fn), setLang: setLanguage,
  }));
  // Staff workspaces written before they were encrypted: once, quietly, after the code was typed.
  if (!isDemo()) { const off = vault.subscribe(() => { if (!vault.isUnlocked()) return; off(); setTimeout(() => void import("./staff/workspace").then((m) => m.sealOldWorkspaces()).catch(() => {}), 6000); }); }
  setTimeout(() => { void import("./fonts-extra.css"); void import("./print.css"); }, 1500);
  // The first screen inside is a file of its own: ask for it now, while the data or the password screen is on.
  if (isDemo() || !isFirstVisit) void import("./pages/Dashboard").catch(() => {});
  // Demo mode opens its own vault and sample data before the first screen.
  const demoReady = isDemo() ? import("./demo/seed").then((m) => m.startDemo(localStorage.getItem("havruta.lang") ?? "he")).catch((e) => console.error("demo", e)) : Promise.resolve();
  const opened = isDemo() ? false : vault.resume(); // "remember on this device"
  void Promise.all([i18nCore, demoReady, opened]).then(() => createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ErrorBoundary><App /></ErrorBoundary>
    </StrictMode>,
  ));
}
