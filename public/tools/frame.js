/* Runs before the page is drawn. Inside the app the page is one of its screens: no header, footer or invitation, and the app's
   own light or dark. On its own, for someone who already has Havruta on this device, the invitation becomes a way back.
   Only reads two marks the app left in this browser; nothing is sent. */
(function () {
  "use strict";
  var root = document.documentElement, inside = false, has = false, demo = false;
  try { inside = window.self !== window.top && !!window.parent.document.getElementById("root"); } catch (e) { /* another site shows it */ }
  if (inside) { root.dataset.inside = "1"; root.dataset.theme = window.parent.document.documentElement.classList.contains("dark") ? "dark" : "light"; return; }
  try { has = localStorage.getItem("havruta.account") === "1"; demo = sessionStorage.getItem("havruta.demo") === "1"; } catch (e) { /* storage is blocked */ }
  if (!has && !demo) return;
  /* With an own Havruta, going back always leads there and not to the demo this tab had open. */
  function leave() { if (has) ["havruta.demo", "havruta.demo.preset", "havruta.demo.pin"].forEach(function (k) { sessionStorage.removeItem(k); }); }
  document.addEventListener("DOMContentLoaded", function () {
    var text = has ? "חזרה לחברותא" : "חזרה להדגמה", brand = document.querySelector(".brand"), go = document.querySelector("[data-start]"), peek = document.querySelector("[data-demo]");
    brand.lastChild.textContent = text; go.textContent = text; peek.remove();
    [brand, go].forEach(function (a) { a.addEventListener("click", leave); });
  });
})();
