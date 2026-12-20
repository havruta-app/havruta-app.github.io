/** Styles only the staff screens use, added when they load (kept out of the main stylesheet). */
const CSS = `
.pill{display:inline-flex;align-items:center;gap:.25rem;border-radius:9999px;border-width:1px;padding:.05rem .55rem;font-size:.75rem;line-height:1.25rem}
::highlight(pin-error){background-color:rgb(248 113 113 / .32)}
::highlight(pin-good){background-color:rgb(52 211 153 / .3)}
::highlight(pin-question){background-color:rgb(251 191 36 / .38)}
::highlight(pin-note){background-color:rgb(148 163 184 / .35)}
`;
if (typeof document !== "undefined" && !document.getElementById("staff-css")) {
  const el = document.createElement("style");
  el.id = "staff-css";
  el.textContent = CSS;
  document.head.appendChild(el);
}
export {};
