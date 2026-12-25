/** Styles only the staff screens use, added when they load (kept out of the main stylesheet). */
const CSS = `
.pill{display:inline-flex;align-items:center;gap:.25rem;border-radius:9999px;border-width:1px;padding:.05rem .55rem;font-size:.75rem;line-height:1.25rem}
[data-course-grid]:has(.desk){grid-template-columns:minmax(0,1fr)}[data-course-grid]:has(.desk)>aside{display:none}
.desk{display:flex;flex-direction:column;min-width:0;border-radius:1rem;overflow:hidden;box-shadow:0 0 0 1px var(--color-slate-200)}
.desk-in{display:grid;grid-template-columns:minmax(0,1fr);min-width:0}
.desk-main,.sv,.sv-col{display:flex;flex-direction:column;min-width:0;min-height:0}
.desk-main{position:relative}
.sv-body{height:68vh;overflow:auto}
.desk-side{border-top:1px solid var(--color-slate-200);background:var(--color-slate-50)}
@media (min-width:1024px){
.desk-in.open{grid-template-columns:minmax(0,1fr) minmax(280px,29%)}
.desk-main{min-height:calc(68vh + 5rem)}.desk-main>.sv,.sv>.sv-col,.sv-col>.sv-col{flex:1 1 auto}.sv-col>.sv-body{flex:1 1 68vh;height:auto}
.desk-side{position:relative;border-top:0;border-inline-start:1px solid var(--color-slate-200)}.desk-scroll{position:absolute;inset:0;overflow-y:auto}
.desk-in{height:min(100vh - 9rem,64rem);min-height:34rem}.desk-main{min-height:0;overflow:hidden}
}
.desk-foot{display:flex;align-items:center;gap:.5rem;padding:.5rem .75rem;border-top:1px solid var(--color-slate-200)}
.desk.full{position:fixed;inset:0;z-index:70;border-radius:0}
.desk.full>.desk-in{flex:1 1 0;height:auto;min-height:0;overflow-y:auto}
@media (max-width:1023.9px){.desk-in{display:block}.desk.full .sv-body{height:62vh}}
.mk-layer{position:absolute;inset:0;z-index:2;overflow:hidden;pointer-events:none}
.mk-layer:not([data-tool=select]){pointer-events:auto;touch-action:none;cursor:crosshair;user-select:none;-webkit-user-select:none}
.mk-layer[data-tool=eraser]{cursor:cell}.mk-layer[data-tool=text]{cursor:text}
.mk-at{position:absolute;inset-block-start:0;inset-inline-start:0}
.mk-note{display:block;white-space:pre;font-weight:500;line-height:1.3;padding:.25em .5em;border:.07em solid;border-radius:.35em;background:rgb(255 255 255 / .94);box-sizing:border-box}
textarea.mk-note{white-space:pre-wrap;outline:2px solid #2563EB55}
.mk-btn{display:inline-flex;align-items:center;justify-content:center;min-width:2.25rem;min-height:2.25rem;border-radius:.6rem}.mk-btn:disabled{opacity:.35}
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
